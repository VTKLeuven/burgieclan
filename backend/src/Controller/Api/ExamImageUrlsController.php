<?php

namespace App\Controller\Api;

use App\Repository\CollabDocumentRepository;
use App\Repository\ExamImageRepository;
use App\Repository\ExamRepository;
use App\Security\Voter\CollabDocumentVoter;
use App\Service\Exam\ExamImageUrlGenerator;
use App\Utils\ExamContent;
use DateTimeImmutable;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\Routing\Attribute\Route;

/**
 * GET /api/exams/{id}/image-urls: short-lived links to the images currently used in a
 * reconstruction, by UUID, for whoever may see it. The page asks once for all of them rather than
 * once per image.
 *
 *     {"images": {"<uuid>": {"url": "...", "width": 640, "height": 480}, "<uuid>": {"removed": true}}}
 *
 * Only images referenced in the stored document (from any exam of the same course, so copying
 * images between exams of the same course works) and images uploaded to this exam within
 * RECENT_UPLOAD_WINDOW (covering the collab store debounce) receive links; older unreferenced
 * images remain stored for moderator rollback without being handed out to viewers.
 *
 * Links expire after ExamImageUrlGenerator::TTL_MINUTES; an image that fails to load after that
 * asks again.
 */
class ExamImageUrlsController extends AbstractController
{
    /** Grace period after upload during which an image gets a link before the collab store runs. */
    public const RECENT_UPLOAD_WINDOW = '15 minutes';

    #[Route(
        '/api/exams/{id}/image-urls',
        name: 'api_exam_image_urls',
        requirements: ['id' => '[1-9]\d{0,8}'],
        methods: ['GET'],
    )]
    public function __invoke(
        int $id,
        ExamRepository $exams,
        CollabDocumentRepository $documents,
        ExamImageRepository $images,
        ExamImageUrlGenerator $urls,
    ): JsonResponse {
        $exam = $exams->find($id);
        if (null === $exam || !$this->isGranted(CollabDocumentVoter::VIEW, $exam->getDocumentName())) {
            return new JsonResponse(['title' => 'Not Found', 'detail' => 'Exam reconstruction not found.'], 404);
        }

        $stored = $documents->findContentAndFieldsByName($exam->getDocumentName());
        $referencedUuids = ExamContent::imageUuids($stored['content'] ?? null);
        $recentSince = new DateTimeImmutable('-' . self::RECENT_UPLOAD_WINDOW);

        $links = [];
        foreach ($images->findVisibleForExam($exam, $referencedUuids, $recentSince) as $image) {
            $links[$image->getUuid()] = $image->isRemoved()
                ? ['removed' => true]
                : ['url' => $urls->generate($image), 'width' => $image->getWidth(), 'height' => $image->getHeight()];
        }

        // An empty list must stay a JSON object, not [].
        $response = new JsonResponse(['images' => (object) $links]);
        // Every response is a fresh set of credentials; nothing may keep or share it.
        $response->headers->set('Cache-Control', 'no-store, private');

        return $response;
    }
}
