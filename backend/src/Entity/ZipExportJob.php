<?php

namespace App\Entity;

use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;

/**
 * A zip that is queued or being built, a program or course zip that is scheduled to be built
 * again, or the zip of a course that was made ahead of time.
 *
 * Only here so the table is part of the schema: App\Service\ZipExport\ZipExportJobs reads and
 * writes the rows with plain SQL, because claiming one has to be a single atomic statement (two
 * people who click at once must queue one build, not two). The backend and the zip-worker do
 * not share a cache, so this table is how a request sees what the worker is doing.
 *
 * A row is deleted when its work is done; one left behind by a worker that died is simply
 * claimed again once it is stale (see ZipExportJobs).
 */
#[ORM\Entity]
#[ORM\Table(name: 'zip_export_job')]
class ZipExportJob
{
    /** The zip's content hash, or a prefixed key for the other kinds (see ZipExportJobs). */
    #[ORM\Id]
    #[ORM\Column(length: 128)]
    private string $jobKey;

    /** One of the constants of ZipExportJobs. */
    #[ORM\Column(length: 16)]
    private string $status;

    #[ORM\Column(type: Types::INTEGER, options: ['default' => 0])]
    private int $done = 0;

    #[ORM\Column(type: Types::INTEGER, options: ['default' => 0])]
    private int $total = 0;

    /** Last sign of life: when it was claimed, or the builder's latest progress. */
    #[ORM\Column(type: Types::DATETIME_IMMUTABLE)]
    private \DateTimeImmutable $updatedAt;

    public function __construct(string $jobKey, string $status)
    {
        $this->jobKey = $jobKey;
        $this->status = $status;
        $this->updatedAt = new \DateTimeImmutable();
    }

    public function getJobKey(): string
    {
        return $this->jobKey;
    }

    public function getStatus(): string
    {
        return $this->status;
    }

    public function getDone(): int
    {
        return $this->done;
    }

    public function getTotal(): int
    {
        return $this->total;
    }

    public function getUpdatedAt(): \DateTimeImmutable
    {
        return $this->updatedAt;
    }
}
