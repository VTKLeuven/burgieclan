<?php

namespace App\Constants;

/**
 * Lifecycle state of a Kenny OER/copyright compliance analysis for a Document.
 *
 * Strictly advisory: a FLAGGED or ERROR status warns Onderwijs moderators in EasyAdmin
 * and never deletes a document or blocks manual approval.
 */
enum DocumentOerStatus: string
{
    case PENDING = 'pending';
    case CLEAN = 'clean';
    case FLAGGED = 'flagged';
    case ERROR = 'error';
    case SKIPPED = 'skipped';

    public function label(): string
    {
        return match ($this) {
            self::PENDING => 'Pending',
            self::CLEAN => 'Clean',
            self::FLAGGED => 'Flagged',
            self::ERROR => 'Error',
            self::SKIPPED => 'Skipped',
        };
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
