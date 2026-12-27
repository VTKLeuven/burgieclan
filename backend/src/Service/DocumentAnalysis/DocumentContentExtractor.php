<?php

namespace App\Service\DocumentAnalysis;

use App\Constants\PreviewableFile;
use App\Entity\Document;
use App\Service\DocumentPreview\DocumentPreviewStore;
use League\Flysystem\FilesystemException;
use League\Flysystem\FilesystemOperator;
use Symfony\Component\DependencyInjection\Attribute\Autowire;
use Symfony\Component\Process\Exception\ProcessFailedException;
use Symfony\Component\Process\Exception\RuntimeException as ProcessRuntimeException;
use Symfony\Component\Process\Process;

/**
 * Extracts text and/or visual page images from a Document for Kenny analysis.
 *
 *  - Plain text & source files (`PreviewableFile::KIND_TEXT`): read directly from `default.storage`.
 *  - Images (`PreviewableFile::KIND_IMAGE`): normalized & downscaled via GD into a JPEG data URI.
 *  - PDFs (native or Gotenberg-converted PDFs from `previews.storage`): inspected page-by-page with
 *    `pdfinfo` + `pdftotext -layout` (`poppler-utils`). Pages with enough text go to the fast text
 *    chunk pipeline; low-text / scanned pages are rendered on demand in batches with `pdftoppm`.
 *  - Archives, binaries, CAD, videos, spreadsheets: marked `unsupported_type` (never falsely clean).
 *
 * Process calls use argument arrays with strict timeouts (zero shell interpolation) and clean up
 * their temporary directory via ExtractedDocument::cleanup().
 */
class DocumentContentExtractor
{
    public const MAX_SOURCE_BYTES = 100 * 1024 * 1024;
    public const MAX_TEXT_BYTES = 2 * 1024 * 1024;
    public const MIN_PAGE_TEXT_CHARS = 40;
    public const MAX_IMAGE_DIMENSION = 1400;
    public const PDF_RENDER_DPI = 140;

    private const PDFINFO_TIMEOUT_SECONDS = 20;
    private const PDFTOTEXT_TIMEOUT_SECONDS = 45;
    private const PDFTOPPM_TIMEOUT_SECONDS = 45;

    public function __construct(
        #[Autowire(service: 'default.storage')]
        private readonly FilesystemOperator $documentStorage,
        private readonly DocumentPreviewStore $previewStore,
    ) {
    }

    /**
     * Whether this file extension can ever be screened (directly or after Gotenberg conversion).
     */
    public static function isSupportedFileName(?string $fileName): bool
    {
        if (null === $fileName || '' === trim($fileName)) {
            return false;
        }

        return PreviewableFile::convertsToPdf($fileName)
            || PreviewableFile::isPdf($fileName)
            || PreviewableFile::isImage($fileName)
            || PreviewableFile::isText($fileName);
    }

    public function extract(Document $document): ExtractedDocument
    {
        $fileName = $document->getFileName();
        if (null === $fileName || '' === trim($fileName)) {
            return ExtractedDocument::skipped('no_file');
        }

        if (PreviewableFile::convertsToPdf($fileName)) {
            return $this->extractOfficeDocument($document, $fileName);
        }

        if (PreviewableFile::isPdf($fileName)) {
            return $this->extractPdfFromStorage($this->documentStorage, $fileName);
        }

        if (PreviewableFile::isImage($fileName)) {
            return $this->extractImage($fileName);
        }

        if (PreviewableFile::isText($fileName)) {
            return $this->extractTextFile($fileName);
        }

        return ExtractedDocument::skipped('unsupported_type');
    }

    /**
     * Renders a small batch of 1-indexed PDF pages to compact JPEG data URIs via `pdftoppm` + GD.
     *
     * @param list<int> $pageNumbers
     *
     * @return list<array{page: int, data_uri: string}>
     */
    public function renderPdfPages(string $pdfPath, array $pageNumbers): array
    {
        if ([] === $pageNumbers) {
            return [];
        }

        $renderDir = $this->createTempDir('oer_render_');
        $images = [];

        try {
            foreach ($pageNumbers as $page) {
                $prefix = $renderDir . '/page_' . $page;
                $process = new Process(
                    [
                        'pdftoppm',
                        '-png',
                        '-r',
                        (string) self::PDF_RENDER_DPI,
                        '-scale-to',
                        (string) self::MAX_IMAGE_DIMENSION,
                        '-f',
                        (string) $page,
                        '-l',
                        (string) $page,
                        '-singlefile',
                        $pdfPath,
                        $prefix,
                    ]
                );
                $process->setTimeout(self::PDFTOPPM_TIMEOUT_SECONDS);
                $this->runPopplerProcess($process, 'pdftoppm');

                $pngPath = $prefix . '.png';
                if (!is_file($pngPath)) {
                    continue;
                }
                $bytes = file_get_contents($pngPath);
                @unlink($pngPath);
                if (false === $bytes || '' === $bytes) {
                    continue;
                }

                $dataUri = $this->encodeAsCompactImageDataUri($bytes, 'image/png');
                if (null !== $dataUri) {
                    $images[] = ['page' => $page, 'data_uri' => $dataUri];
                }
            }
        } finally {
            $this->removeDir($renderDir);
        }

        return $images;
    }

