<?php

namespace App\MessageHandler;

use App\Message\ScreenDocumentForOer;
use App\Repository\DocumentRepository;
use App\Service\DocumentAnalysis\DocumentAnalyzer;
use Symfony\Component\Messenger\Attribute\AsMessageHandler;

/**
 * Runs Kenny OER compliance screening, AI description generation, and optional semantic embedding
 * on the `oer_screening` worker queue.
 *
 * Transient Kenny outages (KennyUnavailableException) intentionally bubble up so Messenger retries
 * with backoff; when retries run out, DocumentAnalysisFailureListener marks the check as `error`.
 */
#[AsMessageHandler]
final class ScreenDocumentForOerHandler
{
    public function __construct(
        private readonly DocumentRepository $documentRepository,
        private readonly DocumentAnalyzer $analyzer,
    ) {
    }

    public function __invoke(ScreenDocumentForOer $message): void
    {
        $document = $this->documentRepository->find($message->documentId);
        // Deleted, or given a replacement file since: drop stale screening jobs.
        if (null === $document || $document->getFileName() !== $message->fileName) {
            return;
        }

        $this->analyzer->analyze($document, $message->force);
    }
}
