<?php

namespace App\Controller\Admin;

use App\Constants\AdminActionCsrf;
use App\Constants\PreviewableFile;
use App\Controller\ToledoFileController;
use App\Entity\Document;
use App\Entity\ToledoItem;
use App\Entity\User;
use App\Repository\ToledoItemRepository;
use App\Service\Toledo\ToledoReview;
use DateTimeImmutable;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\CurrentUser;
use Symfony\Component\Security\Http\Attribute\IsGranted;

/**
 * The full-screen page to review what is on the Toledo tab, one item after another, and what
 * public/admin-assets/js/toledo-review.js asks while it runs. Apart from EasyAdmin: the lists of
 * reviewed and unreviewed items are ToledoItemCrudController and ToledoItemPendingCrudController.
 */
#[Route('/admin/toledo-review')]
#[IsGranted(User::ROLE_MODERATOR)]
class ToledoReviewController extends AbstractController
{
    public function __construct(
        private readonly ToledoReview $review,
        private readonly ToledoItemRepository $items,
    ) {}

    #[Route('', name: 'admin_toledo_review', methods: ['GET'])]
    public function page(): Response
    {
        return $this->render(
            'admin/toledo_review.html.twig',
            [
                'csrf_intention' => AdminActionCsrf::INTENTION,
                // A new release loads its own script and styles, not the ones the browser kept.
                'version' => substr(getenv('COMMIT_HASH') ?: 'dev', 0, 12),
            ]
        );
    }

    /** Body: {"skip": [ids]}. Also renews what the moderator holds and tells how previews are doing. */
    #[Route('/claim', name: 'admin_toledo_review_claim', methods: ['POST'])]
    public function claim(Request $request, #[CurrentUser] User $user): JsonResponse
    {
        if (!$this->hasToken($request)) {
            return $this->tokenExpired();
        }

        return $this->json(
            [
                'items' => array_map($this->serialize(...), $this->review->claim($user, self::ids($request, 'skip'))),
                'waiting' => $this->items->countUnreviewed(),
                'others' => $this->items->countOtherReviewers($user, new DateTimeImmutable()),
            ]
        );
    }

    /** Body: {"ids": [ids]}: skipped, or left behind when the page closes. */
    #[Route('/release', name: 'admin_toledo_review_release', methods: ['POST'])]
    public function release(Request $request, #[CurrentUser] User $user): JsonResponse
    {
        if (!$this->hasToken($request)) {
            return $this->tokenExpired();
        }
        $this->items->release($user, self::ids($request, 'ids'));

        return $this->json(null, Response::HTTP_NO_CONTENT);
    }

    #[Route(
        '/items/{id}/{decision}',
        name: 'admin_toledo_review_decide',
        requirements: ['id' => '\d{1,9}', 'decision' => 'approve|delete'],
        methods: ['POST']
    )]
    public function decide(int $id, string $decision, Request $request, #[CurrentUser] User $user): JsonResponse
    {
        if (!$this->hasToken($request)) {
            return $this->tokenExpired();
        }
        $item = $this->review->findOpen($id, $user);
        if (null === $item) {
            return $this->json(['detail' => 'Someone else already handled this one.'], Response::HTTP_CONFLICT);
        }
        if ('approve' === $decision) {
            $this->review->approve([$item], $user);
        } else {
            $this->review->delete($item);
        }

        return $this->json(null, Response::HTTP_NO_CONTENT);
    }

    private function hasToken(Request $request): bool
    {
        return $this->isCsrfTokenValid(AdminActionCsrf::INTENTION, (string) $request->headers->get('X-CSRF-Token'));
    }

    private function tokenExpired(): JsonResponse
    {
        return $this->json(['detail' => 'This page expired. Reload it.'], Response::HTTP_FORBIDDEN);
    }

    /**
     * @return list<int>
     */
    private static function ids(Request $request, string $key): array
    {
        $body = json_decode($request->getContent(), true);
        $ids = is_array($body) && is_array($body[$key] ?? null) ? $body[$key] : [];

        // Inside PostgreSQL's integer range.
        return array_values(array_filter($ids, static fn (mixed $id): bool => is_int($id) && $id > 0 && $id < 2 ** 31));
    }

    /**
     * @return array<string, mixed>
     */
    private function serialize(ToledoItem $item): array
    {
        $fileName = $item->getFileName();
        $kind = self::kind($item);
        $url = null === $fileName
            ? $item->getUrl()
            : $this->generateUrl('admin_toledo_file', ['fileName' => $fileName]);

        return [
            'id' => $item->getId(),
            'title' => $item->getTitle(),
            'course' => trim($item->getCourse()->getCode() . ' ' . $item->getCourse()->getName()),
            'kind' => $kind,
            'extension' => $item->getExtension(),
            'size' => $item->getFileSize(),
            'addedOn' => $item->getCreatedAt()->format('Y-m-d'),
            'url' => $url,
            // What the page draws: the file itself, or the PDF copy of an office file.
            'viewUrl' => 'office' === $kind
                ? $this->generateUrl('admin_toledo_file_pdf', ['fileName' => $fileName])
                : $url,
            'preview' => 'office' === $kind ? $item->getPreviewStatus() ?? Document::PREVIEW_PENDING : null,
            'editUrl' => $this->generateUrl('admin_toledo_item_pending_edit', ['entityId' => $item->getId()]),
        ];
    }

    private static function kind(ToledoItem $item): string
    {
        $fileName = $item->getFileName();

        return match (true) {
            null === $fileName => 'link',
            null !== PreviewableFile::previewKind($fileName) => PreviewableFile::previewKind($fileName),
            PreviewableFile::convertsToPdf($fileName) => 'office',
            isset(ToledoFileController::VIDEO_TYPES[$item->getExtension()]) => 'video',
            'zip' === $item->getExtension() => 'zip',
            default => 'other',
        };
    }
}
