<?php

namespace App\EventListener;

use App\Entity\Course;
use App\Entity\Exam;
use App\Repository\CollabDocumentRepository;
use App\Repository\ExamImageRepository;
use App\Repository\ExamRepository;
use App\Service\Exam\ExamImageStore;
use App\Utils\ExamContent;
use Doctrine\Bundle\DoctrineBundle\Attribute\AsDoctrineListener;
use Doctrine\ORM\EntityManagerInterface;
use Doctrine\ORM\Event\OnClearEventArgs;
use Doctrine\ORM\Event\OnFlushEventArgs;
use Doctrine\ORM\Event\PostFlushEventArgs;
use Doctrine\ORM\Events;
use Symfony\Contracts\Service\ResetInterface;

/**
 * Deleting an exam, or the course it belongs to, also deletes its image files. The rows go with
 * it through the foreign keys, so the database never tells anyone; the files are not in the
 * database at all.
 *
 * Computed in onFlush (where the full set of deletions in this flush is known):
 * - An exam that others were copied from hands its images to its oldest surviving copy.
 * - Even without a copiedFrom link, any image still referenced by another surviving exam of the
 *   same course (via cross-exam copy-paste) is handed to that surviving exam instead of deleted.
 *
 * Pending filenames are cleared on postFlush, onClear, and service reset so a failed flush can
 * never cause a later unrelated flush to delete surviving files.
 */
#[AsDoctrineListener(event: Events::onFlush)]
#[AsDoctrineListener(event: Events::postFlush)]
#[AsDoctrineListener(event: Events::onClear)]
class ExamImageCleanupListener implements ResetInterface
{
    /** @var array<string, true> */
    private array $pending = [];

    public function __construct(
        private readonly ExamImageRepository $images,
        private readonly ExamRepository $exams,
        private readonly CollabDocumentRepository $documents,
        private readonly ExamImageStore $store,
    ) {}

    public function onFlush(OnFlushEventArgs $args): void
    {
        $entityManager = $args->getObjectManager();
        $unitOfWork = $entityManager->getUnitOfWork();
        $deletions = $unitOfWork->getScheduledEntityDeletions();

        $deletedCourseIds = [];
        $deletedExamIds = [];
        foreach ($deletions as $entity) {
            if ($entity instanceof Course && null !== $entity->getId()) {
                $deletedCourseIds[(int) $entity->getId()] = true;
            } elseif ($entity instanceof Exam && null !== $entity->getId()) {
                $deletedExamIds[(int) $entity->getId()] = true;
            }
        }

        foreach ($deletions as $entity) {
            if ($entity instanceof Course) {
                foreach ($this->images->fileNamesForCourse($entity) as $fileName) {
                    $this->pending[$fileName] = true;
                }
                continue;
            }

            if (!$entity instanceof Exam) {
                continue;
            }

            $courseId = $entity->getCourse()->getId();
            if (null !== $courseId && isset($deletedCourseIds[(int) $courseId])) {
                // Already handled by the parent Course deletion above.
                continue;
            }

            if ($this->handOverToCopy($entity, $entityManager, $deletedExamIds)) {
                continue;
            }

            foreach ($this->handleStandaloneExamImages($entity, $entityManager, $deletedExamIds) as $fileName) {
                $this->pending[$fileName] = true;
            }
        }
    }

    public function postFlush(PostFlushEventArgs $args): void
    {
        $fileNames = array_keys($this->pending);
        $this->pending = [];

        foreach ($fileNames as $fileName) {
            $this->store->deleteFile($fileName);
        }
    }

    public function onClear(OnClearEventArgs $args): void
    {
        $this->pending = [];
    }

    public function reset(): void
    {
        $this->pending = [];
    }

    /**
     * Gives the exam's images to its oldest surviving copy, if it has one.
     *
     * @param array<int, true> $deletedExamIds
     */
    private function handOverToCopy(Exam $exam, EntityManagerInterface $entityManager, array $deletedExamIds): bool
    {
        $unitOfWork = $entityManager->getUnitOfWork();
        $copies = array_values(
            array_filter(
                $this->exams->findCopiesOf($exam),
                static fn(Exam $copy): bool => !isset($deletedExamIds[(int) $copy->getId()])
                    && !$unitOfWork->isScheduledForDelete($copy),
            )
        );
        if ([] === $copies) {
            return false;
        }

        $heir = array_shift($copies);
        $heir->setCopiedFrom($exam->getCopiedFrom());
        $unitOfWork->recomputeSingleEntityChangeSet($entityManager->getClassMetadata(Exam::class), $heir);

        foreach ($copies as $copy) {
            $copy->setCopiedFrom($heir);
            $unitOfWork->recomputeSingleEntityChangeSet($entityManager->getClassMetadata(Exam::class), $copy);
        }

        $imageMetadata = $entityManager->getClassMetadata(\App\Entity\ExamImage::class);
        foreach ($this->images->findBy(['exam' => $exam]) as $image) {
            $image->setExam($heir);
            $unitOfWork->recomputeSingleEntityChangeSet($imageMetadata, $image);
        }

        return true;
    }

    /**
     * For an exam with no surviving copiedFrom children: hands any image still referenced in
     * another surviving exam of the same course over to that exam, and returns filenames of the
     * remaining unreferenced images to delete from storage.
     *
     * @param array<int, true> $deletedExamIds
     *
     * @return list<string>
     */
    private function handleStandaloneExamImages(
        Exam $exam,
        EntityManagerInterface $entityManager,
        array $deletedExamIds
    ): array {
        $examImages = $this->images->findBy(['exam' => $exam]);
        if ([] === $examImages) {
            return [];
        }

        $unitOfWork = $entityManager->getUnitOfWork();
        $siblings = array_values(
            array_filter(
                $this->exams->findBy(['course' => $exam->getCourse()], ['createdAt' => 'DESC', 'id' => 'DESC']),
                static fn(Exam $candidate): bool => $candidate->getId() !== $exam->getId()
                    && !isset($deletedExamIds[(int) $candidate->getId()])
                    && !$unitOfWork->isScheduledForDelete($candidate),
            )
        );

        /** @var array<string, Exam> $referencedByUuid */
        $referencedByUuid = [];
        foreach ($siblings as $sibling) {
            $stored = $this->documents->findContentAndFieldsByName($sibling->getDocumentName());
            foreach (ExamContent::imageUuids($stored['content'] ?? null) as $uuid) {
                $referencedByUuid[$uuid] ??= $sibling;
            }
        }

        $toDelete = [];
        $imageMetadata = $entityManager->getClassMetadata(\App\Entity\ExamImage::class);
        foreach ($examImages as $image) {
            $uuid = $image->getUuid();
            if (isset($referencedByUuid[$uuid])) {
                $image->setExam($referencedByUuid[$uuid]);
                $unitOfWork->recomputeSingleEntityChangeSet($imageMetadata, $image);
            } else {
                $toDelete[] = $image->getFileName();
            }
        }

        return $toDelete;
    }
}
