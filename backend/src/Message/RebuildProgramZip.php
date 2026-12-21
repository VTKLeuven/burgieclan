<?php

namespace App\Message;

/**
 * Build the zip of a whole program ahead of time, at night, after its documents changed
 * (App\EventListener\ZipPrewarmListener), so the next person who downloads it does not wait.
 * Handled by App\MessageHandler\BuildZipExportHandler.
 */
final class RebuildProgramZip
{
    public function __construct(
        public readonly int $programId,
        /** The key that kept further changes from scheduling it again (ZipExportJobs). */
        public readonly string $scheduleKey,
    ) {
    }
}
