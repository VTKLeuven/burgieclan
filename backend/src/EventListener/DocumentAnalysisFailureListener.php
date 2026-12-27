<?php

namespace App\EventListener;

use App\Constants\DocumentOerRiskLevel;
use App\Constants\DocumentOerStatus;
use App\Entity\DocumentAnalysis;
use App\Message\ScreenDocumentForOer;
use App\Service\DocumentAnalysis\OerRubricLoader;
use DateTimeImmutable;
use Doctrine\DBAL\Connection;
use Psr\Log\LoggerInterface;
use Symfony\Component\EventDispatcher\Attribute\AsEventListener;
use Symfony\Component\Messenger\Event\WorkerMessageFailedEvent;

/**
 * When a Kenny screening job exhausts its retries (e.g. Kenny stayed offline or timed out),
 * records the terminal `error` state directly via DBAL so the document stops appearing as
 * `pending` and moderators see why screening did not complete.
 *
 * Uses raw DBAL like DocumentPreviewFailureListener because the EntityManager may be closed
 * after a worker exception.
 */
final class DocumentAnalysisFailureListener
{
    public function __construct(
        private readonly Connection $connection,
        private readonly OerRubricLoader $rubricLoader,
        private readonly LoggerInterface $logger,
    ) {
    }

    #[AsEventListener]
    public function __invoke(WorkerMessageFailedEvent $event): void
    {
        $message = $event->getEnvelope()->getMessage();
        if (!$message instanceof ScreenDocumentForOer || $event->willRetry()) {
            return;
        }

        $reason = mb_substr($event->getThrowable()->getMessage(), 0, 2000);
        $this->logger->warning(
            'Kenny OER screening gave up for document {id}: {reason}',
            [
                'id' => $message->documentId,
                'reason' => $reason,
            ]
        );

        $updated = $this->connection->executeStatement(
            'UPDATE document SET oer_status = :error, oer_risk_level = :none
             WHERE id = :id AND file_name = :file',
            [
                'error' => DocumentOerStatus::ERROR->value,
                'none' => DocumentOerRiskLevel::NONE->value,
                'id' => $message->documentId,
                'file' => $message->fileName,
            ],
        );

        if ($updated <= 0) {
            return;
        }

        $now = (new DateTimeImmutable('now'))->format('Y-m-d H:i:s');
        try {
            $rubricVersion = $this->rubricLoader->load()->version;
        } catch (\Throwable) {
            $rubricVersion = 'unknown';
        }

        $this->connection->executeStatement(
            'INSERT INTO document_analysis (
                document_id, file_name, rubric_version, status, risk_level,
                findings, topics, embedding_status, extraction_method,
                error_message, analyzed_at, created_at, updated_at
             ) VALUES (
                :documentId, :fileName, :rubricVersion, :status, :riskLevel,
                :findings, :topics, :embeddingStatus, :extractionMethod,
                :errorMessage, :now, :now, :now
             )',
            [
                'documentId' => $message->documentId,
                'fileName' => $message->fileName,
                'rubricVersion' => $rubricVersion,
                'status' => DocumentOerStatus::ERROR->value,
                'riskLevel' => DocumentOerRiskLevel::NONE->value,
                'findings' => '[]',
                'topics' => '[]',
                'embeddingStatus' => DocumentAnalysis::EMBEDDING_SKIPPED,
                'extractionMethod' => DocumentAnalysis::EXTRACTION_NONE,
                'errorMessage' => $reason,
                'now' => $now,
            ],
        );
    }
}
