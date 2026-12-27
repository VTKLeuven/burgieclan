<?php

namespace App\Service\DocumentAnalysis;

use App\Constants\DocumentOerRiskLevel;
use Symfony\Component\DependencyInjection\Attribute\Autowire;

/**
 * Loads and caches the versioned OER & Onderwijs moderation rubric from `resources/oer/rubric.json`.
 */
class OerRubricLoader
{
    private ?OerRubric $cached = null;

    public function __construct(
        #[Autowire('%kernel.project_dir%/resources/oer/rubric.json')]
        private readonly string $rubricPath,
    ) {
    }

    public function load(): OerRubric
    {
        if (null !== $this->cached) {
            return $this->cached;
        }

        if (!is_file($this->rubricPath)) {
            throw new \RuntimeException(sprintf('OER rubric file not found at "%s".', $this->rubricPath));
        }

        $raw = file_get_contents($this->rubricPath);
        if (false === $raw) {
            throw new \RuntimeException(sprintf('Could not read OER rubric file at "%s".', $this->rubricPath));
        }

        $data = json_decode($raw, true);
        if (!is_array($data)) {
            throw new \RuntimeException(sprintf('OER rubric at "%s" is not valid JSON.', $this->rubricPath));
        }

        $version = trim((string) ($data['version'] ?? ''));
        $academicYear = trim((string) ($data['academic_year'] ?? ''));
        $effectiveFrom = trim((string) ($data['effective_from'] ?? ''));
        $description = trim((string) ($data['description'] ?? ''));
        if ('' === $version) {
            throw new \RuntimeException('OER rubric must define a non-empty "version".');
        }

        $allowedExceptions = [];
        foreach ((array) ($data['allowed_exceptions'] ?? []) as $item) {
            if (!is_array($item)) {
                continue;
            }
            $id = trim((string) ($item['id'] ?? ''));
            $title = trim((string) ($item['title'] ?? ''));
            $desc = trim((string) ($item['description'] ?? ''));
            if ('' !== $id && '' !== $title && '' !== $desc) {
                $allowedExceptions[] = ['id' => $id, 'title' => $title, 'description' => $desc];
            }
        }

        $rulesById = [];
        foreach ((array) ($data['rules'] ?? []) as $item) {
            if (!is_array($item)) {
                continue;
            }
            $id = trim((string) ($item['id'] ?? ''));
            if ('' === $id) {
                continue;
            }
            $signals = array_values(
                array_filter(
                    array_map(
                        static fn(mixed $s): string => is_string($s) ? trim($s) : '',
                        (array) ($item['signals'] ?? [])
                    ),
                    static fn(string $s): bool => '' !== $s
                )
            );
            $sourceUrl = isset($item['source_url']) && is_string($item['source_url']) && '' !== trim($item['source_url'])
                ? trim($item['source_url'])
                : null;

            $rulesById[$id] = new OerRubricRule(
                id: $id,
                title: trim((string) ($item['title'] ?? $id)),
                category: trim((string) ($item['category'] ?? 'policy')),
                source: trim((string) ($item['source'] ?? 'KU Leuven OER')),
                sourceUrl: $sourceUrl,
                defaultSeverity: DocumentOerRiskLevel::fromStringOrDefault(
                    isset($item['default_severity']) ? (string) $item['default_severity'] : null,
                    DocumentOerRiskLevel::MEDIUM,
                ),
                whatIsForbidden: trim((string) ($item['what_is_forbidden'] ?? '')),
                signals: $signals,
                whatIsAllowed: trim((string) ($item['what_is_allowed'] ?? '')),
            );
        }

        if ([] === $rulesById) {
            throw new \RuntimeException('OER rubric must contain at least one rule.');
        }

        $this->cached = new OerRubric(
            version: $version,
            academicYear: $academicYear,
            effectiveFrom: $effectiveFrom,
            description: $description,
            allowedExceptions: $allowedExceptions,
            rulesById: $rulesById,
        );

        return $this->cached;
    }
}
