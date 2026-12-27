<?php

namespace App\Service\Exam;

use App\Entity\Exam;
use App\Entity\ExamQuestion;
use App\Repository\ExamQuestionRepository;
use App\Utils\ExamContent;
use DateTimeImmutable;
use Doctrine\ORM\EntityManagerInterface;

/**
 * Keeps the exam_question rows of an exam in step with its live document.
 *
 * Called with every JSON copy of the document that reaches the database (CollabDocumentStore),
 * rollbacks included, since those come back through the collab server as a normal store. The
 * copy is written by browsers, so it is read defensively: a question without a usable uid is
 * skipped, and when two questions share a uid, which pasting can cause for a moment, the first
 * one wins.
 */
class ExamQuestionSync
{
    public function __construct(
        private readonly ExamQuestionRepository $questions,
        private readonly EntityManagerInterface $entityManager,
    ) {}

    /**
     * Whether the exam already has at least one real question row (ignoring placeholders inserted
     * by ExamQuestionRepository::findOrCreate() before the first store).
     */
    public function hasRealQuestions(Exam $exam): bool
    {
        foreach ($this->questions->findAllByUid($exam) as $row) {
            if (!self::isPlaceholder($row)) {
                return true;
            }
        }

        return false;
    }

    /**
     * Upserts the questions of $content by uid, and marks the ones that are no longer in it as
     * removed. Does not flush.
     *
     * @param array<string, mixed>|null $content TipTap JSON, as CollabDocument::getContent()
     *
     * @return int how many questions it saw for the first time; one brought back by a rollback
     *             or an undo was seen before and does not count
     */
    public function sync(Exam $exam, ?array $content, ?DateTimeImmutable $now = null): int
    {
        $existing = $this->questions->findAllByUid($exam);
        $seen = [];
        $position = 0;
        $added = 0;
        $moment = $now ?? new DateTimeImmutable();
        $timestamp = $moment->format('Y-m-d H:i:s');
        $connection = $this->entityManager->getConnection();

        foreach (ExamContent::questions($content) as $question) {
            $uid = $question['uid'];
            if (null === $uid || !ExamQuestion::isValidUid($uid) || isset($seen[$uid])) {
                continue;
            }
            $seen[$uid] = true;

            $row = $existing[$uid] ?? null;
            if (null === $row) {
                // Upsert directly so a concurrent findOrCreate() on the same (exam_id, uid)
                // cannot fail flush() with a unique constraint violation.
                $connection->executeStatement(
                    'INSERT INTO exam_question
                        (exam_id, uid, position, text, sittings, removed_at, created_at, updated_at)
                     VALUES (:exam, :uid, :position, :text, :sittings, NULL, :now, :now)
                     ON CONFLICT (exam_id, uid) DO UPDATE SET
                        position = EXCLUDED.position,
                        text = EXCLUDED.text,
                        sittings = EXCLUDED.sittings,
                        removed_at = NULL,
                        updated_at = EXCLUDED.updated_at',
                    [
                        'exam' => $exam->getId(),
                        'uid' => $uid,
                        'position' => $position++,
                        'text' => $question['text'],
                        'sittings' => json_encode($question['sittings'], JSON_THROW_ON_ERROR),
                        'now' => $timestamp,
                    ]
                );
                ++$added;
                continue;
            }

            if (self::isPlaceholder($row)) {
                ++$added;
            }

            $row->setPosition($position++)
                ->setText($question['text'])
                ->setSittings($question['sittings'])
                ->setRemovedAt(null);
        }

        foreach ($existing as $uid => $row) {
            if (!isset($seen[$uid]) && !$row->isRemoved()) {
                $row->setRemovedAt($moment);
            }
        }

        return $added;
    }

    /**
     * A placeholder inserted by findOrCreate() starts out removed with empty text and
     * createdAt == removedAt; its first real store still counts as a newly added question.
     */
    private static function isPlaceholder(ExamQuestion $row): bool
    {
        return $row->isRemoved()
            && '' === $row->getText()
            && [] === $row->getSittings()
            && $row->getCreatedAt()->getTimestamp() === $row->getRemovedAt()?->getTimestamp();
    }
}
