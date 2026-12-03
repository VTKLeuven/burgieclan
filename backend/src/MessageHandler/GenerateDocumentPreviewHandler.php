<?php

namespace App\MessageHandler;

use App\Constants\PreviewableFile;
use App\Entity\Document;
use App\Message\GenerateDocumentPreview;
use App\Repository\DocumentRepository;
use App\Service\DocumentPreview\ConversionFailedException;
use App\Service\DocumentPreview\DocumentPreviewStore;
use App\Service\DocumentPreview\GotenbergConverter;
use Doctrine\ORM\EntityManagerInterface;
use League\Flysystem\FilesystemException;
use League\Flysystem\FilesystemOperator;
use Psr\Log\LoggerInterface;
use Symfony\Component\DependencyInjection\Attribute\Autowire;
use Symfony\Component\Messenger\Attribute\AsMessageHandler;

/**
 * Converts a document's office file to PDF and stores the copy, run by the worker.
 *
 * A file that cannot be converted is marked failed and the page falls back to "no preview,
 * download the original". A converter that is down makes the message fail, and Messenger
 * retries it (messenger.yaml); when it runs out of retries DocumentPreviewFailureListener marks
 * the document failed.
 */
#[AsMessageHandler]
final class GenerateDocumentPreviewHandler
{
    public function __construct(
        private readonly DocumentRepository $documentRepository,
        private readonly EntityManagerInterface $entityManager,
        private readonly GotenbergConverter $converter,
        private readonly DocumentPreviewStore $previewStore,
        #[Autowire(service: 'default.storage')]
        private readonly FilesystemOperator $documentStorage,
        private readonly LoggerInterface $logger,
    ) {
    }

    public function __invoke(GenerateDocumentPreview $message): void
    {
        $document = $this->documentRepository->find($message->documentId);
        // Deleted, or given another file since: the message is about a file that is gone.
        if (null === $document || $document->getFileName() !== $message->fileName) {
            return;
        }
        $fileName = $message->fileName;

        if (!PreviewableFile::convertsToPdf($fileName)) {
            $document->setPreviewStatus(null);
            $this->entityManager->flush();

            return;
        }

        // Queued twice (a backfill next to an upload, or migrated twins sharing one stored file):
        // reuse the existing copy instead of running LibreOffice again.
        if ($this->previewStore->exists($fileName)) {
            if (Document::PREVIEW_READY !== $document->getPreviewStatus()) {
                $document->setPreviewStatus(Document::PREVIEW_READY);
                $this->entityManager->flush();
            }

            return;
        }

        try {
            $size = $this->documentStorage->fileSize($fileName);
        } catch (FilesystemException $e) {
            $this->fail($document, sprintf('original file unreadable: %s', $e->getMessage()));

            return;
        }
        if ($size > GotenbergConverter::MAX_SOURCE_BYTES) {
            $this->fail($document, sprintf('original is %d bytes, over the limit', $size));

            return;
        }

        $pdf = fopen('php://temp/maxmemory:' . (8 * 1024 * 1024), 'w+b');
        if (false === $pdf) {
            throw new \RuntimeException('Could not open a temporary stream.');
        }

        try {
            $source = $this->documentStorage->readStream($fileName);
            try {
                $this->converter->convert($source, $fileName, $pdf);
            } finally {
                if (is_resource($source)) {
                    fclose($source);
                }
            }
        } catch (ConversionFailedException $e) {
            fclose($pdf);
            if ($e->permanent) {
                $this->fail($document, $e->getMessage());

                return;
            }
            // Retried by Messenger; the document stays pending meanwhile.
            throw $e;
        } catch (FilesystemException $e) {
            fclose($pdf);
            $this->fail($document, sprintf('original file unreadable: %s', $e->getMessage()));

            return;
        }

        rewind($pdf);
        $this->previewStore->write($fileName, $pdf);
        fclose($pdf);

        // The conversion took a while; the document may have been given a new file meanwhile.
        $this->entityManager->refresh($document);
        if ($document->getFileName() !== $fileName) {
            if (!$this->documentRepository->isFileSharedWithOtherDocument($fileName, $document->getId())) {
                $this->previewStore->delete($fileName);
            }

            return;
        }

        $document->setPreviewStatus(Document::PREVIEW_READY);
        $this->entityManager->flush();
    }

    private function fail(Document $document, string $reason): void
    {
        $this->logger->warning(
            'No PDF preview for document {id}: {reason}',
            [
            'id' => $document->getId(),
            'reason' => $reason,
            ]
        );
        $document->setPreviewStatus(Document::PREVIEW_FAILED);
        $this->entityManager->flush();
    }
}
