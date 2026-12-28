<?php

namespace App\Service\Exam;

use RuntimeException;

/**
 * Remembered questions that cannot be added. `reason` is for the code that asked: "locked" will
 * not change by asking again, "unavailable" may.
 */
final class ExamRecallRefused extends RuntimeException
{
    private function __construct(public readonly string $reason, public readonly int $status, string $message)
    {
        parent::__construct($message);
    }

    public static function locked(): self
    {
        return new self('locked', 409, 'This reconstruction is locked.');
    }

    public static function unavailable(string $message): self
    {
        return new self('unavailable', 503, $message);
    }
}
