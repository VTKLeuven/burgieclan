<?php

namespace App\Service\Toledo;

use App\Constants\PreviewableFile;
use App\Entity\ToledoItem;
use App\Service\DocumentFileUrlGenerator;
use App\Service\PresignedUrlGenerator;
use App\Utils\DownloadFilename;
use DateInterval;
use League\Flysystem\Config;
use League\Flysystem\FilesystemException;
use League\Flysystem\FilesystemOperator;
use Psr\Log\LoggerInterface;
use RuntimeException;
use Symfony\Component\DependencyInjection\Attribute\Autowire;
use Symfony\Component\HttpFoundation\File\UploadedFile;
use Symfony\Component\HttpFoundation\UriSigner;
use Symfony\Component\Routing\Generator\UrlGeneratorInterface;

/**
 * The files of the Toledo tab. They live in a folder of the documents storage rather than one of
 * their own, so moving a document here is a copy inside one bucket, which S3 does by itself, and
 * the backup covers them with the documents.
 */
class ToledoFileStore
{
    private const FOLDER = 'toledo/';

    public function __construct(
        #[Autowire(service: 'default.storage')]
        private readonly FilesystemOperator $storage,
        private readonly PresignedUrlGenerator $presignedUrlGenerator,
        private readonly UriSigner $uriSigner,
        private readonly UrlGeneratorInterface $urlGenerator,
        private readonly LoggerInterface $logger,
    ) {}

    /**
     * @throws FilesystemException
     */
    public function store(ToledoItem $item, UploadedFile $upload): void
    {
        $stream = fopen($upload->getPathname(), 'rb');
        if (false === $stream) {
            throw new RuntimeException('The uploaded file could not be read.');
        }
        try {
            $this->storage->writeStream(self::path($item), $stream);
        } finally {
            if (is_resource($stream)) {
                fclose($stream);
            }
        }
    }

    /**
     * Copies a regular document's stored file.
     *
     * @throws FilesystemException
     */
    public function copyDocument(string $documentFileName, ToledoItem $item): void
    {
        // Not retaining visibility spares the bucket a GetObjectAcl call, which not every
        // S3-compatible store implements; the copy stays private either way.
        $this->storage->copy($documentFileName, self::path($item), [Config::OPTION_RETAIN_VISIBILITY => false]);
    }

    /**
     * @return resource
     *
     * @throws FilesystemException
     */
    public function readStream(ToledoItem $item)
    {
        return $this->storage->readStream(self::path($item));
    }

    /** Best effort: a file that cannot be deleted is logged, not fatal, since nothing links to it any more. */
    public function delete(string $fileName): void
    {
        try {
            $this->storage->delete(self::FOLDER . $fileName);
        } catch (FilesystemException $exception) {
            $this->logger->warning(
                'Could not delete Toledo file "{file}": {message}',
                ['file' => $fileName, 'message' => $exception->getMessage()]
            );
        }
    }

    /**
     * A short-lived link that is its own authorisation, like DocumentFileUrlGenerator's: a
     * pre-signed bucket URL on S3, a signed URL to ToledoFileController on local storage.
     */
    public function url(ToledoItem $item): string
    {
        $contentType = PreviewableFile::contentTypeFor((string) $item->getFileName());
        if ($this->presignedUrlGenerator->isEnabled()) {
            return $this->presignedUrlGenerator->generateForKey(
                'documents/' . self::path($item),
                self::downloadName($item),
                inline: null !== $contentType,
                contentType: $contentType ?? 'application/octet-stream',
            );
        }

        return $this->uriSigner->sign(
            $this->urlGenerator->generate('toledo_file_signed', ['fileName' => $item->getFileName()]),
            new DateInterval(sprintf('PT%dM', DocumentFileUrlGenerator::TTL_MINUTES))
        );
    }

    public static function downloadName(ToledoItem $item): string
    {
        return DownloadFilename::forTitle($item->getTitle(), (string) $item->getExtension());
    }

    private static function path(ToledoItem $item): string
    {
        return self::FOLDER . $item->getFileName();
    }
}