    /**
     * Groups 1-indexed text pages into contiguous chunks bounded by $maxChars while never splitting
     * a page tag mid-header (oversized single pages are sliced cleanly with the same page tag).
     *
     * @param array<int, string> $textPages
     *
     * @return list<array{start_page: int, end_page: int, pages: list<int>, text: string}>
     */
    public static function chunkTextPages(array $textPages, int $maxChars): array
    {
        if ([] === $textPages) {
            return [];
        }

        ksort($textPages);
        $maxChars = max(1000, $maxChars);
        $chunks = [];
        $currentParts = [];
        $currentPages = [];
        $currentLen = 0;

        foreach ($textPages as $page => $rawText) {
            $pageText = trim($rawText);
            if ('' === $pageText) {
                continue;
            }

            $header = sprintf("--- [Page %d] ---\n", $page);
            $maxBodyLen = max(500, $maxChars - mb_strlen($header));

            // Slice an exceptionally dense single page (e.g. huge .txt/.py file) into bounded pieces.
            $slices = [];
            $offset = 0;
            $totalLen = mb_strlen($pageText);
            while ($offset < $totalLen) {
                $slices[] = mb_substr($pageText, $offset, $maxBodyLen);
                $offset += $maxBodyLen;
            }

            foreach ($slices as $sliceIndex => $slice) {
                $segment = (0 === $sliceIndex ? $header : sprintf("--- [Page %d (cont.)] ---\n", $page)) . $slice;
                $segmentLen = mb_strlen($segment);

                if ([] !== $currentParts && ($currentLen + $segmentLen + 2) > $maxChars) {
                    $chunks[] = [
                        'start_page' => $currentPages[0],
                        'end_page' => $currentPages[count($currentPages) - 1],
                        'pages' => array_values(array_unique($currentPages)),
                        'text' => implode("\n\n", $currentParts),
                    ];
                    $currentParts = [];
                    $currentPages = [];
                    $currentLen = 0;
                }

                $currentParts[] = $segment;
                $currentPages[] = $page;
                $currentLen += $segmentLen + 2;
            }
        }

        if ([] !== $currentParts) {
            $chunks[] = [
                'start_page' => $currentPages[0],
                'end_page' => $currentPages[count($currentPages) - 1],
                'pages' => array_values(array_unique($currentPages)),
                'text' => implode("\n\n", $currentParts),
            ];
        }

        return $chunks;
    }

    /**
     * When a document has more visual/scanned pages than $maxPages (> 0), selects pages evenly
     * across the entire document (always covering the beginning, middle, and end).
     *
     * @param list<int> $pageNumbers
     *
     * @return list<int>
     */
    public static function selectPagesEvenly(array $pageNumbers, int $maxPages): array
    {
        $unique = array_values(array_unique($pageNumbers));
        sort($unique);
        $count = count($unique);
        if ($maxPages <= 0 || $count <= $maxPages) {
            return $unique;
        }
        if (1 === $maxPages) {
            return [$unique[0]];
        }

        $selected = [];
        for ($i = 0; $i < $maxPages; $i++) {
            $index = (int) round($i * ($count - 1) / ($maxPages - 1));
            $selected[] = $unique[$index];
        }

        return array_values(array_unique($selected));
    }

    private function extractOfficeDocument(Document $document, string $fileName): ExtractedDocument
    {
        if (Document::PREVIEW_PENDING === $document->getPreviewStatus()) {
            return ExtractedDocument::waitingForPreview();
        }
        if (Document::PREVIEW_FAILED === $document->getPreviewStatus()) {
            return ExtractedDocument::skipped('preview_failed');
        }
        if (Document::PREVIEW_READY !== $document->getPreviewStatus() || !$this->previewStore->exists($fileName)) {
            return ExtractedDocument::waitingForPreview();
        }

        $opened = $this->previewStore->open($fileName);
        if (null === $opened) {
            return ExtractedDocument::skipped('preview_missing');
        }

        $stream = $opened['stream'];
        if ($opened['size'] > self::MAX_SOURCE_BYTES) {
            fclose($stream);

            return ExtractedDocument::skipped('too_large');
        }

        return $this->extractPdfFromStream($stream, 'office_pdf');
    }

