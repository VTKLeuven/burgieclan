<?php

namespace App\Service\Analytics;

use Symfony\Component\DependencyInjection\Attribute\Autowire;
use Symfony\Component\HttpFoundation\Request;

/**
 * Verifies HMAC-SHA256 signatures on usage sync requests pushed from the legacy
 * Seafile backup VM (`burgieclan-backup.vtk.be`).
 *
 * Uses the same signing scheme as CollabRequestSignature: the sender signs
 * "METHOD\nPATH\nTIMESTAMP\nBODY" with HMAC-SHA256 and LEGACY_BACKUP_SYNC_SECRET.
 * The timestamp prevents replays outside MAX_SKEW seconds, and an empty or short
 * secret disables the endpoint outright.
 */
class LegacyBackupSyncSignature
{
    public const HEADER_SIGNATURE = 'X-Legacy-Sync-Signature';
    public const HEADER_TIMESTAMP = 'X-Legacy-Sync-Timestamp';

    /** How far the backup VM's clock may drift from ours, in seconds. */
    public const MAX_SKEW = 300;

    public function __construct(
        #[Autowire(env: 'LEGACY_BACKUP_SYNC_SECRET')]
        private readonly string $secret,
    ) {}

    public function isConfigured(): bool
    {
        return strlen($this->secret) >= 32;
    }

    public function sign(string $method, string $path, int $timestamp, string $body): string
    {
        return 'sha256=' . hash_hmac(
            'sha256',
            strtoupper($method) . "\n" . $path . "\n" . $timestamp . "\n" . $body,
            $this->secret
        );
    }

    public function isValid(Request $request, ?int $now = null): bool
    {
        if (!$this->isConfigured()) {
            return false;
        }

        $signature = $request->headers->get(self::HEADER_SIGNATURE);
        $timestamp = $request->headers->get(self::HEADER_TIMESTAMP);

        if (null === $signature || null === $timestamp || 1 !== preg_match('/^\d{1,12}$/', $timestamp)) {
            return false;
        }

        if (abs(($now ?? time()) - (int) $timestamp) > self::MAX_SKEW) {
            return false;
        }

        $expected = $this->sign(
            $request->getMethod(),
            $request->getPathInfo(),
            (int) $timestamp,
            $request->getContent()
        );

        return hash_equals($expected, $signature);
    }
}
