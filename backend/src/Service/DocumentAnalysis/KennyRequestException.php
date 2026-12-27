<?php

namespace App\Service\DocumentAnalysis;

/**
 * Non-retryable Kenny failure (bad API key 401/403, malformed JSON response, or unsupported vision).
 *
 * Recorded directly on DocumentAnalysis as status=error instead of hammering Kenny with retries.
 */
final class KennyRequestException extends \RuntimeException
{
    public function __construct(
        string $message,
        public readonly ?int $statusCode = null,
        public readonly bool $visionUnsupported = false,
        /** The model answered, but not with usable JSON: asking again may well work. */
        public readonly bool $malformedAnswer = false,
        ?\Throwable $previous = null,
    ) {
        parent::__construct($message, 0, $previous);
    }
}