    private function extractPdfFromStorage(FilesystemOperator $storage, string $fileName): ExtractedDocument
    {
        try {
            $size = $storage->fileSize($fileName);
            if ($size > self::MAX_SOURCE_BYTES) {
                return ExtractedDocument::skipped('too_large');
            }
            $stream = $storage->readStream($fileName);
        } catch (FilesystemException) {
            return ExtractedDocument::skipped('file_unreadable');
        }

        return $this->extractPdfFromStream($stream, 'pdf');
    }

    /**
     * @param resource $stream
     */
    private function extractPdfFromStream($stream, string $sourceKind): ExtractedDocument
    {
        $tmpDir = $this->createTempDir('oer_pdf_');
        $pdfPath = $tmpDir . '/source.pdf';

        $written = false;
        try {
            $target = fopen($pdfPath, 'wb');
            if (false === $target) {
                throw new \RuntimeException('Failed to open temp PDF file for writing.');
            }
            try {
                stream_copy_to_stream($stream, $target);
            } finally {
                fclose($target);
                if (is_resource($stream)) {
                    fclose($stream);
                }
            }
            $written = true;

            $pageCount = $this->detectPdfPageCount($pdfPath);
            $rawText = $this->runPdftotext($pdfPath);
            $splitPages = explode("\f", $rawText);

            // pdftotext always appends a trailing form-feed after the final page.
            if ('' === trim($splitPages[count($splitPages) - 1])) {
                array_pop($splitPages);
            }

            if (null === $pageCount || $pageCount < count($splitPages)) {
                $pageCount = max(1, count($splitPages));
            }

            $textPages = [];
            $visualPages = [];
            for ($page = 1; $page <= $pageCount; $page++) {
                $pageText = $this->normalizeText($splitPages[$page - 1] ?? '');
                $nonWhitespaceLen = mb_strlen(preg_replace('/\s+/u', '', $pageText) ?? '');
                if ($nonWhitespaceLen >= self::MIN_PAGE_TEXT_CHARS) {
                    $textPages[$page] = $pageText;
                } else {
                    $visualPages[] = $page;
                }
            }

            return new ExtractedDocument(
                sourceKind: $sourceKind,
                pageCount: $pageCount,
                textPages: $textPages,
                visualPageNumbers: $visualPages,
                tempPdfPath: $pdfPath,
                tempDir: $tmpDir,
            );
        } catch (\Throwable $e) {
            if (!$written && is_resource($stream)) {
                fclose($stream);
            }
            $this->removeDir($tmpDir);

            throw $e;
        }
    }

    private function extractImage(string $fileName): ExtractedDocument
    {
        try {
            $size = $this->documentStorage->fileSize($fileName);
            if ($size > self::MAX_SOURCE_BYTES) {
                return ExtractedDocument::skipped('too_large');
            }
            $bytes = $this->documentStorage->read($fileName);
        } catch (FilesystemException) {
            return ExtractedDocument::skipped('file_unreadable');
        }

        $mime = PreviewableFile::contentTypeFor($fileName) ?? 'image/jpeg';
        $dataUri = $this->encodeAsCompactImageDataUri($bytes, $mime);
        if (null === $dataUri) {
            return ExtractedDocument::skipped('image_unreadable');
        }

        return new ExtractedDocument(
            sourceKind: 'image',
            pageCount: 1,
            directImages: [['page' => 1, 'data_uri' => $dataUri]],
        );
    }

    private function extractTextFile(string $fileName): ExtractedDocument
    {
        try {
            $size = $this->documentStorage->fileSize($fileName);
            if ($size > self::MAX_TEXT_BYTES) {
                return ExtractedDocument::skipped('too_large');
            }
            $raw = $this->documentStorage->read($fileName);
        } catch (FilesystemException) {
            return ExtractedDocument::skipped('file_unreadable');
        }

        $text = $this->normalizeText($raw);
        if ('' === trim($text)) {
            return ExtractedDocument::skipped('empty_file');
        }

        return new ExtractedDocument(
            sourceKind: 'text',
            pageCount: 1,
            textPages: [1 => $text],
        );
    }

    private function detectPdfPageCount(string $pdfPath): ?int
    {
        $process = new Process(['pdfinfo', $pdfPath]);
        $process->setTimeout(self::PDFINFO_TIMEOUT_SECONDS);

        try {
            $process->run();
            if (!$process->isSuccessful()) {
                return null;
            }
            if (1 === preg_match('/^Pages:\s*(\d+)/m', $process->getOutput(), $matches)) {
                return max(1, (int) $matches[1]);
            }
        } catch (\Throwable) {
            return null;
        }

        return null;
    }

