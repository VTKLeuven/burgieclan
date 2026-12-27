<?php

namespace App\Message;

/**
 * Build the zip of a selection (App\MessageHandler\BuildZipExportHandler), in the zip-worker.
 *
 * Carries ids, not the zip's key: the handler works out the content again, so a document that
 * changed while the message waited ends up in the zip as it is now. Selected documents were
 * checked against the user who asked when the message was queued.
 */
final class BuildZipExport
{
    /**
     * @param int[] $programIds
     * @param int[] $moduleIds
     * @param int[] $courseIds
     * @param int[] $documentIds
     * @param int[]|null $categoryIds the only folders to include, or none for all of them. Read
     *     with ??: a message queued before this was added has no value for it.
     */
    public function __construct(
        public readonly array $programIds = [],
        public readonly array $moduleIds = [],
        public readonly array $courseIds = [],
        public readonly array $documentIds = [],
        /** The key the request claimed for this zip (ZipExportJobs), released when the build ends. */
        public readonly ?string $claimedKey = null,
        public readonly ?array $categoryIds = null,
    ) {
    }
}
