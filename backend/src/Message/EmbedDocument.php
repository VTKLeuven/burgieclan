<?php

namespace App\Message;

/**
 * Make the semantic embedding of a document that was screened before, and nothing else
 * (App\MessageHandler\EmbedDocumentHandler). Queued by `app:documents:screen-oer --missing-embedding`.
 */
final readonly class EmbedDocument
{
    public function __construct(
        public int $documentId,
    ) {
    }
}
