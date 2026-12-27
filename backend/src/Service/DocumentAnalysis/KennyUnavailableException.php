<?php

namespace App\Service\DocumentAnalysis;

/**
 * Transient Kenny failure (offline, restarting, model swapping, timeout, 429, or 5xx).
 *
 * Throwing this from ScreenDocumentForOerHandler lets Symfony Messenger retry with backoff.
 */
final class KennyUnavailableException extends \RuntimeException
{
}
