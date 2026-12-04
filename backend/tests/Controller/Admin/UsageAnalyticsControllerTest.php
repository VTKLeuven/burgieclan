<?php

namespace App\Tests\Controller\Admin;

use App\Entity\User;
use App\Entity\UserDocumentView;
use App\Factory\DocumentFactory;
use App\Factory\UserFactory;
use App\OauthProvider\FluxusResourceOwner;
use App\Repository\LegacyBackupVisitRepository;
use App\Repository\LegacySiteClickRepository;
use App\Repository\UserRepository;
use App\Service\Analytics\UsageAnalyticsService;
use DateTimeImmutable;
use Doctrine\ORM\EntityManagerInterface;
use League\OAuth2\Client\Token\AccessToken;
use Symfony\Bundle\FrameworkBundle\Test\WebTestCase;
use Zenstruck\Foundry\Test\Factories;
use Zenstruck\Foundry\Test\ResetDatabase;

class UsageAnalyticsControllerTest extends WebTestCase
{
    use Factories;
    use ResetDatabase;

    public function testRequiresAdminRole(): void
    {
        $client = static::createClient();
        $moderator = UserFactory::createOne(['roles' => [User::ROLE_MODERATOR]]);
        $client->loginUser($moderator);

        $client->request('GET', 'https://localhost/admin/usage-analytics');
        self::assertResponseStatusCodeSame(403);
    }

    public function testFluxusLoginPersistsStudyYearsProgrammesAndLastLogin(): void
    {
        self::bootKernel();

        /** @var UserRepository $userRepository */
        $userRepository = self::getContainer()->get(UserRepository::class);

        $owner = new FluxusResourceOwner(
            [
            'sub' => 'fluxus-sub-42',
            'email' => 'student.master@student.kuleuven.be',
            'name' => 'Master Student',
            'vtk:student_number' => 'r0811111',
            'vtk:study_years' => ['MASTER_2'],
            'vtk:study_programmes' => ['COMPUTER_SCIENCE'],
            ]
        );

        $token = new AccessToken(['access_token' => 'fake-token']);
        $user = $userRepository->createUserFromFluxusUser($owner, $token);

        self::assertSame(['MASTER_2'], $user->getStudyYears());
        self::assertSame(['COMPUTER_SCIENCE'], $user->getStudyProgrammes());
        self::assertNotNull($user->getLastLoginAt());

        // A subsequent login without study claims should preserve previously synced values.
        $minimalOwner = new FluxusResourceOwner(
            [
            'sub' => 'fluxus-sub-42',
            'email' => 'student.master@student.kuleuven.be',
            'name' => 'Master Student',
            ]
        );
        $updated = $userRepository->createUserFromFluxusUser($minimalOwner, $token);
        self::assertSame(['MASTER_2'], $updated->getStudyYears());
        self::assertSame(['COMPUTER_SCIENCE'], $updated->getStudyProgrammes());
    }

