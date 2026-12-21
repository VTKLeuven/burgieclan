<?php

namespace App\EventListener;

use App\Constants\ZipExport;
use App\Entity\Course;
use App\Entity\Document;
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
 * Rebuilds a program's zip the night after its documents changed, so a whole program is usually
 * ready to download at once instead of after minutes of waiting (see DownloadZipController).
 *
 * Zips are keyed on their content, so any change to a document (or a course's name or code)
 * makes every zip that holds it stale. Programs are what takes long to build, and a change in a
 * shared course touches many of them; only programs whose zip was downloaded in the last
 * ZipExport::MAX_AGE_DAYS days are rebuilt, at most once a night each. Everything else,
 * modules and courses included, is built when someone asks for it.
 */
#[AsDoctrineListener(event: Events::onFlush)]
#[AsDoctrineListener(event: Events::postFlush)]
final class ZipPrewarmListener
{
    /** When the rebuilds run: quiet, and long before anyone studies. */
    private const REBUILD_HOUR = 4;

    /** @var array<int, true> */
    private array $changedCourseIds = [];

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
                $this->changed($entity->getCourse());
            }
        }
        foreach ($uow->getScheduledEntityUpdates() as $entity) {
            if ($entity instanceof Document) {
                $this->changed($entity->getCourse());
                // Moved to another course: the old one changed as well.
                $this->changed($uow->getEntityChangeSet($entity)['course'][0] ?? null);
            } elseif ($entity instanceof Course) {
                $this->changed($entity);
            }
        }
        foreach ([...$uow->getScheduledCollectionUpdates(), ...$uow->getScheduledCollectionDeletions()] as $collection) {
            $owner = $collection->getOwner();
            // Tags are shown in the zip's index.
            if ($owner instanceof Document) {
                $this->changed($owner->getCourse());
            }
        }
    }

    public function postFlush(PostFlushEventArgs $args): void
    {
        if ([] === $this->changedCourseIds) {
            return;
        }
        $courseIds = array_keys($this->changedCourseIds);
        $this->changedCourseIds = [];

        // The change itself has been saved; a rebuild that cannot be scheduled must not undo
        // that for the person who made it.
        try {
            $programIds = $this->jobs->wantedPrograms($this->programsOf($courseIds), ZipExport::MAX_AGE_DAYS);
            foreach ($programIds as $programId) {
                $key = ZipExportJobs::scheduleKey($programId);
                if ($this->jobs->claim($key, ZipExportJobs::SCHEDULED)) {
                    $this->bus->dispatch(new RebuildProgramZip($programId, $key), [new DelayStamp($this->millisecondsUntilRebuild())]);
                }
            }
        } catch (\Throwable $e) {
            $this->logger->warning('Could not schedule program zip rebuilds: {error}', ['error' => $e->getMessage(), 'exception' => $e]);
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
