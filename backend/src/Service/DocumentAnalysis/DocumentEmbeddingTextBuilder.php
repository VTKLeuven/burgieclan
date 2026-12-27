<?php

namespace App\Service\DocumentAnalysis;

use App\Entity\Document;

/**
 * Builds deterministic, high-signal input text for Kenny's `/embeddings` endpoint, combining
 * course metadata, AI description, detected topics, and a representative content excerpt.
 */
final class DocumentEmbeddingTextBuilder
{
    private const MAX_CHARS = 6000;
    private const MAX_EXCERPT_CHARS = 3000;

    /**
     * @param list<string> $topics
     */
    public function build(
        Document $document,
        ?string $description,
        ?string $detectedType,
        array $topics,
        string $representativeExcerpt,
    ): string {
        $course = $document->getCourse();
        $category = $document->getCategory();
        $lines = [
            sprintf('Title: %s', $document->getName()),
            sprintf('Course: %s (%s)', $course->getName(), $course->getCode()),
            sprintf('Category: %s', $category->getNameNl()),
        ];

        if (null !== $document->getYear() && '' !== trim($document->getYear())) {
            $lines[] = sprintf('Academic year: %s', trim($document->getYear()));
        }
        if (null !== $detectedType && '' !== trim($detectedType)) {
            $lines[] = sprintf('Document type: %s', trim($detectedType));
        }
        if (null !== $description && '' !== trim($description)) {
            $lines[] = 'Description: ' . trim($description);
        }
        if ([] !== $topics) {
            $lines[] = 'Topics: ' . implode(', ', $topics);
        }

        $excerpt = trim(preg_replace('/\s+/u', ' ', $representativeExcerpt) ?? '');
        if ('' !== $excerpt) {
            $lines[] = 'Excerpt: ' . mb_substr($excerpt, 0, self::MAX_EXCERPT_CHARS);
        }

        return mb_substr(implode("\n", $lines), 0, self::MAX_CHARS);
    }
}
