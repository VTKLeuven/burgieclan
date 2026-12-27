<?php

namespace App\Service\DocumentAnalysis;

use App\Constants\DocumentOerRiskLevel;

/**
 * One rule in the versioned OER / copyright / Onderwijs moderation rubric.
 */
final readonly class OerRubricRule
{
    /**
     * @param list<string> $signals
     */
    public function __construct(
        public string $id,
        public string $title,
        public string $category,
        public string $source,
        public ?string $sourceUrl,
        public DocumentOerRiskLevel $defaultSeverity,
        public string $whatIsForbidden,
        public array $signals,
        public string $whatIsAllowed,
    ) {
    }
}
