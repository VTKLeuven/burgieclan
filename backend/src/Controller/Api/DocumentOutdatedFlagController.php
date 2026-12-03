<?php

namespace App\Controller\Api;

use App\ApiResource\DocumentOutdatedSummaryApi;
use App\Constants\OutdatedReason;
use App\Entity\Document;
use App\Entity\DocumentOutdatedFlag;
use App\Entity\User;
use App\Repository\DocumentOutdatedFlagRepository;
use App\Security\Voter\DocumentFileVoter;
use App\Service\RateLimit\UserRateLimiter;
use Doctrine\DBAL\Exception\UniqueConstraintViolationException;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\DependencyInjection\Attribute\Target;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;
use Symfony\Component\RateLimiter\RateLimiterFactoryInterface;

/**
 * GET, POST and DELETE on /api/documents/{id}/outdated_flags (DocumentOutdatedSummaryApi): read
 * the flags, flag or change your reason, take your flag back. Each answers with the summary.
 *
 * Flagging is for documents people can see; one still under review has nothing to flag yet.
 */
class DocumentOutdatedFlagController extends AbstractController
{
    public function __construct(
        private readonly EntityManagerInterface $entityManager,
        private readonly DocumentOutdatedFlagRepository $flags,
        private readonly UserRateLimiter $rateLimiter,
        #[Target('document_flag')]
        private readonly RateLimiterFactoryInterface $limiter,
    ) {}

    public function __invoke(Request $request): JsonResponse
    {
        $user = $this->getUser();
        assert($user instanceof User);

        $document = $this->entityManager->getRepository(Document::class)->find($request->attributes->get('id'));
        if (!$document instanceof Document || !$this->isGranted(DocumentFileVoter::VIEW_FILE, $document)) {
            throw new NotFoundHttpException('Document not found');
        }

        if ($request->isMethod('POST')) {
            $this->flag($request, $user, $document);
        } elseif ($request->isMethod('DELETE')) {
            $this->unflag($user, $document);
        }

        return new JsonResponse($this->summary($user, $document));
    }

    private function flag(Request $request, User $user, Document $document): void
    {
        if ($document->isUnderReview()) {
            throw new ConflictHttpException('This document is still under review.');
        }

        try {
            $data = $request->toArray();
        } catch (\Throwable) {
            throw new BadRequestHttpException('Expected a JSON body.');
        }

        $reason = is_string($data['reason'] ?? null) ? OutdatedReason::tryFrom($data['reason']) : null;
        if (null === $reason) {
            throw new BadRequestHttpException('reason must be one of: professor, material, content, other.');
        }
        $note = $this->cleanNote($data['note'] ?? null);

        $this->rateLimiter->consume($this->limiter, 'Slow down a little. Try again in a few minutes.');

        $flag = $this->flags->findOneByUserAndDocument($user, $document);
        if (null !== $flag) {
            $flag->setReason($reason)->setNote($note);
            $this->entityManager->flush();

            return;
        }

        try {
            $this->entityManager->persist(new DocumentOutdatedFlag($user, $document, $reason, $note));
            $this->entityManager->flush();
        } catch (UniqueConstraintViolationException) {
            // A second request from the same person got there first: their flag is in, so the
            // summary below says so. The reason of that request stands.
        }
    }

    private function unflag(User $user, Document $document): void
    {
        $flag = $this->flags->findOneByUserAndDocument($user, $document);
        if (null === $flag) {
            return;
        }

        $this->rateLimiter->consume($this->limiter, 'Slow down a little. Try again in a few minutes.');
        $this->entityManager->remove($flag);
        $this->entityManager->flush();
    }

    /**
     * Plain text on one line: control characters and runs of whitespace become one space. Nothing
     * else is stripped, since the site never renders it as HTML ("a<b" stays "a<b").
     */
    private function cleanNote(mixed $note): ?string
    {
        if (null === $note) {
            return null;
        }
        if (!is_string($note)) {
            throw new BadRequestHttpException('note must be text.');
        }

        $note = trim((string) preg_replace('/[\p{C}\s]+/u', ' ', $note));
        if (mb_strlen($note) > DocumentOutdatedFlag::NOTE_MAX_LENGTH) {
            throw new BadRequestHttpException(
                sprintf('note can be at most %d characters.', DocumentOutdatedFlag::NOTE_MAX_LENGTH)
            );
        }

        return '' === $note ? null : $note;
    }

    /** @return array<string, mixed> */
    private function summary(User $user, Document $document): array
    {
        /** @var DocumentOutdatedFlag[] $flags */
        $flags = $this->flags->findBy(['document' => $document], ['createdAt' => 'DESC', 'id' => 'DESC']);

        $reasons = [];
        $notes = [];
        $mine = null;
        foreach ($flags as $flag) {
            $reasons[$flag->getReason()->value] = ($reasons[$flag->getReason()->value] ?? 0) + 1;
            if (null !== $flag->getNote()) {
                $notes[] = $flag->getNote();
            }
            if ($flag->getCreator()->getId() === $user->getId()) {
                $mine = ['reason' => $flag->getReason()->value, 'note' => $flag->getNote()];
            }
        }
        // Most given first; equal counts in the order of OutdatedReason, so the list stays put.
        $order = array_flip(array_map(static fn(OutdatedReason $r): string => $r->value, OutdatedReason::cases()));
        uksort(
            $reasons,
            static fn(string $a, string $b): int => [$reasons[$b], $order[$a]] <=> [$reasons[$a], $order[$b]]
        );

        $summary = new DocumentOutdatedSummaryApi();
        $summary->id = $document->getId();
        $summary->count = count($flags);
        $summary->threshold = DocumentOutdatedFlag::THRESHOLD;
        $summary->outdated = $summary->count >= DocumentOutdatedFlag::THRESHOLD;
        $summary->reasons = array_map(
            static fn(string $reason, int $count): array => ['reason' => $reason, 'count' => $count],
            array_keys($reasons),
            array_values($reasons)
        );
        $summary->notes = array_slice($notes, 0, 20);
        $summary->currentUserFlag = $mine;

        return get_object_vars($summary);
    }
}
