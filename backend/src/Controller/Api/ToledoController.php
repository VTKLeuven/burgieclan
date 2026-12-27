<?php

namespace App\Controller\Api;

use App\Constants\Feature;
use App\Entity\Course;
use App\Entity\ToledoItem;
use App\Entity\ToledoUsage;
use App\Repository\ToledoItemRepository;
use App\Repository\ToledoUsageRepository;
use App\Service\Feature\FeatureFlags;
use App\Service\RateLimit\UserRateLimiter;
use App\Service\Toledo\ToledoFileStore;
use App\Service\UploadedFileValidator;
use App\Utils\DownloadFilename;
use Doctrine\DBAL\Exception\UniqueConstraintViolationException;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\DependencyInjection\Attribute\Target;
use Symfony\Component\HttpFoundation\File\UploadedFile;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;
use Symfony\Component\RateLimiter\RateLimiterFactoryInterface;
use Symfony\Component\Routing\Attribute\Route;
use Throwable;

/**
 * The temporary Toledo tab: course material students share while Toledo is down. Behind the TOLEDO
 * feature (FeatureGateListener, by the `api_toledo_` route names).
 *
 * - GET /api/toledo: the courses that have something, with how much.
 * - GET /api/toledo/courses/{id}: one course and everything on it.
 * - POST /api/toledo/files: one file, multipart with "course" (id) and "file".
 * - POST /api/toledo/links: {"course", "url", "title"?}.
 * - GET /api/toledo/items/{id}/file-url: a short-lived link to a file, asked for when it is opened.
 * - POST /api/toledo/items/{id}/opened: someone opened a link, which the browser does by itself.
 *
 * Everything shows at once; moderators review it afterwards and delete what does not belong
 * (App\Service\Toledo\ToledoReview).
 * Who added or opened something is never stored, only how often per day (ToledoUsage). Sharing what a course already has answers 200 with
 * "duplicate" instead of 201 and adds nothing. A file with the name and size of one that is there
 * adds nothing either, but gets the answer of any other upload: the student is not told.
 */
class ToledoController extends AbstractController
{
    public function __construct(
        private readonly EntityManagerInterface $entityManager,
        private readonly ToledoItemRepository $items,
        private readonly ToledoUsageRepository $usage,
        private readonly ToledoFileStore $store,
        private readonly UserRateLimiter $rateLimiter,
        #[Target('toledo_share.limiter')]
        private readonly RateLimiterFactoryInterface $shareLimiter,
    ) {}

    #[Route('/api/toledo', name: 'api_toledo_overview', methods: ['GET'])]
    public function overview(): JsonResponse
    {
        return self::private(['courses' => $this->items->countPerCourse()]);
    }

    #[Route('/api/toledo/courses/{id}', name: 'api_toledo_course', requirements: ['id' => '\d+'], methods: ['GET'])]
    public function course(int $id): JsonResponse
    {
        $course = $this->entityManager->find(Course::class, $id);
        if (null === $course) {
            return self::private(['detail' => 'Course not found.'], Response::HTTP_NOT_FOUND);
        }

        return self::private(
            [
            'course' => [
                'id' => $course->getId(),
                'code' => $course->getCode(),
                'name' => $course->getName(),
                'nameNl' => $course->getNameNl(),
                'nameEn' => $course->getNameEn(),
            ],
            'items' => array_map(self::serialize(...), $this->items->findByCourse($course)),
            ]
        );
    }

    #[Route('/api/toledo/files', name: 'api_toledo_file', methods: ['POST'])]
    public function shareFile(Request $request, UploadedFileValidator $validator, FeatureFlags $features): JsonResponse
    {
        $this->rateLimiter->consume($this->shareLimiter, 'You are sharing a lot at once. Try again later.');

        $upload = $request->files->get('file');
        if (!$upload instanceof UploadedFile) {
            return self::invalid('"file" is required.');
        }
        $course = $this->findCourse($request->request->get('course'));
        if (null === $course) {
            return self::invalid('Choose a course.', 'course');
        }
        if ($features->isEnabled(Feature::TOLEDO_BLOCK_VIDEOS) && UploadedFileValidator::isVideo($upload)) {
            return self::invalid('Videos cannot be uploaded.', 'video');
        }
        try {
            $validator->validate($upload, anyVideo: true);
        } catch (BadRequestHttpException $exception) {
            return self::invalid($exception->getMessage(), 'file');
        }

        $hash = (string) hash_file('sha256', $upload->getPathname());
        $name = DownloadFilename::forUpload($upload->getClientOriginalName(), 'bestand');
        $item = ToledoItem::file(
            $course,
            pathinfo($name, PATHINFO_FILENAME),
            pathinfo($name, PATHINFO_EXTENSION),
            (int) $upload->getSize(),
            $hash,
        );
        $same = $this->items->findSameFile($item);
        if (null !== $same) {
            return self::shared($same);
        }
        $existing = $this->items->findDuplicate($course, $hash);
        if (null !== $existing) {
            return self::duplicate($existing);
        }
        $this->store->store($item, $upload);

        try {
            return $this->save($item);
        } catch (Throwable $exception) {
            $this->store->delete((string) $item->getFileName());
            if ($exception instanceof UniqueConstraintViolationException) {
                // Someone shared the same file a moment earlier.
                $same = $this->items->findSameFile($item);

                return null !== $same ? self::shared($same) : self::private(['duplicate' => true]);
            }
            throw $exception;
        }
    }

