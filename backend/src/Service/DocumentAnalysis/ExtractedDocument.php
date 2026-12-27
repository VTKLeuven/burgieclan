<?php

namespace App\Service\DocumentAnalysis;

/**
 * Extracted representation of a document ready for Kenny analysis.
 *
 * Holds either:
 *  - skipReason (unsupported file type, too large, missing file, preview failed)
 *  - waitingForPreview = true (office document whose Gotenberg PDF conversion is still pending)
 *  - textPages (1-indexed page => UTF-8 text) and/or visualPageNumbers (PDF pages to render)
 *    and/or directImages (uploaded image files already normalized as data URIs).
 *
 * Always call cleanup() in a finally block so temporary PDFs/directories are removed.
 */
final class ExtractedDocument
{
    /**
     * @param array<int, string>                                   $textPages         1-indexed page => text
     * @param list<int>                                            $visualPageNumbers 1-indexed PDF pages needing VLM
     * @param list<array{page: int, data_uri: string}>             $directImages      pre-rendered images (e.g. photo uploads)
     */
    public function __construct(
        public readonly string $sourceKind,
        public readonly ?string $skipReason = null,
        public readonly bool $waitingForPreview = false,
        public readonly ?int $pageCount = null,
        public readonly array $textPages = [],
        public readonly array $visualPageNumbers = [],
        public readonly array $directImages = [],
        public readonly ?string $tempPdfPath = null,
        private readonly ?string $tempDir = null,
    ) {
    }

    public static function skipped(string $reason): self
    {
        return new self(sourceKind: 'skipped', skipReason: $reason);
    }

    public static function waitingForPreview(): self
    {
        return new self(sourceKind: 'office', waitingForPreview: true);
    }

    public function cleanup(): void
    {
        if (null === $this->tempDir || !is_dir($this->tempDir)) {
            return;
        }

        $entries = @scandir($this->tempDir);
        if (is_array($entries)) {
            foreach ($entries as $entry) {
                if ('.' === $entry || '..' === $entry) {
                    continue;
                }
                @unlink($this->tempDir . '/' . $entry);
            }
        }
        @rmdir($this->tempDir);
    }
}
