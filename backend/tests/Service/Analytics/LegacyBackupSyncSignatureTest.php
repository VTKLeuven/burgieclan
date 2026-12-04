<?php

namespace App\Tests\Service\Analytics;

use App\Service\Analytics\LegacyBackupSyncSignature;
use PHPUnit\Framework\TestCase;
use Symfony\Component\HttpFoundation\Request;

class LegacyBackupSyncSignatureTest extends TestCase
{
    private const SECRET = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

    public function testAcceptsValidSignatureWithinSkew(): void
    {
        $signer = new LegacyBackupSyncSignature(self::SECRET);
        $this->assertTrue($signer->isConfigured());

        $now = 1_760_000_000;
        $body = '{"visitors":[]}';
        $sig = $signer->sign('POST', '/api/analytics/legacy-backup-sync', $now - 10, $body);

        $request = Request::create(
            '/api/analytics/legacy-backup-sync',
            'POST',
            [],
            [],
            [],
            [
                'HTTP_X_LEGACY_SYNC_TIMESTAMP' => (string) ($now - 10),
                'HTTP_X_LEGACY_SYNC_SIGNATURE' => $sig,
            ],
            $body
        );

        $this->assertTrue($signer->isValid($request, $now));
    }

    public function testRejectsShortOrEmptySecret(): void
    {
        $signer = new LegacyBackupSyncSignature('too-short');
        $this->assertFalse($signer->isConfigured());

        $now = 1_760_000_000;
        $body = '{}';
        $sig = $signer->sign('POST', '/api/analytics/legacy-backup-sync', $now, $body);
        $request = Request::create(
            '/api/analytics/legacy-backup-sync',
            'POST',
            [],
            [],
            [],
            [
                'HTTP_X_LEGACY_SYNC_TIMESTAMP' => (string) $now,
                'HTTP_X_LEGACY_SYNC_SIGNATURE' => $sig,
            ],
            $body
        );

        $this->assertFalse($signer->isValid($request, $now));
    }

    public function testRejectsTamperedBodyOrExpiredTimestamp(): void
    {
        $signer = new LegacyBackupSyncSignature(self::SECRET);
        $now = 1_760_000_000;
        $body = '{"visitors":[{"identifier":"a@example.com"}]}';

        $sig = $signer->sign('POST', '/api/analytics/legacy-backup-sync', $now, $body);
        $tampered = Request::create(
            '/api/analytics/legacy-backup-sync',
            'POST',
            [],
            [],
            [],
            [
                'HTTP_X_LEGACY_SYNC_TIMESTAMP' => (string) $now,
                'HTTP_X_LEGACY_SYNC_SIGNATURE' => $sig,
            ],
            '{"visitors":[]}'
        );
        $this->assertFalse($signer->isValid($tampered, $now));

        $oldTs = $now - LegacyBackupSyncSignature::MAX_SKEW - 5;
        $expiredSig = $signer->sign('POST', '/api/analytics/legacy-backup-sync', $oldTs, $body);
        $expired = Request::create(
            '/api/analytics/legacy-backup-sync',
            'POST',
            [],
            [],
            [],
            [
                'HTTP_X_LEGACY_SYNC_TIMESTAMP' => (string) $oldTs,
                'HTTP_X_LEGACY_SYNC_SIGNATURE' => $expiredSig,
            ],
            $body
        );
        $this->assertFalse($signer->isValid($expired, $now));
    }
}
