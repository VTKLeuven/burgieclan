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
 *    A page that is mostly an image with a little text on it (a scan with a watermark or footer, a
 *    photo with a caption) goes to both, because its text says nothing about the image.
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
    /** Below this much text (without whitespace), a page that is mostly an image is looked at too. */
    public const SPARSE_PAGE_TEXT_CHARS = 300;
    /** The share of the page its images have to cover for that. */
    public const MIN_IMAGE_COVERAGE = 0.4;
    public const MAX_IMAGE_DIMENSION = 1400;
    public const PDF_RENDER_DPI = 140;

    private const PDFINFO_TIMEOUT_SECONDS = 20;
    private const PDFIMAGES_TIMEOUT_SECONDS = 45;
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
                try {
                    $this->runPopplerProcess($process, 'pdftoppm');
                } catch (KennyRequestException) {
                    // One broken page: the others still count, and this one stays "not inspected".
                    continue;
                }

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
            $sparsePages = [];
            for ($page = 1; $page <= $pageCount; $page++) {
                $pageText = $this->normalizeText($splitPages[$page - 1] ?? '');
                $nonWhitespaceLen = mb_strlen(preg_replace('/\s+/u', '', $pageText) ?? '');
                if ($nonWhitespaceLen >= self::MIN_PAGE_TEXT_CHARS) {
                    $textPages[$page] = $pageText;
                    if ($nonWhitespaceLen < self::SPARSE_PAGE_TEXT_CHARS) {
                        $sparsePages[] = $page;
                    }
                } else {
                    $visualPages[] = $page;
                }
            }
            $visualPages = [...$visualPages, ...$this->pagesCoveredByImages($pdfPath, $sparsePages)];
            sort($visualPages);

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

        if (!self::fitsInMemory($bytes)) {
            return ExtractedDocument::skipped('image_too_large');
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

    /**
     * Which of these pages are mostly covered by images. When that cannot be found out, all of
     * them: looking at a page for nothing is cheaper than calling an unseen one clean.
     *
     * @param list<int> $pages
     *
     * @return list<int>
     */
    private function pagesCoveredByImages(string $pdfPath, array $pages): array
    {
        if ([] === $pages) {
            return [];
        }

        $range = ['-f', (string) min($pages), '-l', (string) max($pages)];
        $info = new Process(['pdfinfo', ...$range, $pdfPath]);
        $info->setTimeout(self::PDFINFO_TIMEOUT_SECONDS);
        $list = new Process(['pdfimages', '-list', ...$range, $pdfPath]);
        $list->setTimeout(self::PDFIMAGES_TIMEOUT_SECONDS);
        try {
            $info->mustRun();
            $list->mustRun();
        } catch (ProcessFailedException | ProcessRuntimeException) {
            return $pages;
        }

        // "Page    3 size:  595.28 x 841.89 pts (A4)", at 72 points to the inch.
        $pageAreas = [];
        preg_match_all('/^Page\s+(\d+)\s+size:\s*([\d.]+) x ([\d.]+)/m', $info->getOutput(), $sizes, PREG_SET_ORDER);
        foreach ($sizes as [, $page, $width, $height]) {
            $pageAreas[(int) $page] = ((float) $width / 72) * ((float) $height / 72);
        }

        // page num type width height ... x-ppi y-ppi size ratio. An inline image has fewer columns
        // in between, so the resolution is counted from the end.
        $imageAreas = [];
        foreach (explode("\n", $list->getOutput()) as $line) {
            $columns = preg_split('/\s+/', trim($line)) ?: [];
            if (count($columns) < 9 || !ctype_digit($columns[0]) || in_array($columns[2], ['mask', 'smask'], true)) {
                continue;
            }
            [$xPpi, $yPpi] = array_map('floatval', array_slice($columns, -4, 2));
            if ($xPpi > 0 && $yPpi > 0) {
                $page = (int) $columns[0];
                $imageAreas[$page] = ($imageAreas[$page] ?? 0.0)
                    + ((float) $columns[3] / $xPpi) * ((float) $columns[4] / $yPpi);
            }
        }

        return array_values(
            array_filter(
                $pages,
                static fn(int $page): bool => ($imageAreas[$page] ?? 0.0) >= self::MIN_IMAGE_COVERAGE * ($pageAreas[$page] ?? 0.0)
                    && ($imageAreas[$page] ?? 0.0) > 0.0,
            )
        );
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
                    previous: $e,
                );
            }
            throw new KennyRequestException(
                sprintf('%s failed while reading PDF: %s', $binary, mb_substr($err ?: $e->getMessage(), 0, 240)),
                previous: $e,
            );
        } catch (ProcessRuntimeException $e) {
            throw new KennyRequestException(
                sprintf('%s failed or timed out: %s', $binary, mb_substr($e->getMessage(), 0, 240)),
                previous: $e,
            );
        }
    }

    /**
     * Whether GD can decode this image within PHP's memory limit. Running out of memory cannot be
     * caught: it kills the worker, and Messenger hands it the same photo again an hour later.
     */
    private static function fitsInMemory(string $bytes): bool
    {
        $limit = ini_parse_quantity((string) ini_get('memory_limit'));
        $size = @getimagesizefromstring($bytes);
        if ($limit <= 0 || false === $size) {
            return true;
        }

        // GD keeps 4 bytes a pixel; for anything but JPEG the decoder holds a second copy meanwhile.
        $bytesPerPixel = IMAGETYPE_JPEG === $size[2] ? 5 : 9;
        $needed = $size[0] * $size[1] * $bytesPerPixel + 32 * 1024 * 1024;

        return memory_get_usage(true) + $needed <= $limit;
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
