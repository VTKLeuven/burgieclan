<?php

namespace App\Service\Collab;

use App\Entity\CollabDocument;
use App\Entity\CollabDocumentRevision;
use App\Entity\Exam;
use App\Repository\CollabDocumentRepository;
use App\Repository\CollabDocumentRevisionRepository;
use App\Repository\ExamRepository;
use App\Service\Exam\ExamQuestionSync;
use App\Service\Notification\CourseNotifier;
use DateTimeImmutable;
use Doctrine\DBAL\LockMode;
use Doctrine\ORM\EntityManagerInterface;
use LogicException;
use Psr\Log\LoggerInterface;
use Throwable;

/**
 * Writes live documents to the database and keeps their history.
 *
 * The collab server stores a document every few seconds while people edit it. Keeping every one
 * of those would be noise, so a revision is taken at most once per SNAPSHOT_INTERVAL. The
 * revision holds the state as it was *before* the store that triggered it: that is the end of the
 * previous stretch of editing. So when a vandal opens a document that was quiet for a day, the
 * version from before their first edit is kept, not their result.
 *
 * Every JSON copy that reaches the database passes through here, so this is also where the
 * questions of an exam are copied into their own rows (ExamQuestionSync).
 */
class CollabDocumentStore
{
    public const SNAPSHOT_INTERVAL = '10 minutes';
    public const MAX_AUTOMATIC_REVISIONS = 100;

    public function __construct(
        private readonly CollabDocumentRepository $documents,
        private readonly CollabDocumentRevisionRepository $revisions,
        private readonly EntityManagerInterface $entityManager,
        private readonly ExamRepository $exams,
        private readonly ExamQuestionSync $questionSync,
        private readonly CollabServerClient $collab,
        private readonly LoggerInterface $logger,
        private readonly CourseNotifier $notifier,
    ) {}

    /**
     * Stores what the collab server sent. Only the collab server may call this (see
     * Controller\Internal\CollabDocumentController), never anything that edits content.
     *
     * @param array<string, mixed>|null $content
     * @param array<string, mixed>|null $fields
     * @param int[] $contributors ids of the users who changed the document since the last store
     */
    public function store(
        string $name,
        string $state,
        ?array $content,
        ?array $fields,
        array $contributors,
        ?DateTimeImmutable $now = null
    ): CollabDocument {
        [$document, $exam, $hadQuestions, $added] = $this->entityManager->wrapInTransaction(
            function () use ($name, $state, $content, $fields, $contributors, $now): array {
                $document = $this->documents->createQueryBuilder('d')
                    ->where('d.name = :name')
                    ->setParameter('name', $name)
                    ->getQuery()
                    ->setLockMode(LockMode::PESSIMISTIC_WRITE)
                    ->getOneOrNullResult();

                $tookSnapshot = false;
                if (null === $document) {
                    $document = new CollabDocument($name, $state);
                    $this->entityManager->persist($document);
                } else {
                    if ($this->isSnapshotDue($document, $now ?? new DateTimeImmutable())) {
                        $tookSnapshot = null !== $this->snapshot($document);
                    }
                    $document->setState($state);
                }

                $document->setContent($content);
                $document->setFields($fields);
                $document->addPendingContributors($contributors);
                $exam = $this->exams->findByDocumentName($name);
                $hadQuestions = null !== $exam && $this->questionSync->hasRealQuestions($exam);
                $added = null === $exam ? 0 : $this->questionSync->sync($exam, $content);

                $this->entityManager->flush();

                if ($tookSnapshot) {
                    $this->revisions->pruneAutomaticRevisions($document, self::MAX_AUTOMATIC_REVISIONS);
                }

                return [$document, $exam, $hadQuestions, $added];
            }
        );

        if (null !== $exam && $added > 0) {
            $this->notifyExamActivity($exam, $hadQuestions, $added, $contributors, $now);
        }

        return $document;
    }

