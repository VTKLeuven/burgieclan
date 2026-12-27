<?php

namespace App\Constants;

/**
 * Human moderator disposition on a Kenny compliance flag.
 */
enum DocumentAnalysisDisposition: string
{
    case DISMISSED = 'dismissed';
    case CONFIRMED = 'confirmed';

    public function label(): string
    {
        return match ($this) {
            self::DISMISSED => 'Flag dismissed (allowed)',
            self::CONFIRMED => 'Flag confirmed (violation)',
        };
    }
}
