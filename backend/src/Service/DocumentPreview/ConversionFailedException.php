<?php

namespace App\Service\DocumentPreview;

use RuntimeException;

/**
 * The converter could not turn a file into a PDF.
 *
 * $permanent says whether trying again could help: a corrupt or password-protected file
 * fails the same way every time, a converter that was restarting or timed out may not.
 */
final class ConversionFailedException extends RuntimeException
{
    public function __construct(string $message, public readonly bool $permanent, ?\Throwable $previous = null)
    {
        parent::__construct($message, 0, $previous);
    }
}
