<?php

namespace App\Message;

/**
 * Build the zip of a course ahead of time, a few minutes after its documents changed
 * (App\EventListener\ZipPrewarmListener), so downloading a course does not start with waiting.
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
