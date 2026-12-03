<?php

namespace App\Constants;

/**
 * Why someone flagged a document as outdated (DocumentOutdatedFlag). The site translates these;
 * a note in the person's own words can come with any of them.
 */
enum OutdatedReason: string
{
    case PROFESSOR = 'professor';
    case MATERIAL = 'material';
    case CONTENT = 'content';
    case OTHER = 'other';

    public function label(): string
    {
        return match ($this) {
            self::PROFESSOR => 'Other professor now',
            self::MATERIAL => 'Material is outdated',
            self::CONTENT => 'Course content changed',
            self::OTHER => 'Other',
        };
    }
}
