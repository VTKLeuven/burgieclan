<?php

namespace App\Service\DocumentPreview;

use App\Entity\Document;
use League\Flysystem\FilesystemException;
use League\Flysystem\FilesystemOperator;
use Symfony\Component\DependencyInjection\Attribute\Target;

/**
 * The generated PDF copies of office documents, in the previews storage (flysystem.yaml).
 *
 * A copy is named after the stored file it was made from, plus ".pdf": the stored name is
 * unique (SmartUniqueNamer), so replacing a document's file gives its copy a new name too and
 * a stale copy can never be served for a new file.
 */
class DocumentPreviewStore
{
    /** Where the copies live in the bucket, for pre-signed links (see flysystem.yaml). */
    public const BUCKET_PREFIX = 'previews/';

    public function __construct(
        #[Target('previews.storage')]
        private readonly FilesystemOperator $storage,
    ) {
    }

    public static function nameFor(string $fileName): string
    {
        return $fileName . '.pdf';
    }

    /**
     * The copy's name when the document has one ready, else null.
     */
    public function readyName(Document $document): ?string
    {
        $fileName = $document->getFileName();
        if (null === $fileName || Document::PREVIEW_READY !== $document->getPreviewStatus()) {
            return null;
        }

        return self::nameFor($fileName);
    }

    /**
     * @param resource $stream
     *
     * @throws FilesystemException
     */
    public function write(string $fileName, $stream): void
    {
        $this->storage->writeStream(self::nameFor($fileName), $stream);
    }

    public function exists(string $fileName): bool
    {
        try {
            return $this->storage->fileExists(self::nameFor($fileName));
        } catch (FilesystemException) {
            return false;
        }
    }

    /**
     * Removes the copy made from this stored file, if there is one. Never throws: a copy left
     * behind is only wasted space, and must not stop a document from being deleted.
     */
    public function delete(string $fileName): void
    {
        try {
            $this->storage->delete(self::nameFor($fileName));
        } catch (FilesystemException) {
        }
    }

    /**
     * @return array{stream: resource, size: int}|null
     */
    public function open(string $fileName): ?array
    {
        $name = self::nameFor($fileName);
        try {
            return ['size' => $this->storage->fileSize($name), 'stream' => $this->storage->readStream($name)];
        } catch (FilesystemException) {
            return null;
        }
    }
}
