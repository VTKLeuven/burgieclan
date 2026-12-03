<?php

namespace App\EventListener;

use App\Constants\PreviewableFile;
use App\Entity\Document;
use App\Message\GenerateDocumentPreview;
use App\Service\DocumentPreview\DocumentPreviewStore;
use Doctrine\Bundle\DoctrineBundle\Attribute\AsDoctrineListener;
use Doctrine\DBAL\Connection;
use Doctrine\ORM\Event\PostFlushEventArgs;
use Doctrine\ORM\Events as DoctrineEvents;
use Symfony\Component\EventDispatcher\Attribute\AsEventListener;
use Symfony\Component\Messenger\MessageBusInterface;
use Vich\UploaderBundle\Event\Event;
use Vich\UploaderBundle\Event\Events;

/**
 * Keeps a document's PDF copy in step with its file.
 *
 *  - A new or replacing office file marks the document pending and, once the flush has gone
 *    through (only then does a new document have an id), queues its conversion for the worker.
 *  - A file that is removed, because its document is deleted or it is being replaced, takes
 *    its copy with it, at the moment VichUploader removes the file itself: during the flush for
 *    a replaced file, after it for a deleted document.
 *
 * Both hang off VichUploader's own events, so every path that sets or removes a file through
 * the entity (the upload API, the admin, the bulk upload, the Seafile import) is covered.
 * Documents removed straight in the database leave their copy behind; it is never served, as
 * nothing points at it any more.
 */
#[AsDoctrineListener(event: DoctrineEvents::postFlush)]
final class DocumentPreviewListener
{
    /** @var array<int, Document> spl_object_id => document */
    private array $toConvert = [];

    public function __construct(
        private readonly MessageBusInterface $bus,
        private readonly DocumentPreviewStore $previewStore,
        private readonly Connection $connection,
    ) {
    }

    #[AsEventListener(event: Events::POST_UPLOAD)]
    public function onPostUpload(Event $event): void
    {
        $document = $event->getObject();
        if (!$document instanceof Document) {
            return;
        }

        $fileName = $document->getFileName();
        if (null !== $fileName && PreviewableFile::convertsToPdf($fileName)) {
            $document->setPreviewStatus(Document::PREVIEW_PENDING);
            $this->toConvert[spl_object_id($document)] = $document;
        } else {
            $document->setPreviewStatus(null);
        }
    }

    #[AsEventListener(event: Events::PRE_REMOVE)]
    public function onPreRemove(Event $event): void
    {
        $document = $event->getObject();
        if (!$document instanceof Document) {
            return;
        }

        $fileName = $document->getFileName();
        if (null === $fileName || !PreviewableFile::convertsToPdf($fileName)) {
            return;
        }

        // Migrated Seafile documents on identical courses can share one stored file; keep the PDF
        // copy while another document still points at it.
        if ($this->isSharedFile($fileName, $document->getId())) {
            return;
        }

        $this->previewStore->delete($fileName);
    }

    private function isSharedFile(string $fileName, ?int $excludeDocumentId): bool
    {
        if (null === $excludeDocumentId) {
            return false !== $this->connection->fetchOne(
                'SELECT 1 FROM document WHERE file_name = :fileName LIMIT 1',
                ['fileName' => $fileName],
            );
        }

        return false !== $this->connection->fetchOne(
            'SELECT 1 FROM document WHERE file_name = :fileName AND id <> :id LIMIT 1',
            ['fileName' => $fileName, 'id' => $excludeDocumentId],
        );
    }

    public function postFlush(PostFlushEventArgs $args): void
    {
        $toConvert = $this->toConvert;
        $this->toConvert = [];
        foreach ($toConvert as $document) {
            $id = $document->getId();
            $fileName = $document->getFileName();
            if (null !== $id && null !== $fileName && Document::PREVIEW_PENDING === $document->getPreviewStatus()) {
                $this->bus->dispatch(new GenerateDocumentPreview($id, $fileName));
            }
        }
    }
}
