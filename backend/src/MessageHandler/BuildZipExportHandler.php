<?php

namespace App\MessageHandler;

use App\Entity\Course;
use App\Entity\Document;
use App\Entity\DocumentCategory;
use App\Entity\Module;
use App\Entity\Program;
use App\Message\BuildZipExport;
use App\Message\RebuildCourseZip;
use App\Message\RebuildProgramZip;
use App\Service\ZipExport\ZipExportBuilder;
use App\Service\ZipExport\ZipExportJobs;
use App\Service\ZipExport\ZipExportPlan;
use Doctrine\ORM\EntityManagerInterface;
use League\Flysystem\FilesystemException;
use Psr\Log\LoggerInterface;
use Symfony\Component\Messenger\Attribute\AsMessageHandler;
use Symfony\Component\Messenger\Exception\UnrecoverableMessageHandlingException;

/**
 * Builds a zip in the zip-worker, reporting progress in zip_export_job for the page that waits.
 *
 * A zip that is there already (a second message for it, or a scheduled rebuild of content that
 * did not change) is left alone. A build that fails is not retried by Messenger: the job is
 * marked failed so the waiting page says so, and the next request after ZipExportJobs' hold
 * queues it again.
 */
final class BuildZipExportHandler
{
    public function __construct(
        private readonly EntityManagerInterface $entityManager,
        private readonly ZipExportBuilder $builder,
        private readonly ZipExportJobs $jobs,
        private readonly LoggerInterface $logger,
    ) {
    }

    #[AsMessageHandler]
    public function build(BuildZipExport $message): void
    {
        $plan = $this->builder->plan(
            $this->load(Program::class, $message->programIds),
            $this->load(Module::class, $message->moduleIds),
            $this->load(Course::class, $message->courseIds),
            $this->load(Document::class, $message->documentIds),
            $this->load(DocumentCategory::class, $message->categoryIds ?? []),
        );

        // The content changed while the message waited: the waiting page's next request asks
        // for the new key, which is the one built below.
        if (null !== $message->claimedKey && $message->claimedKey !== $plan?->hash) {
            $this->jobs->finish($message->claimedKey);
        }

        $this->buildIfMissing($plan);
    }

    #[AsMessageHandler]
    public function rebuildProgram(RebuildProgramZip $message): void
    {
        // From here on, a change to the program schedules the next rebuild.
        $this->jobs->finish($message->scheduleKey);

        $this->buildIfMissing($this->builder->plan($this->load(Program::class, [$message->programId]), [], [], []));
    }

    #[AsMessageHandler]
    public function rebuildCourse(RebuildCourseZip $message): void
    {
        // From here on, a change to the course schedules the next rebuild.
        $this->jobs->finish($message->scheduleKey);

        $plan = $this->builder->plan([], [], $this->load(Course::class, [$message->courseId]), []);
        if (null === $plan || [] === $plan->documentIds) {
            return;
        }
        $this->buildIfMissing($plan);

        foreach ($this->jobs->courseZipReady($message->courseId, $plan->hash) as $hash) {
            try {
                $this->builder->delete($hash);
            } catch (FilesystemException $e) {
                // It expires by itself (ZipExport).
                $this->logger->warning('Could not delete zip {hash}: {error}', ['hash' => $hash, 'error' => $e->getMessage()]);
            }
        }
    }

    private function buildIfMissing(?ZipExportPlan $plan): void
    {
        if (null === $plan) {
            return;
        }
        if ($this->builder->isBuilt($plan)) {
            $this->jobs->finish($plan->hash);

            return;
        }

        $this->jobs->prune();
        $this->jobs->start($plan->hash, $plan->fileCount);
        try {
            $this->builder->build(
                $plan,
                fn (int $done, int $total) => $this->jobs->progress($plan->hash, $done, $total),
            );
        } catch (\Throwable $e) {
            $this->jobs->fail($plan->hash);
            $this->logger->error('Could not build zip {hash}: {error}', ['hash' => $plan->hash, 'error' => $e->getMessage(), 'exception' => $e]);

            throw new UnrecoverableMessageHandlingException('Could not build zip ' . $plan->hash, 0, $e);
        }
        $this->jobs->finish($plan->hash);
    }

    /**
     * @template T of object
     *
     * @param class-string<T> $class
     * @param int[] $ids
     *
     * @return T[] in the given order, without the ones deleted since
     */
    private function load(string $class, array $ids): array
    {
        $entities = [];
        foreach ($ids as $id) {
            $entity = $this->entityManager->find($class, $id);
            if (null !== $entity) {
                $entities[] = $entity;
            }
        }

        return $entities;
    }
}
