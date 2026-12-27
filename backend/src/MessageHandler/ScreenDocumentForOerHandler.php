<?php

namespace App\MessageHandler;

use App\Entity\Document;
use App\Message\GenerateDocumentPreview;
use App\Message\ScreenDocumentForOer;
use App\Repository\DocumentRepository;
use App\Service\DocumentAnalysis\DocumentAnalyzer;
use Symfony\Component\Messenger\Attribute\AsMessageHandler;
use Symfony\Component\Messenger\MessageBusInterface;

/**
 * Runs Kenny OER compliance screening, AI description generation, and optional semantic embedding
 * on the `oer_screening` and `oer_backfill` worker queues.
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
        private readonly MessageBusInterface $bus,
    ) {
    }

    public function __invoke(ScreenDocumentForOer $message): void
    {
        $document = $this->documentRepository->find($message->documentId);
        // Deleted, or given a replacement file since: drop stale screening jobs.
        if (null === $document || $document->getFileName() !== $message->fileName) {
            return;
        }

        $analysis = $this->analyzer->analyze($document, $message->force);

        // No result means an office file without its PDF copy. GenerateDocumentPreviewHandler queues
        // the screening again once there is one; make sure a conversion is really on its way (the
        // copy may never have been made, or be gone from storage), or this stays pending for good.
        if (null === $analysis && Document::PREVIEW_PENDING !== $document->getPreviewStatus()) {
            $this->documentRepository->markPreviewPending($message->documentId, $message->fileName);
            $this->bus->dispatch(new GenerateDocumentPreview($message->documentId, $message->fileName));
        }
    }
}
