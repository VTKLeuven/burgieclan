<?php

namespace App\EventListener;

use App\Constants\ZipExport;
use App\Entity\Course;
use App\Entity\Document;
use App\Message\RebuildCourseZip;
use App\Message\RebuildProgramZip;
use App\Service\ZipExport\ZipExportJobs;
use Doctrine\Bundle\DoctrineBundle\Attribute\AsDoctrineListener;
use Doctrine\DBAL\ArrayParameterType;
use Doctrine\DBAL\Connection;
use Doctrine\ORM\Event\OnFlushEventArgs;
use Doctrine\ORM\Event\PostFlushEventArgs;
use Doctrine\ORM\Events;
use Psr\Log\LoggerInterface;
use Symfony\Component\Messenger\MessageBusInterface;
use Symfony\Component\Messenger\Stamp\DelayStamp;

/**
 * Rebuilds zips after their documents changed, so a download is usually ready at once instead of
 * after waiting for it (see DownloadZipController): a course's zip a few minutes later, a whole
 * program's the night after.
 *
 * Zips are keyed on their content, so any change to a document (or a course's name or code)
 * makes every zip that holds it stale. Programs are what takes long to build, and a change in a
 * shared course touches many of them; only programs whose zip was downloaded in the last
 * ZipExport::MAX_AGE_DAYS days are rebuilt, at most once a night each. A course's zip follows
 * every upload, except when many courses change at once: that is an import, and building the zips
 * of the whole archive would keep the zip-worker from the people waiting for theirs. Modules are
 * built when someone asks for them.
 */
#[AsDoctrineListener(event: Events::onFlush)]
#[AsDoctrineListener(event: Events::postFlush)]
final class ZipPrewarmListener
{
    /** When the rebuilds run: quiet, and long before anyone studies. */
    private const REBUILD_HOUR = 4;

    /** Long enough for someone to upload a few files in a row, or a moderator to approve them. */
    private const COURSE_DELAY_MS = 5 * 60 * 1000;

    /** More courses in one save than a person changes by hand. */
    private const MAX_COURSES_AT_ONCE = 5;

    /** @var array<int, true> */
    private array $changedCourseIds = [];

    /** @var array<int, true> courses whose documents changed, not only their own name or code */
    private array $changedDocumentCourseIds = [];

    public function __construct(
        private readonly Connection $connection,
        private readonly ZipExportJobs $jobs,
        private readonly MessageBusInterface $bus,
        private readonly LoggerInterface $logger,
    ) {
    }

    public function onFlush(OnFlushEventArgs $args): void
    {
        $uow = $args->getObjectManager()->getUnitOfWork();

        foreach ([...$uow->getScheduledEntityInsertions(), ...$uow->getScheduledEntityDeletions()] as $entity) {
            if ($entity instanceof Document) {
                $this->documentChanged($entity->getCourse());
            }
        }
        foreach ($uow->getScheduledEntityUpdates() as $entity) {
            if ($entity instanceof Document) {
                $this->documentChanged($entity->getCourse());
                // Moved to another course: the old one changed as well.
                $this->documentChanged($uow->getEntityChangeSet($entity)['course'][0] ?? null);
            } elseif ($entity instanceof Course) {
                $this->changed($entity);
            }
        }
        foreach ([...$uow->getScheduledCollectionUpdates(), ...$uow->getScheduledCollectionDeletions()] as $collection) {
            $owner = $collection->getOwner();
            // Tags are shown in the zip's index.
            if ($owner instanceof Document) {
                $this->documentChanged($owner->getCourse());
            }
        }
    }

    public function postFlush(PostFlushEventArgs $args): void
    {
        if ([] === $this->changedCourseIds) {
            return;
        }
        $courseIds = array_keys($this->changedCourseIds);
        $documentCourseIds = array_keys($this->changedDocumentCourseIds);
        $this->changedCourseIds = [];
        $this->changedDocumentCourseIds = [];

        // The change itself has been saved; a rebuild that cannot be scheduled must not undo
        // that for the person who made it.
        try {
            if (\count($documentCourseIds) <= self::MAX_COURSES_AT_ONCE) {
                foreach ($documentCourseIds as $courseId) {
                    $key = ZipExportJobs::courseScheduleKey($courseId);
                    if ($this->jobs->claim($key, ZipExportJobs::SCHEDULED)) {
                        $this->bus->dispatch(new RebuildCourseZip($courseId, $key), [new DelayStamp(self::COURSE_DELAY_MS)]);
                    }
                }
            }

            $programIds = $this->jobs->wantedPrograms($this->programsOf($courseIds), ZipExport::MAX_AGE_DAYS);
            foreach ($programIds as $programId) {
                $key = ZipExportJobs::scheduleKey($programId);
                if ($this->jobs->claim($key, ZipExportJobs::SCHEDULED)) {
                    $this->bus->dispatch(new RebuildProgramZip($programId, $key), [new DelayStamp($this->millisecondsUntilRebuild())]);
                }
            }
        } catch (\Throwable $e) {
            $this->logger->warning('Could not schedule zip rebuilds: {error}', ['error' => $e->getMessage(), 'exception' => $e]);
        }
    }

    private function documentChanged(mixed $course): void
    {
        $this->changed($course);
        if ($course instanceof Course && null !== $course->getId()) {
            $this->changedDocumentCourseIds[$course->getId()] = true;
        }
    }

    private function changed(mixed $course): void
    {
        if ($course instanceof Course && null !== $course->getId()) {
            $this->changedCourseIds[$course->getId()] = true;
        }
    }

    /**
     * Every program that holds one of these courses, through any depth of modules.
     *
     * @param int[] $courseIds
     *
     * @return int[]
     */
    private function programsOf(array $courseIds): array
    {
        return array_map(
            'intval',
            $this->connection->fetchFirstColumn(
                'WITH RECURSIVE up(module_id) AS (
                SELECT module_id FROM module_course WHERE course_id IN (:courses)
                UNION
                SELECT mm.module_source FROM module_module mm JOIN up ON mm.module_target = up.module_id
            )
            SELECT DISTINCT m.program_id FROM module m JOIN up ON m.id = up.module_id
            WHERE m.program_id IS NOT NULL',
                ['courses' => $courseIds],
                ['courses' => ArrayParameterType::INTEGER],
            )
        );
    }

    private function millisecondsUntilRebuild(): int
    {
        $zone = new \DateTimeZone('Europe/Brussels');
        $now = new \DateTimeImmutable('now', $zone);
        $at = $now->setTime(self::REBUILD_HOUR, 0);
        if ($at <= $now) {
            $at = $at->modify('+1 day');
        }

        return ($at->getTimestamp() - $now->getTimestamp()) * 1000;
    }
}
