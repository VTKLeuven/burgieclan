<?php

namespace App\MessageHandler;

use App\Entity\Document;
use App\Message\GenerateToledoPreview;
use App\Repository\ToledoItemRepository;
use App\Service\DocumentPreview\ConversionFailedException;
use App\Service\DocumentPreview\GotenbergConverter;
use App\Service\Toledo\ToledoFileStore;
use League\Flysystem\FilesystemException;
use Psr\Log\LoggerInterface;
use RuntimeException;
use Symfony\Component\Messenger\Attribute\AsMessageHandler;

/**
 * Converts an office file on the Toledo tab to PDF for the review page, run by the worker. Like
 * GenerateDocumentPreviewHandler: what cannot be converted is marked failed, and a converter that
 * is down makes Messenger try again, until DocumentPreviewFailureListener marks it failed.
 */
#[AsMessageHandler]
final class GenerateToledoPreviewHandler
{
    public function __construct(
        private readonly ToledoItemRepository $items,
        private readonly ToledoFileStore $store,
        private readonly GotenbergConverter $converter,
        private readonly LoggerInterface $logger,
    ) {}

    public function __invoke(GenerateToledoPreview $message): void
    {
        $item = $this->items->find($message->itemId);
        $fileName = $item?->getFileName();
        // Reviewed or deleted since: nobody needs the copy any more.
        if (null === $item || null === $fileName || $item->isReviewed()) {
            return;
        }

        $pdf = fopen('php://temp/maxmemory:' . (8 * 1024 * 1024), 'w+b');
        if (false === $pdf) {
            throw new RuntimeException('Could not open a temporary stream.');
        }

        try {
            if ($this->store->size($item) > GotenbergConverter::MAX_SOURCE_BYTES) {
                throw new ConversionFailedException('the original is over the size limit', true);
            }
            $source = $this->store->readStream($item);
            try {
                $this->converter->convert($source, $fileName, $pdf);
            } finally {
                if (is_resource($source)) {
                    fclose($source);
                }
            }
            rewind($pdf);
            $this->store->writePreview($item, $pdf);
        } catch (ConversionFailedException | FilesystemException $exception) {
            if ($exception instanceof ConversionFailedException && !$exception->permanent) {
                throw $exception;
            }
            $this->logger->warning(
                'No PDF preview for Toledo item {id}: {reason}',
                ['id' => $message->itemId, 'reason' => $exception->getMessage()]
            );
            $this->items->finishPreview($message->itemId, Document::PREVIEW_FAILED);

            return;
        } finally {
            fclose($pdf);
        }

        if (!$this->items->finishPreview($message->itemId, Document::PREVIEW_READY)) {
            $this->store->deletePreview($fileName);
        }
    }
}
