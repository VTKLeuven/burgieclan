<?php

namespace App\Tests\Api;

use App\Factory\UserFactory;
use App\Repository\LegacyBackupVisitRepository;
use App\Service\Analytics\LegacyBackupSyncSignature;
use Symfony\Bundle\FrameworkBundle\Test\WebTestCase;
use Zenstruck\Foundry\Test\Factories;
use Zenstruck\Foundry\Test\ResetDatabase;

class LegacyBackupSyncControllerTest extends WebTestCase
{
    use Factories;
    use ResetDatabase;

    private const TEST_SECRET = 'legacy-backup-sync-test-secret-0123456789abcdef';

    protected function tearDown(): void
    {
        unset($_ENV['LEGACY_BACKUP_SYNC_SECRET'], $_SERVER['LEGACY_BACKUP_SYNC_SECRET']);
        parent::tearDown();
    }

    public function testReturns503WhenSecretIsNotConfigured(): void
    {
        $_ENV['LEGACY_BACKUP_SYNC_SECRET'] = '';
        $_SERVER['LEGACY_BACKUP_SYNC_SECRET'] = '';

        $client = static::createClient();
        $client->request(
            'POST',
            '/api/analytics/legacy-backup-sync',
            [],
            [],
            [
            'CONTENT_TYPE' => 'application/json',
            ],
            '{"visitors":[]}'
        );

        self::assertResponseStatusCodeSame(503);
    }

    public function testRejectsMissingOrInvalidSignature(): void
    {
        $_ENV['LEGACY_BACKUP_SYNC_SECRET'] = self::TEST_SECRET;
        $_SERVER['LEGACY_BACKUP_SYNC_SECRET'] = self::TEST_SECRET;

        $client = static::createClient();
        $client->request(
            'POST',
            '/api/analytics/legacy-backup-sync',
            [],
            [],
            [
            'CONTENT_TYPE' => 'application/json',
            'HTTP_X_LEGACY_SYNC_TIMESTAMP' => (string) time(),
            'HTTP_X_LEGACY_SYNC_SIGNATURE' => 'sha256=deadbeef',
            ],
            '{"visitors":[]}'
        );

        self::assertResponseStatusCodeSame(401);
    }

    public function testUpsertsVisitorsAndLinksMatchingUsers(): void
    {
        $_ENV['LEGACY_BACKUP_SYNC_SECRET'] = self::TEST_SECRET;
        $_SERVER['LEGACY_BACKUP_SYNC_SECRET'] = self::TEST_SECRET;

        $client = static::createClient();

        $emailUser = UserFactory::createOne(
            [
            'email' => 'alice.master@student.kuleuven.be',
            'username' => 'r0812345',
            ]
        );
        $rnumUser = UserFactory::createOne(
            [
            'email' => 'bob.bachelor@student.kuleuven.be',
            'username' => 'r0998765',
            ]
        );

        $signer = new LegacyBackupSyncSignature(self::TEST_SECRET);

        $body1 = (string) json_encode(
            [
            'visitors' => [
                [
                    'identifier' => 'Alice.Master@student.kuleuven.be',
                    'first_seen_at' => '2026-11-01T10:00:00+00:00',
                    'last_seen_at' => '2026-12-01T12:00:00+00:00',
                    'login_count' => 4,
                ],
                [
                    'identifier' => 'r0998765@kuleuven.be',
                    'last_seen_at' => '2026-12-02T09:00:00+00:00',
                ],
                [
                    'identifier' => 'r0711111@student.kuleuven.be',
                    'last_seen_at' => '2026-12-03T15:00:00+00:00',
                    'login_count' => 3,
                ],
                [
                    'identifier' => '',
                    'last_seen_at' => '2026-12-03T15:00:00+00:00',
                ],
            ],
            ]
        );

        $ts = time();
        $client->request(
            'POST',
            '/api/analytics/legacy-backup-sync',
            [],
            [],
            [
            'CONTENT_TYPE' => 'application/json',
            'HTTP_X_LEGACY_SYNC_TIMESTAMP' => (string) $ts,
            'HTTP_X_LEGACY_SYNC_SIGNATURE' => $signer->sign('POST', '/api/analytics/legacy-backup-sync', $ts, $body1),
            ],
            $body1
        );

        self::assertResponseIsSuccessful();
        $data = json_decode((string) $client->getResponse()->getContent(), true);
        self::assertSame(3, $data['upserted']);
        self::assertSame(2, $data['linked']);
        self::assertSame(1, $data['skipped']);

        // Second push with a newer timestamp for bob (without login_count) should bump loginCount to 2.
        $body2 = (string) json_encode(
            [
            'visitors' => [
                [
                    'identifier' => 'r0998765@kuleuven.be',
                    'last_seen_at' => '2026-12-04T08:00:00+00:00',
                ],
            ],
            ]
        );
        $client->request(
            'POST',
            '/api/analytics/legacy-backup-sync',
            [],
            [],
            [
            'CONTENT_TYPE' => 'application/json',
            'HTTP_X_LEGACY_SYNC_TIMESTAMP' => (string) $ts,
            'HTTP_X_LEGACY_SYNC_SIGNATURE' => $signer->sign('POST', '/api/analytics/legacy-backup-sync', $ts, $body2),
            ],
            $body2
        );
        self::assertResponseIsSuccessful();

        /** @var LegacyBackupVisitRepository $repo */
        $repo = self::getContainer()->get(LegacyBackupVisitRepository::class);

        $aliceVisit = $repo->findOneBy(['identifier' => 'alice.master@student.kuleuven.be']);
        self::assertNotNull($aliceVisit);
        self::assertSame($emailUser->getId(), $aliceVisit->getUser()?->getId());
        self::assertSame(4, $aliceVisit->getLoginCount());

        $bobVisit = $repo->findOneBy(['identifier' => 'r0998765@kuleuven.be']);
        self::assertNotNull($bobVisit);
        self::assertSame($rnumUser->getId(), $bobVisit->getUser()?->getId());
        self::assertSame(2, $bobVisit->getLoginCount());

        $unmatchedVisit = $repo->findOneBy(['identifier' => 'r0711111@student.kuleuven.be']);
        self::assertNotNull($unmatchedVisit);
        self::assertNull($unmatchedVisit->getUser());
        self::assertSame(3, $unmatchedVisit->getLoginCount());
    }
}
