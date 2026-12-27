<?php

namespace App\Message;

/**
 * Build the zip of a course ahead of time, shortly after someone changed its documents
 * (App\EventListener\ZipPrewarmListener), so the next person who downloads it does not wait.
 * Handled by App\MessageHandler\BuildZipExportHandler.
 */
final class RebuildCourseZip
{
    public function __construct(
        public readonly int $courseId,
        /** The key that kept further changes from scheduling it again (ZipExportJobs). */
        public readonly string $scheduleKey,
    ) {
    }
}
