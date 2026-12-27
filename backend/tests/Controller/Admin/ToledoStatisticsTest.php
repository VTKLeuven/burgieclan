<?php

namespace App\Tests\Controller\Admin;

use App\Entity\Course;
use App\Entity\ToledoItem;
use App\Entity\ToledoUsage;
use App\Entity\User;
use App\Factory\CourseFactory;
use App\Factory\UserFactory;
use App\Repository\ToledoUsageRepository;
use App\Service\Toledo\ToledoStatistics;
use DateTimeImmutable;
use Doctrine\ORM\EntityManagerInterface;
use PHPUnit\Framework\Attributes\TestWith;
use Symfony\Bundle\FrameworkBundle\Test\WebTestCase;
use Zenstruck\Foundry\Test\Factories;
use Zenstruck\Foundry\Test\ResetDatabase;

/**
 * The statistics of the Toledo tab in the admin.
 */
class ToledoStatisticsTest extends WebTestCase
{
    use Factories;
    use ResetDatabase;

    private function item(ToledoItem $item): ToledoItem
    {
        $entityManager = static::getContainer()->get(EntityManagerInterface::class);
        $entityManager->persist($item);
        $entityManager->flush();

        return $item;
    }

    private function record(ToledoItem $item, string $action, string $at, int $times = 1): void
    {
        $usage = static::getContainer()->get(ToledoUsageRepository::class);
        for ($i = 0; $i < $times; ++$i) {
            $usage->record($item, $action, new DateTimeImmutable($at));
        }
    }

    public function testCountsPerPeriodCourseAndItem(): void
    {
        self::bootKernel();
        /** @var Course $analysis */
        $analysis = CourseFactory::createOne(['code' => 'H01A0B', 'name' => 'Analyse']);
        /** @var Course $physics */
        $physics = CourseFactory::createOne(['code' => 'H01B0B', 'name' => 'Fysica']);
        $slides = $this->item(ToledoItem::file($analysis, 'Slides', 'pdf', 10, 'a'));
        $map = $this->item(ToledoItem::link($analysis, 'Map', 'https://example.com/map'));
        $wrong = $this->item(ToledoItem::file($physics, 'Wrong', 'docx', 10, 'b'));

        $this->record($slides, ToledoUsage::SHARED, '2026-12-10 12:00 UTC');
        $this->record($map, ToledoUsage::SHARED, '2026-12-27 12:00 UTC');
        $this->record($wrong, ToledoUsage::SHARED, '2026-12-27 12:00 UTC');
        $this->record($slides, ToledoUsage::OPENED, '2026-12-20 12:00 UTC', 2);
        // Already the 21st in Brussels.
        $this->record($slides, ToledoUsage::OPENED, '2026-12-20 23:30 UTC', 3);
        $this->record($map, ToledoUsage::OPENED, '2026-12-27 12:00 UTC');
        $this->record($wrong, ToledoUsage::OPENED, '2026-12-27 12:00 UTC');

        $entityManager = static::getContainer()->get(EntityManagerInterface::class);
        $entityManager->remove($wrong);
        $entityManager->flush();

        $statistics = static::getContainer()->get(ToledoStatistics::class);
        $now = new DateTimeImmutable('2026-12-27 18:00 UTC');
        $week = $statistics->collect('7d', $now);

        // The last seven days start on the 21st, and what was deleted still counts.
        self::assertSame(['filesShared' => 1, 'linksShared' => 1, 'filesOpened' => 4, 'linksOpened' => 1], $week['totals']);
        self::assertSame(['files' => 1, 'links' => 1, 'courses' => 1, 'unreviewed' => 2, 'opened' => 2], $week['now']);
        self::assertSame('2026-12-20', $week['openedSince']?->format('Y-m-d'));
        self::assertSame(['Analyse', 'Fysica'], array_column($week['courses'], 'name'));
        self::assertSame([2, 0], array_column($week['courses'], 'items'));
        self::assertSame(
            [['Slides', 3], ['Map', 1]],
            array_map(
                static fn (array $item): array => [$item['title'], $item['opened']],
                $week['items']
            )
        );

        self::assertCount(14, $week['days']);
        self::assertSame('2026-12-27', $week['days'][0]['day']->format('Y-m-d'));
        self::assertSame(3, $week['days'][6]['filesOpened']);
        self::assertSame(2, $week['days'][7]['filesOpened']);

        self::assertSame(2, $statistics->collect('all', $now)['totals']['filesShared']);
        self::assertSame(6, $statistics->collect('all', $now)['totals']['filesOpened']);
        self::assertSame('30d', $statistics->collect('nonsense', $now)['window']['key']);
    }

    public function testAnItemOnAnotherCourseCountsThere(): void
    {
        self::bootKernel();
        $item = $this->item(ToledoItem::file(CourseFactory::createOne(['name' => 'Analyse']), 'Slides', 'pdf', 10, 'a'));
        $this->record($item, ToledoUsage::OPENED, 'now');
        $item->setCourse(CourseFactory::createOne(['name' => 'Fysica']));
        static::getContainer()->get(EntityManagerInterface::class)->flush();

        $courses = static::getContainer()->get(ToledoStatistics::class)->collect('7d')['courses'];

        self::assertSame(['Fysica'], array_column($courses, 'name'));
    }

    public function testShowsThePageToAdmins(): void
    {
        $client = static::createClient();
        $client->loginUser(UserFactory::createOne(['roles' => [User::ROLE_ADMIN]]));

        $client->request('GET', 'https://localhost/admin/toledo-statistics');
        self::assertResponseIsSuccessful();
        self::assertSelectorTextContains('body', 'Nothing was opened yet');

        $item = $this->item(ToledoItem::link(CourseFactory::createOne(), '<b>Map</b>', 'https://example.com/map'));
        $this->record($item, ToledoUsage::OPENED, 'now');
        foreach (['7d', '30d', '90d', 'all'] as $window) {
            $client->request('GET', 'https://localhost/admin/toledo-statistics?window=' . $window);
            self::assertResponseIsSuccessful();
            $html = (string) $client->getResponse()->getContent();
            self::assertStringContainsString('&lt;b&gt;Map&lt;/b&gt;', $html);
            self::assertStringNotContainsString(' style="', strstr($html, 'bc-stats-section') ?: $html);
        }
    }

    #[TestWith([User::ROLE_MODERATOR])]
    #[TestWith([User::ROLE_USER])]
    public function testIsForAdminsOnly(string $role): void
    {
        $client = static::createClient();
        $client->loginUser(UserFactory::createOne(['roles' => [$role]]));

        $client->request('GET', 'https://localhost/admin/toledo-statistics');
        self::assertResponseStatusCodeSame(403);
    }
}