    private function runPdftotext(string $pdfPath): string
    {
        $process = new Process(['pdftotext', '-layout', '-enc', 'UTF-8', $pdfPath, '-']);
        $process->setTimeout(self::PDFTOTEXT_TIMEOUT_SECONDS);
        $this->runPopplerProcess($process, 'pdftotext');

        return $process->getOutput();
    }

    private function runPopplerProcess(Process $process, string $binary): void
    {
        try {
            $process->mustRun();
        } catch (ProcessFailedException $e) {
            $err = trim($process->getErrorOutput());
            if (str_contains(strtolower($err), 'not found') || 127 === $process->getExitCode()) {
                throw new KennyRequestException(
                    sprintf('poppler-utils (%s) is not installed in the backend/worker container.', $binary),
                    null,
                    false,
                    $e,
                );
            }
            throw new KennyRequestException(
                sprintf('%s failed while reading PDF: %s', $binary, mb_substr($err ?: $e->getMessage(), 0, 240)),
                null,
                false,
                $e,
            );
        } catch (ProcessRuntimeException $e) {
            throw new KennyRequestException(
                sprintf('%s failed or timed out: %s', $binary, mb_substr($e->getMessage(), 0, 240)),
                null,
                false,
                $e,
            );
        }
    }

    /**
     * Downscales and re-encodes an image to JPEG (when GD can decode it) to keep VLM request
     * payloads fast and within token limits.
     */
    private function encodeAsCompactImageDataUri(string $bytes, string $fallbackMime): ?string
    {
        if ('' === $bytes) {
            return null;
        }

        if (function_exists('imagecreatefromstring')) {
            $image = @imagecreatefromstring($bytes);
            if (false !== $image) {
                try {
                    $width = imagesx($image);
                    $height = imagesy($image);
                    $target = $image;

                    if ($width > self::MAX_IMAGE_DIMENSION || $height > self::MAX_IMAGE_DIMENSION) {
                        $scale = self::MAX_IMAGE_DIMENSION / max($width, $height);
                        $newW = max(1, (int) round($width * $scale));
                        $newH = max(1, (int) round($height * $scale));
                        $resized = imagecreatetruecolor($newW, $newH);
                        if (false !== $resized) {
                            $white = imagecolorallocate($resized, 255, 255, 255);
                            if (false !== $white) {
                                imagefilledrectangle($resized, 0, 0, $newW, $newH, $white);
                            }
                            imagecopyresampled($resized, $image, 0, 0, 0, 0, $newW, $newH, $width, $height);
                            $target = $resized;
                        }
                    }

                    ob_start();
                    $ok = imagejpeg($target, null, 82);
                    $encoded = ob_get_clean();
                    if ($target !== $image) {
                        imagedestroy($target);
                    }
                    if ($ok && is_string($encoded) && '' !== $encoded) {
                        return 'data:image/jpeg;base64,' . base64_encode($encoded);
                    }
                } finally {
                    imagedestroy($image);
                }
            }
        }

        return sprintf('data:%s;base64,%s', $fallbackMime, base64_encode($bytes));
    }

    private function normalizeText(string $text): string
    {
        if ('' === $text) {
            return '';
        }

        if (!mb_check_encoding($text, 'UTF-8')) {
            $converted = @iconv('ISO-8859-1', 'UTF-8//IGNORE', $text);
            if (is_string($converted)) {
                $text = $converted;
            }
        }

        // Strip control chars except newline and tab.
        $text = preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/u', '', $text) ?? $text;
        $text = preg_replace("/\r\n?/", "\n", $text) ?? $text;
        $text = preg_replace("/\n{4,}/", "\n\n\n", $text) ?? $text;

        return trim($text);
    }

    private function createTempDir(string $prefix): string
    {
        $dir = sys_get_temp_dir() . '/' . $prefix . bin2hex(random_bytes(8));
        if (!@mkdir($dir, 0700, true) && !is_dir($dir)) {
            throw new \RuntimeException('Failed to create temporary directory for document extraction.');
        }

        return $dir;
    }

    private function removeDir(string $dir): void
    {
        if (!is_dir($dir)) {
            return;
        }
        $entries = @scandir($dir);
        if (is_array($entries)) {
            foreach ($entries as $entry) {
                if ('.' === $entry || '..' === $entry) {
                    continue;
                }
                @unlink($dir . '/' . $entry);
            }
        }
        @rmdir($dir);
    }
}