    /**
     * Keeps the document as it is stored right now as a revision, unless the latest revision
     * already holds exactly this state. Does not flush.
     */
    public function snapshot(CollabDocument $document, ?string $note = null): ?CollabDocumentRevision
    {
        $latest = $this->revisions->findLatest($document);
        if (null !== $latest && $latest->getState() === $document->getState()) {
            return null;
        }

        $revision = new CollabDocumentRevision($document, $document->takePendingContributors(), $note);
        $this->entityManager->persist($revision);

        return $revision;
    }

    /**
     * Gives a new document the content of another one, e.g. when a reconstruction starts as a
     * copy of an earlier exam: its questions, but not the days that exam was given on, which never
     * apply to another exam period. Only the collab server can leave those out of the Yjs state
     * (CollabServerClient::copy); when it cannot, the copy is exact and the days are left for
     * editors to remove. Writing the state straight in is only safe because nobody can have the
     * new document open yet; never use this to overwrite a document that already exists.
     *
     * Does nothing when the source was never stored (it is empty). Does not flush.
     */
    public function copy(string $fromName, string $toName): ?CollabDocument
    {
        if (null !== $this->documents->findOneByName($toName)) {
            throw new LogicException(sprintf('Document "%s" already exists; copying over it would lose it.', $toName));
        }

        $source = $this->documents->findOneByName($fromName);
        if (null === $source) {
            return null;
        }

        try {
            $fresh = $this->collab->copy($toName, $source->getState());
            $copy = new CollabDocument($toName, $fresh['state']);
            $copy->setContent($fresh['content']);
            $copy->setFields($fresh['fields']);
        } catch (CollabServerException $exception) {
            $this->logger->warning(
                'Copied "{from}" to "{to}" with its days: {reason}',
                ['from' => $fromName, 'to' => $toName, 'reason' => $exception->getMessage()]
            );
            $copy = new CollabDocument($toName, $source->getState());
            $copy->setContent($source->getContent());
            $copy->setFields($source->getFields());
        }
        $this->entityManager->persist($copy);
        $this->syncQuestions($toName, $copy->getContent());

        return $copy;
    }

    /**
     * Removes a document and its history, e.g. when its exam is deleted. Does not flush.
     */
    public function remove(string $name): void
    {
        $document = $this->documents->findOneByName($name);
        if (null === $document) {
            return;
        }

        foreach ($this->revisions->findIdsForDocument($document) as $id) {
            $revision = $this->entityManager->getReference(CollabDocumentRevision::class, $id);
            if (null !== $revision) {
                $this->entityManager->remove($revision);
            }
        }
        $this->entityManager->remove($document);
    }

    /**
     * @param array<string, mixed>|null $content
     */
    private function syncQuestions(string $name, ?array $content): void
    {
        $exam = $this->exams->findByDocumentName($name);
        if (null !== $exam) {
            $this->questionSync->sync($exam, $content);
        }
    }

    /**
     * Tells the followers of the course once questions are saved, after the store went through.
     * The very first question(s) trigger the "exam started" notification instead of a duplicate
     * "new questions" row (unless an earlier version already sent one). Whoever wrote them is
     * among $contributors and hears nothing about their own questions. A failure here is logged,
     * not thrown: the document is stored, and an error would only make the collab server send it
     * again.
     *
     * @param int[] $contributors
     */
    private function notifyExamActivity(
        Exam $exam,
        bool $hadQuestions,
        int $added,
        array $contributors,
        ?DateTimeImmutable $now,
    ): void {
        try {
            if (!$hadQuestions && !$this->notifier->hasExamStartedNotification($exam)) {
                $this->notifier->examStarted($exam, $contributors, $now);
            } else {
                $this->notifier->questionsAdded($exam, $added, $contributors, $now);
            }
        } catch (Throwable $exception) {
            $this->logger->error(
                'Could not notify the followers of exam {exam} about {count} new questions: {reason}',
                [
                    'exam' => $exam->getId(),
                    'count' => $added,
                    'reason' => $exception->getMessage(),
                    'exception' => $exception,
                ]
            );
        }
    }

    private function isSnapshotDue(CollabDocument $document, DateTimeImmutable $now): bool
    {
        $latest = $this->revisions->findLatest($document);

        return null === $latest || $latest->getCreatedAt() <= $now->modify('-' . self::SNAPSHOT_INTERVAL);
    }
}
