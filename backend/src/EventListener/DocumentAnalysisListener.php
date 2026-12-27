<?php

namespace App\EventListener;

use App\Constants\DocumentOerRiskLevel;
use App\Constants\DocumentOerStatus;
use App\Constants\Feature;
use App\Constants\PreviewableFile;
use App\Entity\Document;
use App\Message\ScreenDocumentForOer;
use App\Service\DocumentAnalysis\DocumentContentExtractor;
use App\Service\DocumentAnalysis\KennyConfig;
use App\Service\Feature\FeatureFlags;
use Doctrine\Bundle\DoctrineBundle\Attribute\AsDoctrineListener;
use Doctrine\ORM\Event\PostFlushEventArgs;
use Doctrine\ORM\Events as DoctrineEvents;
use Symfony\Component\EventDispatcher\Attribute\AsEventListener;
use Symfony\Component\Messenger\MessageBusInterface;
use Vich\UploaderBundle\Event\Event;
use Vich\UploaderBundle\Event\Events;

/**
 * Keeps a Document's Kenny OER screening in step with uploaded/replaced files.
 *
 *  - Every new or replaced file clears any stale `oer_status` / `oer_risk_level` from the previous file.
 *  - When Kenny is configured (`AI_API_URL`) and `Feature::DOCUMENT_OER_SCREENING` is switched on:
 *      - PDFs, images, and text files are marked `pending` and queued on `oer_screening` once the
 *        flush commits (when the new Document has an id).
 *      - Office files (`PreviewableFile::convertsToPdf`) are marked `pending` here and dispatched
 *        by GenerateDocumentPreviewHandler as soon as Gotenberg finishes the PDF copy.
 *      - Unsupported file types (archives, CAD, videos, spreadsheets) are marked `skipped`.
 *  - ToledoItem is intentionally excluded (Toledo tab has a separate exception).
 */
#[AsDoctrineListener(event: DoctrineEvents::postFlush)]
final class DocumentAnalysisListener
{
    /** @var array<int, Document> spl_object_id => document */
    private array $toScreen = [];

    public function __construct(
        private readonly MessageBusInterface $bus,
        private readonly KennyConfig $kennyConfig,
        private readonly FeatureFlags $features,
    ) {
    }

    #[AsEventListener(event: Events::POST_UPLOAD)]
    public function onPostUpload(Event $event): void
    {
        $document = $event->getObject();
        if (!$document instanceof Document) {
            return;
        }

        // Replacing a file always invalidates the previous screening state.
        $document->setOerStatus(null);
        $document->setOerRiskLevel(null);

        if (!$this->kennyConfig->isConfigured() || !$this->features->isEnabled(Feature::DOCUMENT_OER_SCREENING)) {
            return;
        }

        $fileName = $document->getFileName();
        if (null === $fileName || '' === trim($fileName)) {
            return;
        }

        if (PreviewableFile::convertsToPdf($fileName)) {
            // Wait for GenerateDocumentPreviewHandler to produce the PDF copy before screening.
            $document->setOerStatus(DocumentOerStatus::PENDING->value);
            $document->setOerRiskLevel(DocumentOerRiskLevel::NONE->value);

            return;
        }

        if (DocumentContentExtractor::isSupportedFileName($fileName)) {
            $document->setOerStatus(DocumentOerStatus::PENDING->value);
            $document->setOerRiskLevel(DocumentOerRiskLevel::NONE->value);
            $this->toScreen[spl_object_id($document)] = $document;

            return;
        }

        $document->setOerStatus(DocumentOerStatus::SKIPPED->value);
        $document->setOerRiskLevel(DocumentOerRiskLevel::NONE->value);
    }

    public function postFlush(PostFlushEventArgs $args): void
    {
        $toScreen = $this->toScreen;
        $this->toScreen = [];

        foreach ($toScreen as $document) {
            $id = $document->getId();
            $fileName = $document->getFileName();
            if (
                null !== $id
                && null !== $fileName
                && DocumentOerStatus::PENDING->value === $document->getOerStatus()
            ) {
                $this->bus->dispatch(new ScreenDocumentForOer($id, $fileName));
            }
        }
    }
}
