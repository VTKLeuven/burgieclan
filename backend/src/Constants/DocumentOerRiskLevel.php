<?php

namespace App\Constants;

/**
 * Severity / risk level assigned by Kenny's OER compliance screening.
 */
enum DocumentOerRiskLevel: string
{
    case NONE = 'none';
    case LOW = 'low';
    case MEDIUM = 'medium';
    case HIGH = 'high';

    public function label(): string
    {
        return match ($this) {
            self::NONE => 'None',
            self::LOW => 'Low',
            self::MEDIUM => 'Medium',
            self::HIGH => 'High',
        };
    }

    public function rank(): int
    {
        return match ($this) {
            self::NONE => 0,
            self::LOW => 1,
            self::MEDIUM => 2,
            self::HIGH => 3,
        };
    }

    public static function max(self $a, self $b): self
    {
        return $a->rank() >= $b->rank() ? $a : $b;
    }

    public static function fromStringOrDefault(?string $value, self $default = self::NONE): self
    {
        if (null === $value) {
            return $default;
        }

        return self::tryFrom(strtolower(trim($value))) ?? $default;
    }

    /** @return array<string, string> label => value for EasyAdmin ChoiceFilter */
    public static function choices(): array
    {
        $choices = [];
        foreach (self::cases() as $case) {
            $choices[$case->label()] = $case->value;
        }

        return $choices;
    }
}
