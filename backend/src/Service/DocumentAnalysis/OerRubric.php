<?php

namespace App\Service\DocumentAnalysis;

/**
 * Loaded, validated version of `backend/resources/oer/rubric.json`.
 */
final readonly class OerRubric
{
    /**
     * @param list<array{id: string, title: string, description: string}> $allowedExceptions
     * @param array<string, OerRubricRule>                                $rulesById
     */
    public function __construct(
        public string $version,
        public string $academicYear,
        public string $effectiveFrom,
        public string $description,
        public array $allowedExceptions,
        public array $rulesById,
    ) {
    }

    public function getRule(string $ruleId): ?OerRubricRule
    {
        return $this->rulesById[$ruleId] ?? null;
    }

    /**
     * The rule a model meant: ignores case and the brackets the prompt puts around an id, and
     * accepts a shortened id ("OER-98") as long as only one rule starts with it.
     */
    public function resolveRule(string $ruleId): ?OerRubricRule
    {
        $wanted = strtoupper(trim($ruleId, " \t\n\r[]`\"'"));
        if ('' === $wanted) {
            return null;
        }

        $startingWith = [];
        foreach ($this->rulesById as $id => $rule) {
            $candidate = strtoupper($id);
            if ($candidate === $wanted) {
                return $rule;
            }
            if (str_starts_with($candidate, $wanted . '-')) {
                $startingWith[] = $rule;
            }
        }

        return 1 === count($startingWith) ? $startingWith[0] : null;
    }

    /**
     * @return list<OerRubricRule>
     */
    public function getRules(): array
    {
        return array_values($this->rulesById);
    }

    /**
     * Renders both the allowed exceptions and the forbidden rules into a compact, deterministic
     * prompt block for Kenny so every finding references a real `rule_id` and exact OER source.
     */
    public function formatForPrompt(): string
    {
        $lines = [
            sprintf('Policy rubric version: %s (%s)', $this->version, $this->academicYear),
            '',
            '=== EXPLICITLY ALLOWED ON BURGIECLAN (DO NOT FLAG THESE) ===',
        ];

        foreach ($this->allowedExceptions as $allowed) {
            $lines[] = sprintf('- [%s] %s: %s', $allowed['id'], $allowed['title'], $allowed['description']);
        }

        $lines[] = '';
        $lines[] = '=== FORBIDDEN / FLAGGABLE RULES (CITE EXACT rule_id ONLY) ===';

        foreach ($this->rulesById as $rule) {
            $lines[] = sprintf(
                '- [%s] (%s, default severity: %s) %s — Source: %s',
                $rule->id,
                $rule->category,
                $rule->defaultSeverity->value,
                $rule->title,
                $rule->source,
            );
            $lines[] = '  Forbidden: ' . $rule->whatIsForbidden;
            if ([] !== $rule->signals) {
                $lines[] = '  Signals: ' . implode('; ', $rule->signals);
            }
            $lines[] = '  Allowed distinction: ' . $rule->whatIsAllowed;
        }

        return implode("\n", $lines);
    }
}
