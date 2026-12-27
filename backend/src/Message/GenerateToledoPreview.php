<?php

namespace App\Message;

/**
 * Make the PDF copy of an office file on the Toledo tab, so moderators can look at it on the review
 * page (App\MessageHandler\GenerateToledoPreviewHandler). An item never gets another file.
 */
final class GenerateToledoPreview
{
    public function __construct(
        public readonly int $itemId,
    ) {}
}
