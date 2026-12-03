<?php

namespace App\Message;

/**
 * Make the PDF copy of one document's office file (App\MessageHandler\GenerateDocumentPreviewHandler).
 *
 * Carries the stored file name next to the id: if the file is replaced before the worker gets
 * here, the message is for a file that no longer exists and is dropped (the replacement queued
 * its own).
 */
final class GenerateDocumentPreview
{
    public function __construct(
        public readonly int $documentId,
        public readonly string $fileName,
    ) {
    }
}
