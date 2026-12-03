<?php

namespace App\EventListener;

use App\Entity\Course;
use App\Entity\Exam;
use App\Repository\ExamRepository;
use App\Service\Collab\CollabDocumentStore;
use Doctrine\Bundle\DoctrineBundle\Attribute\AsEntityListener;
use Doctrine\ORM\Events;

/**
 * Deleting an exam, or the course it belongs to, also deletes its live document and that
 * document's history: the document is only linked by name, so the database cannot cascade it, and
 * Course has no Doctrine relation to Exam so deleting a course cascades to its exams through the
 * foreign key without firing Exam's preRemove.
 *
 * Runs on EntityManager::remove(), before the flush, so everything goes in one transaction. A
 * course or exam deleted straight in the database, outside Doctrine, still leaves its documents
 * behind.
 */
#[AsEntityListener(event: Events::preRemove, method: 'preRemove', entity: Exam::class)]
#[AsEntityListener(event: Events::preRemove, method: 'preRemoveCourse', entity: Course::class)]
class ExamDocumentCleanupListener
{
    public function __construct(
        private readonly CollabDocumentStore $store,
        private readonly ExamRepository $exams,
    ) {}

    public function preRemove(Exam $exam): void
    {
        $this->store->remove($exam->getDocumentName());
    }

    public function preRemoveCourse(Course $course): void
    {
        foreach ($this->exams->documentNamesForCourse($course) as $documentName) {
            $this->store->remove($documentName);
        }
    }
}
