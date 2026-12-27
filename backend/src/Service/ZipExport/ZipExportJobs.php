<?php

namespace App\Service\ZipExport;

use App\Constants\ZipExport;
use Doctrine\DBAL\ArrayParameterType;
use Doctrine\DBAL\Connection;

/**
 * The zip_export_job rows (see App\Entity\ZipExportJob): which zips are queued or being built,
 * and which program and course zips are scheduled to be built again.
 *
 * Keys are a zip's content hash, "rebuild:program:{id}" and "rebuild:course:{id}" for a scheduled
 * rebuild, "wanted:program:{id}" for when that program's zip was last downloaded, and
 * "course:{id}:{hash}" for a course zip made ahead of time.
 *
 * A key is claimed with one INSERT .. ON CONFLICT, so of two requests at the same moment only one
 * queues a build. A row whose worker stopped giving signs of life (a deploy, a crash) goes stale
 * and can be claimed again; the build itself checks first whether the zip is there by now, so a
 * second message for the same zip costs nothing.
 */
final class ZipExportJobs
{
    public const QUEUED = 'queued';
    public const BUILDING = 'building';
    public const FAILED = 'failed';
    /** A program zip that is rebuilt at night, or a course zip in a minute (ZipPrewarmListener). */
    public const SCHEDULED = 'scheduled';
    /** A program whose zip someone downloaded: when, to know whether rebuilding it is worth it. */
    private const WANTED = 'wanted';
    private const WANTED_PREFIX = 'wanted:program:';
    /** A course's zip as its documents are now, made ahead of time. */
    private const READY = 'ready';
    /** One made ahead of time for documents that changed since. */
    private const SUPERSEDED = 'superseded';

    /**
     * How long a superseded course zip stays: links to it work for ten minutes
     * (DocumentFileUrlGenerator), and a big download that started may take a while longer.
     */
    private const SUPERSEDED_SECONDS = 2 * 3600;

    /**
     * How long a status holds before the key can be claimed again, in seconds. A queued zip may
     * wait behind other builds; one being built reports progress at least every few seconds per
     * file; a failed one is not retried for a while, so a broken zip does not rebuild on every
     * poll; a scheduled rebuild runs the next night.
     */
    private const HOLD_SECONDS = [
        self::QUEUED => 30 * 60,
        self::BUILDING => 5 * 60,
        self::FAILED => 10 * 60,
        self::SCHEDULED => 26 * 3600,
    ];

    /** How often progress is written while a zip is built, at most. */
    private const PROGRESS_INTERVAL_SECONDS = 2;

    private float $lastProgressWrite = 0.0;

    public function __construct(private readonly Connection $connection)
    {
    }

    /**
     * Takes the key with the given status if nobody holds it, or its holder went stale.
     *
     * @return bool whether it was taken: only then should the caller queue the work
     */
    public function claim(string $key, string $status): bool
    {
        $now = new \DateTimeImmutable();
        $params = ['key' => $key, 'status' => $status, 'now' => $now->format('Y-m-d H:i:s')];
        $stale = [];
        foreach (self::HOLD_SECONDS as $heldStatus => $seconds) {
            $stale[] = sprintf('(zip_export_job.status = :s_%1$s AND zip_export_job.updated_at < :b_%1$s)', $heldStatus);
            $params['s_' . $heldStatus] = $heldStatus;
            $params['b_' . $heldStatus] = $now->modify(sprintf('-%d seconds', $seconds))->format('Y-m-d H:i:s');
        }

        $claimed = $this->connection->fetchOne(
            'INSERT INTO zip_export_job (job_key, status, done, total, updated_at)
             VALUES (:key, :status, 0, 0, :now)
             ON CONFLICT (job_key) DO UPDATE
                SET status = EXCLUDED.status, done = 0, total = 0, updated_at = EXCLUDED.updated_at
                WHERE ' . implode(' OR ', $stale) . '
             RETURNING job_key',
            $params,
        );

        return false !== $claimed;
    }

    /**
     * @return array{status: string, done: int, total: int}|null
     */
    public function find(string $key): ?array
    {
        $row = $this->connection->fetchAssociative(
            'SELECT status, done, total FROM zip_export_job WHERE job_key = :key',
            ['key' => $key],
        );
        if (false === $row) {
            return null;
        }

        return ['status' => (string) $row['status'], 'done' => (int) $row['done'], 'total' => (int) $row['total']];
    }

    /**
     * Marks the zip as being built, whoever held the key: only the worker calls this.
     */
    public function start(string $key, int $total): void
    {
        $this->connection->executeStatement(
            'INSERT INTO zip_export_job (job_key, status, done, total, updated_at)
             VALUES (:key, :status, 0, :total, :now)
             ON CONFLICT (job_key) DO UPDATE
                SET status = EXCLUDED.status, done = 0, total = EXCLUDED.total, updated_at = EXCLUDED.updated_at',
            ['key' => $key, 'status' => self::BUILDING, 'total' => $total, 'now' => $this->now()],
        );
        $this->lastProgressWrite = microtime(true);
    }

    /**
     * Reports how far a build is; written at most every few seconds, which also keeps it from
     * going stale.
     */
    public function progress(string $key, int $done, int $total): void
    {
        $time = microtime(true);
        if ($time - $this->lastProgressWrite < self::PROGRESS_INTERVAL_SECONDS && $done < $total) {
            return;
        }
        $this->lastProgressWrite = $time;

        $this->connection->executeStatement(
            'UPDATE zip_export_job SET status = :status, done = :done, total = :total, updated_at = :now
             WHERE job_key = :key',
            ['key' => $key, 'status' => self::BUILDING, 'done' => $done, 'total' => $total, 'now' => $this->now()],
        );
    }

