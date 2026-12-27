<?php

namespace App\EventListener;

use App\Constants\DocumentOerRiskLevel;
use App\Constants\DocumentOerStatus;
use App\Entity\Document;
use App\Message\GenerateDocumentPreview;
use App\Message\GenerateToledoPreview;
use App\Repository\ToledoItemRepository;
use Doctrine\DBAL\Connection;
use Psr\Log\LoggerInterface;
use Symfony\Component\EventDispatcher\Attribute\AsEventListener;
use Symfony\Component\Messenger\Event\WorkerMessageFailedEvent;

/**
 * A conversion that ran out of retries (the converter kept timing out or was down) marks its
 * document failed, so the page stops saying the preview is on its way. The message itself goes
 * to the `failed` queue; `app:documents:generate-previews --failed` tries those documents again.
 * The same for office files on the Toledo tab, whose copies only the review page shows.
 *
 * Straight in the database: after an exception the entity manager may be closed.
 */
final class DocumentPreviewFailureListener
{
    public function __construct(
        private readonly Connection $connection,
        private readonly LoggerInterface $logger,
        private readonly ToledoItemRepository $toledoItems,
    ) {
    }

    #[AsEventListener]
    public function __invoke(WorkerMessageFailedEvent $event): void
    {
        $message = $event->getEnvelope()->getMessage();
        if ($message instanceof GenerateToledoPreview && !$event->willRetry()) {
            $this->toledoItems->finishPreview($message->itemId, Document::PREVIEW_FAILED);

            return;
        }
        if (!$message instanceof GenerateDocumentPreview || $event->willRetry()) {
            return;
        }

        $this->logger->warning(
            'No PDF preview for document {id}: {reason}',
            [
            'id' => $message->documentId,
            'reason' => $event->getThrowable()->getMessage(),
            ]
        );

        // Only while it is still about the same file and still waiting for this conversion.
        $this->connection->executeStatement(
            'UPDATE document
             SET preview_status = :failed,
                 oer_status = CASE WHEN oer_status = :oerPending THEN :oerSkipped ELSE oer_status END,
                 oer_risk_level = CASE WHEN oer_status = :oerPending THEN :oerNone ELSE oer_risk_level END
             WHERE id = :id AND file_name = :file AND preview_status = :pending',
            [
                'failed' => Document::PREVIEW_FAILED,
                'pending' => Document::PREVIEW_PENDING,
                'oerPending' => DocumentOerStatus::PENDING->value,
                'oerSkipped' => DocumentOerStatus::SKIPPED->value,
                'oerNone' => DocumentOerRiskLevel::NONE->value,
                'id' => $message->documentId,
                'file' => $message->fileName,
            ],
        );
    }
}