    #[Route('/api/toledo/links', name: 'api_toledo_link', methods: ['POST'])]
    public function shareLink(Request $request, FeatureFlags $features): JsonResponse
    {
        $this->rateLimiter->consume($this->shareLimiter, 'You are sharing a lot at once. Try again later.');

        if ($features->isEnabled(Feature::TOLEDO_BLOCK_LINKS)) {
            return self::invalid('Links cannot be shared.', 'link');
        }

        $body = json_decode($request->getContent(), true);
        $body = is_array($body) ? $body : [];
        $course = $this->findCourse($body['course'] ?? null);
        if (null === $course) {
            return self::invalid('Choose a course.', 'course');
        }
        $url = self::webUrl($body['url'] ?? null);
        if (null === $url) {
            return self::invalid('Give a full web address, starting with https://.', 'url');
        }
        $existing = $this->items->findDuplicate($course, hash('sha256', $url));
        if (null !== $existing) {
            return self::duplicate($existing);
        }

        $title = is_string($body['title'] ?? null)
            ? trim((string) preg_replace('/[\p{C}\s]+/u', ' ', $body['title']))
            : '';
        if (mb_strlen($title) > ToledoItem::MAX_TITLE_LENGTH) {
            return self::invalid('The title is too long.', 'title');
        }

        try {
            return $this->save(ToledoItem::link($course, '' !== $title ? $title : (string) parse_url($url, PHP_URL_HOST), $url));
        } catch (UniqueConstraintViolationException) {
            return self::private(['duplicate' => true]);
        }
    }

    #[Route('/api/toledo/items/{id}/file-url', name: 'api_toledo_file_url', requirements: ['id' => '\d+'], methods: ['GET'])]
    public function fileUrl(int $id): JsonResponse
    {
        $item = $this->items->find($id);
        if (null === $item || $item->isLink()) {
            return self::private(['detail' => 'File not found.'], Response::HTTP_NOT_FOUND);
        }

        $url = $this->store->url($item);
        $this->usage->record($item, ToledoUsage::OPENED);

        return self::private(['url' => $url]);
    }

    #[Route('/api/toledo/items/{id}/opened', name: 'api_toledo_link_opened', requirements: ['id' => '\d+'], methods: ['POST'])]
    public function linkOpened(int $id): Response
    {
        $item = $this->items->find($id);
        // Files are counted when their address is asked for.
        if (null === $item || !$item->isLink()) {
            return self::private(['detail' => 'Link not found.'], Response::HTTP_NOT_FOUND);
        }
        $this->usage->record($item, ToledoUsage::OPENED);

        return new Response(status: Response::HTTP_NO_CONTENT);
    }

    private function save(ToledoItem $item): JsonResponse
    {
        $this->entityManager->persist($item);
        $this->entityManager->flush();
        $this->usage->record($item, ToledoUsage::SHARED);

        return self::shared($item);
    }

    private function findCourse(mixed $id): ?Course
    {
        // Nine digits: always inside PostgreSQL's integer range.
        return (is_int($id) || is_string($id)) && 1 === preg_match('/^\d{1,9}$/D', (string) $id)
            ? $this->entityManager->find(Course::class, (int) $id)
            : null;
    }

    /**
     * Only http(s), so a link can never run script, and without "user@", which makes an address
     * look like it goes to another site than it does.
     */
    private static function webUrl(mixed $url): ?string
    {
        if (!is_string($url)) {
            return null;
        }
        $url = trim($url);
        $parts = parse_url($url);
        if (
            strlen($url) > 2048
            || !is_array($parts)
            || !in_array(strtolower($parts['scheme'] ?? ''), ['http', 'https'], true)
            || !str_contains($parts['host'] ?? '', '.')
            || isset($parts['user'])
            || 1 === preg_match('/[\s\x00-\x1F\x7F"<>\\\\]/', $url)
        ) {
            return null;
        }

        return $url;
    }

    /**
     * @return array<string, mixed>
     */
    private static function serialize(ToledoItem $item): array
    {
        return [
            'id' => $item->getId(),
            'title' => $item->getTitle(),
            'url' => $item->getUrl(),
            'extension' => $item->getExtension(),
            'size' => $item->getFileSize(),
            // The day only: a time to the second says more about who shared it than needed.
            'addedOn' => $item->getCreatedAt()->format('Y-m-d'),
        ];
    }

    private static function shared(ToledoItem $item): JsonResponse
    {
        return self::private(['duplicate' => false, 'item' => self::serialize($item)], Response::HTTP_CREATED);
    }

    private static function duplicate(ToledoItem $item): JsonResponse
    {
        return self::private(['duplicate' => true, 'item' => self::serialize($item)]);
    }

    private static function invalid(string $detail, ?string $reason = null): JsonResponse
    {
        return self::private(
            ['detail' => $detail] + (null !== $reason ? ['reason' => $reason] : []),
            Response::HTTP_UNPROCESSABLE_ENTITY
        );
    }

    /**
     * Never kept by a proxy or the browser's HTTP cache.
     *
     * @param array<string, mixed> $data
     */
    private static function private(array $data, int $status = Response::HTTP_OK): JsonResponse
    {
        $response = new JsonResponse($data, $status);
        $response->headers->set('Cache-Control', 'private, no-store');

        return $response;
    }
}