    /**
     * Remembers that someone downloaded this program's zip just now.
     */
    public function markProgramWanted(int $programId): void
    {
        $this->connection->executeStatement(
            'INSERT INTO zip_export_job (job_key, status, done, total, updated_at)
             VALUES (:key, :status, 0, 0, :now)
             ON CONFLICT (job_key) DO UPDATE SET updated_at = EXCLUDED.updated_at',
            ['key' => self::wantedKey($programId), 'status' => self::WANTED, 'now' => $this->now()],
        );
    }

    /**
     * Of these programs, the ones whose zip someone downloaded in the last $days days.
     *
     * @param int[] $programIds
     *
     * @return int[]
     */
    public function wantedPrograms(array $programIds, int $days): array
    {
        if ([] === $programIds) {
            return [];
        }

        $keys = $this->connection->fetchFirstColumn(
            'SELECT job_key FROM zip_export_job WHERE job_key IN (:keys) AND updated_at >= :since',
            [
                'keys' => array_map(self::wantedKey(...), $programIds),
                'since' => (new \DateTimeImmutable())->modify(sprintf('-%d days', $days))->format('Y-m-d H:i:s'),
            ],
            ['keys' => ArrayParameterType::STRING],
        );

        return array_map(fn (string $key) => (int) substr($key, \strlen(self::WANTED_PREFIX)), $keys);
    }

    public static function scheduleKey(int $programId): string
    {
        return 'rebuild:program:' . $programId;
    }

    public static function courseScheduleKey(int $courseId): string
    {
        return 'rebuild:course:' . $courseId;
    }

    /**
     * Remembers which zip a course has ready, and which earlier ones nobody can still be
     * downloading. Zips are cached by content, so without this every upload to a course would
     * leave a whole copy of it behind until zips expire.
     *
     * @return string[] the hashes of the zips to delete
     */
    public function courseZipReady(int $courseId, string $hash): array
    {
        $prefix = 'course:' . $courseId . ':';
        $this->connection->executeStatement(
            'UPDATE zip_export_job SET status = :superseded, updated_at = :now
             WHERE job_key LIKE :prefix AND job_key <> :key AND status = :ready',
            [
                'superseded' => self::SUPERSEDED,
                'ready' => self::READY,
                'now' => $this->now(),
                'prefix' => $prefix . '%',
                'key' => $prefix . $hash,
            ],
        );
        $this->connection->executeStatement(
            'INSERT INTO zip_export_job (job_key, status, done, total, updated_at)
             VALUES (:key, :status, 0, 0, :now)
             ON CONFLICT (job_key) DO UPDATE SET status = EXCLUDED.status, updated_at = EXCLUDED.updated_at',
            ['key' => $prefix . $hash, 'status' => self::READY, 'now' => $this->now()],
        );
        $dropped = $this->connection->fetchFirstColumn(
            'DELETE FROM zip_export_job
             WHERE job_key LIKE :prefix AND status = :superseded AND updated_at < :before
             RETURNING job_key',
            [
                'prefix' => $prefix . '%',
                'superseded' => self::SUPERSEDED,
                'before' => (new \DateTimeImmutable())->modify(sprintf('-%d seconds', self::SUPERSEDED_SECONDS))->format('Y-m-d H:i:s'),
            ],
        );

        return array_map(static fn (string $key): string => substr($key, \strlen($prefix)), $dropped);
    }

    private static function wantedKey(int $programId): string
    {
        return self::WANTED_PREFIX . $programId;
    }

    /**
     * Drops rows of builds that ended long ago without cleaning up after themselves (a failed
     * build, or a request whose content changed before the worker got to it), and of course zips
     * that have expired since.
     */
    public function prune(): void
    {
        $this->connection->executeStatement(
            'DELETE FROM zip_export_job WHERE status IN (:statuses) AND updated_at < :before',
            [
                'statuses' => [self::QUEUED, self::BUILDING, self::FAILED],
                'before' => (new \DateTimeImmutable('-1 day'))->format('Y-m-d H:i:s'),
            ],
            ['statuses' => ArrayParameterType::STRING],
        );
        $this->connection->executeStatement(
            'DELETE FROM zip_export_job WHERE status IN (:statuses) AND updated_at < :before',
            [
                'statuses' => [self::READY, self::SUPERSEDED],
                'before' => (new \DateTimeImmutable())->modify(sprintf('-%d days', ZipExport::MAX_AGE_DAYS))->format('Y-m-d H:i:s'),
            ],
            ['statuses' => ArrayParameterType::STRING],
        );
    }

    public function fail(string $key): void
    {
        $this->connection->executeStatement(
            'UPDATE zip_export_job SET status = :status, updated_at = :now WHERE job_key = :key',
            ['key' => $key, 'status' => self::FAILED, 'now' => $this->now()],
        );
    }

    public function finish(string $key): void
    {
        $this->connection->executeStatement('DELETE FROM zip_export_job WHERE job_key = :key', ['key' => $key]);
    }

    private function now(): string
    {
        return (new \DateTimeImmutable())->format('Y-m-d H:i:s');
    }
}