    public function testDashboardComputesPlatformAndLegacyBreakdownsAndRendersCleanly(): void
    {
        $client = static::createClient();

        $admin = UserFactory::createOne(
            [
            'roles' => [User::ROLE_ADMIN],
            'username' => 'adminuser',
            ]
        );
        $bachelor = UserFactory::createOne(
            [
            'username' => 'r1012345',
            'email' => 'bachelor1@student.kuleuven.be',
            'studyYears' => ['BACHELOR_1'],
            'studyProgrammes' => ['COMPUTER_SCIENCE'],
            ]
        );
        $masterSidebarAndBackup = UserFactory::createOne(
            [
            'username' => 'r0812345',
            'email' => 'master2@student.kuleuven.be',
            'studyYears' => ['MASTER_2'],
            'studyProgrammes' => ['ELECTRICAL_ENGINEERING'],
            ]
        );
        $masterDirectOnly = UserFactory::createOne(
            [
            'username' => 'r0712345',
            'email' => 'master.direct@student.kuleuven.be',
            'studyYears' => ['MASTER_2'],
            'studyProgrammes' => ['ELECTRICAL_ENGINEERING'],
            ]
        );

        $now = new DateTimeImmutable('2026-12-04 12:00:00+00:00');
        $doc = DocumentFactory::createOne(['creator' => $bachelor]);

        /** @var EntityManagerInterface $em */
        $em = self::getContainer()->get(EntityManagerInterface::class);
        $em->persist(new UserDocumentView($bachelor, $doc, new \DateTime('2026-12-03 10:00:00+00:00')));
        $em->flush();

        /** @var LegacySiteClickRepository $clickRepo */
        $clickRepo = self::getContainer()->get(LegacySiteClickRepository::class);
        $clickRepo->recordClick($masterSidebarAndBackup, new DateTimeImmutable('2026-12-03 14:00:00+00:00'));
        $clickRepo->recordClick($masterSidebarAndBackup, new DateTimeImmutable('2026-12-03 15:00:00+00:00'));

        /** @var LegacyBackupVisitRepository $backupRepo */
        $backupRepo = self::getContainer()->get(LegacyBackupVisitRepository::class);
        $backupRepo->upsertBatch(
            [
                [
                    'identifier' => 'master2@student.kuleuven.be',
                    'firstSeenAt' => new DateTimeImmutable('2026-11-20 10:00:00+00:00'),
                    'lastSeenAt' => new DateTimeImmutable('2026-12-03 16:00:00+00:00'),
                    'loginCount' => 5,
                ],
                [
                    'identifier' => 'master.direct@student.kuleuven.be',
                    'firstSeenAt' => new DateTimeImmutable('2026-11-25 10:00:00+00:00'),
                    'lastSeenAt' => new DateTimeImmutable('2026-12-03 17:00:00+00:00'),
                    'loginCount' => 3,
                ],
                [
                    'identifier' => 'r0799999@student.kuleuven.be',
                    'firstSeenAt' => new DateTimeImmutable('2026-12-01 10:00:00+00:00'),
                    'lastSeenAt' => new DateTimeImmutable('2026-12-03 18:00:00+00:00'),
                    'loginCount' => 7,
                ],
            ],
            $now
        );

        /** @var UsageAnalyticsService $analytics */
        $analytics = self::getContainer()->get(UsageAnalyticsService::class);
        $data = $analytics->getDashboardData('30d', $now);

        self::assertSame(1, $data['legacy']['channels']['both']);
        self::assertSame(1, $data['legacy']['channels']['directKnown']);
        self::assertSame(1, $data['legacy']['channels']['directUnmatched']);
        self::assertSame(2, $data['legacy']['channels']['directTotal']);
        self::assertSame(0, $data['legacy']['channels']['sidebarOnly']);
        self::assertSame(3, $data['legacy']['channels']['totalLegacyReach']);
        self::assertSame(67, $data['legacy']['channels']['directSharePct']);
        self::assertSame(1, $data['platform']['documentViewersInWindow']);
        self::assertCount(12, $data['weeklyTrend']['weeks']);

        $byYear = [];
        foreach ($data['byStudyYear'] as $row) {
            $byYear[$row['key']] = $row;
        }
        self::assertSame(1, $byYear['BACHELOR_1']['newActiveUsers']);
        self::assertSame(0, $byYear['BACHELOR_1']['legacyAnyUsers']);
        self::assertSame(1, $byYear['MASTER_2']['sidebarUsers']);
        self::assertSame(1, $byYear['MASTER_2']['backupDirectUsers']);
        self::assertSame(2, $byYear['MASTER_2']['legacyAnyUsers']);
        self::assertSame(100, $byYear['MASTER_2']['legacySharePct']);

        $byCohort = [];
        foreach ($data['byCohort'] as $row) {
            $byCohort[$row['key']] = $row;
        }
        self::assertSame(2, $byCohort['r07']['backupDirectUsers']);
        self::assertSame(1, $byCohort['r08']['sidebarUsers']);
        self::assertSame(1, $byCohort['r10']['newActiveUsers']);

        // Verify the rendered EasyAdmin page returns 200 across windows.
        $client->loginUser($admin);
        foreach (['7d', '30d', '90d', 'all'] as $window) {
            $client->request('GET', 'https://localhost/admin/usage-analytics?window=' . $window);
            self::assertResponseIsSuccessful();
            $html = (string) $client->getResponse()->getContent();
            self::assertStringContainsString('Usage &amp; Analytics', $html);
            self::assertStringContainsString('Master 2', $html);
            self::assertStringContainsString('r07xxxxx', $html);
            self::assertStringContainsString('Direct (no new account)', $html);
        }
    }
}
