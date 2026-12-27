<?php

namespace App\Service;

use Aws\S3\S3Client;
use League\Flysystem\FilesystemException;
use League\Flysystem\FilesystemOperator;
use Symfony\Component\DependencyInjection\Attribute\Autowire;

/**
 * Reads one part of a stored file, for a Range request. Flysystem only reads whole files, which
 * would keep a PHP worker busy for all of a 200 MB file when a reader needs its first pages.
 */
class StorageRangeReader
{
    /**
     * The most one answer holds. A server may send less than was asked: browsers (and the review
     * page) then ask for the rest, so a video never occupies a worker for longer than this takes.
     */
    public const MAX_BYTES = 4 * 1024 * 1024;

    public function __construct(
        #[Autowire(service: 's3_client', lazy: true)]
        private readonly S3Client $s3Client,
        #[Autowire(env: 'S3_BUCKET')]
        private readonly string $bucket,
        #[Autowire(env: 'DOCUMENT_STORAGE')]
        private readonly string $documentStorage,
    ) {}

    /**
     * @param string $bucketPrefix the storage's prefix in the bucket (flysystem.yaml)
     * @param string $range        the request's Range header
     *
     * @return array{data: string, start: int, total: int}|null null when the header is not one plain
     *                                                          range, so the whole file is the answer;
     *                                                          no data when it starts past the end
     *
     * @throws FilesystemException
     */
    public function read(FilesystemOperator $storage, string $bucketPrefix, string $path, string $range): ?array
    {
        if (1 !== preg_match('/^bytes=(\d{0,15})-(\d{0,15})$/D', $range, $match) || '' === $match[1] . $match[2]) {
            return null;
        }
        $total = $storage->fileSize($path);
        if ('' === $match[1]) {
            // "-500": the last 500 bytes.
            $start = max(0, $total - (int) $match[2]);
            $end = $total - 1;
        } else {
            $start = (int) $match[1];
            $end = '' === $match[2] ? $total - 1 : min((int) $match[2], $total - 1);
        }
        if ($start > $end) {
            return ['data' => '', 'start' => $start, 'total' => $total];
        }
        $length = min($end - $start + 1, self::MAX_BYTES);

        if ('s3' === $this->documentStorage) {
            $object = $this->s3Client->getObject(
                [
                    'Bucket' => $this->bucket,
                    'Key' => $bucketPrefix . $path,
                    'Range' => sprintf('bytes=%d-%d', $start, $start + $length - 1),
                ]
            );

            return ['data' => (string) $object['Body'], 'start' => $start, 'total' => $total];
        }

        $stream = $storage->readStream($path);
        try {
            $data = stream_get_contents($stream, $length, $start);
        } finally {
            fclose($stream);
        }

        return ['data' => (string) $data, 'start' => $start, 'total' => $total];
    }
}
