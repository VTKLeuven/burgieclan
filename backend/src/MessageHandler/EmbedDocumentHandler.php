<?php

namespace App\MessageHandler;

use App\Message\EmbedDocument;
use App\Repository\DocumentRepository;
use App\Service\DocumentAnalysis\DocumentAnalyzer;
use Symfony\Component\Messenger\Attribute\AsMessageHandler;

/**
 * Adds the embedding to the latest screening of a document. When Kenny is away it is retried like
 * a screening; after that the document simply still has none, and the command finds it again.
 */
#[AsMessageHandler]
final class EmbedDocumentHandler
{
    public function __construct(
        private readonly DocumentRepository $documentRepository,
        private readonly DocumentAnalyzer $analyzer,
    ) {
    }

    public function __invoke(EmbedDocument $message): void
    {
        $document = $this->documentRepository->find($message->documentId);
        if (null !== $document) {
            $this->analyzer->embed($document);
        }
    }
}
