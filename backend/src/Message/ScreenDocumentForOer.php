<?php

namespace App\Message;

/**
 * Queued on the low-priority `oer_screening` Messenger queue whenever a screenable Document is
 * uploaded (or once its Office-to-PDF preview finishes) or when a moderator requests a re-screen.
 *
 * Handled by App\MessageHandler\ScreenDocumentForOerHandler.
 */
final readonly class ScreenDocumentForOer
{
    public function __construct(
        public int $documentId,
        public string $fileName,
        public bool $force = false,
    ) {
    }
}
