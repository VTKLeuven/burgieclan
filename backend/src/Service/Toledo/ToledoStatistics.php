<?php

namespace App\Service\Toledo;

use App\Entity\ToledoUsage;
use App\Service\Analytics\UsageAnalyticsService;
use App\Service\StudyPlanner\LeuvenTime;
use DateTimeImmutable;
use DateTimeZone;
use Doctrine\DBAL\Connection;
use Doctrine\DBAL\Types\Types;

/**
 * What students share and open on the Toledo tab, from the daily counts in ToledoUsage. There is no
 * number of students in it, since the counts do not say who.
 */
class ToledoStatistics
{
    /** How many days the table per day goes back: longer than an outage should last. */
    private const TREND_DAYS = 14;

    private const TOP = 20;

    /** The counts in a period, as columns. Of deleted items as well. */
    private const COUNTS = <<<'SQL'
        COALESCE(SUM(u.amount) FILTER (WHERE u.action = 'shared' AND NOT u.is_link), 0) AS files_shared,
        COALESCE(SUM(u.amount) FILTER (WHERE u.action = 'shared' AND u.is_link), 0) AS links_shared,
        COALESCE(SUM(u.amount) FILTER (WHERE u.action = 'opened' AND NOT u.is_link), 0) AS files_opened,
        COALESCE(SUM(u.amount) FILTER (WHERE u.action = 'opened' AND u.is_link), 0) AS links_opened
        SQL;

    public function __construct(
        private readonly Connection $connection,
    ) {}

    /**
     * @return array{
     *     window: array{key: string, label: string},
     *     windows: array<string, array{label: string, days: ?int}>,
     *     openedSince: ?DateTimeImmutable,
     *     totals: array{filesShared: int, linksShared: int, filesOpened: int, linksOpened: int},
     *     now: array{files: int, links: int, courses: int, unreviewed: int, opened: int},
     *     days: list<array{
     *         day: DateTimeImmutable, filesShared: int, linksShared: int, filesOpened: int, linksOpened: int
     *     }>,
     *     maxShared: int,
     *     maxOpened: int,
     *     courses: list<array{
     *         code: ?string, name: ?string, items: int,
     *         filesShared: int, linksShared: int, filesOpened: int, linksOpened: int
     *     }>,
     *     items: list<array{title: string, isLink: bool, extension: ?string, course: string, opened: int}>,
     * }
     */
    public function collect(string $windowKey, ?DateTimeImmutable $now = null): array
    {
        $windowKey = isset(UsageAnalyticsService::WINDOWS[$windowKey]) ? $windowKey : '30d';
        $window = UsageAnalyticsService::WINDOWS[$windowKey];
        $today = ($now ?? new DateTimeImmutable())
            ->setTimezone(new DateTimeZone(LeuvenTime::TIME_ZONE))
            ->setTime(0, 0);
        // Today is one of the days.
        $since = null === $window['days']
            ? new DateTimeImmutable('2000-01-01')
            : $today->modify(sprintf('-%d days', $window['days'] - 1));

        $days = $this->perDay($today);
        $openedSince = $this->connection->fetchOne(
            'SELECT MIN(day) FROM toledo_usage WHERE action = :opened',
            ['opened' => ToledoUsage::OPENED]
        );

        return [
            'window' => ['key' => $windowKey, 'label' => $window['label']],
            'windows' => UsageAnalyticsService::WINDOWS,
            'openedSince' => is_string($openedSince) ? new DateTimeImmutable($openedSince) : null,
            'totals' => self::counts(
                $this->since('SELECT ' . self::COUNTS . ' FROM toledo_usage u WHERE u.day >= :since', $since)[0]
            ),
            'now' => $this->now(),
            'days' => $days,
            'maxShared' => max(1, ...array_map(static fn (array $day): int => $day['filesShared'] + $day['linksShared'], $days)),
            'maxOpened' => max(1, ...array_map(static fn (array $day): int => $day['filesOpened'] + $day['linksOpened'], $days)),
            'courses' => $this->topCourses($since),
            'items' => $this->topItems($since),
        ];
    }

    /**
     * What is on the tab at this moment, and how much of that was ever opened.
     *
     * @return array{files: int, links: int, courses: int, unreviewed: int, opened: int}
     */
    private function now(): array
    {
        $row = $this->connection->fetchAssociative(
            <<<'SQL'
                SELECT COUNT(i.file_name) AS files,
                       COUNT(i.url) AS links,
                       COUNT(DISTINCT i.course_id) AS courses,
                       COUNT(*) FILTER (WHERE i.reviewed_at IS NULL) AS unreviewed,
                       COUNT(*) FILTER (WHERE EXISTS (
                           SELECT 1 FROM toledo_usage u WHERE u.item_id = i.id AND u.action = 'opened'
                       )) AS opened
                FROM toledo_item i
                SQL
        ) ?: [];

        return [
            'files' => (int) ($row['files'] ?? 0),
            'links' => (int) ($row['links'] ?? 0),
            'courses' => (int) ($row['courses'] ?? 0),
            'unreviewed' => (int) ($row['unreviewed'] ?? 0),
            'opened' => (int) ($row['opened'] ?? 0),
        ];
    }

    /**
     * The last days, today first, with the ones nothing happened on.
     *
     * @return list<array{day: DateTimeImmutable, filesShared: int, linksShared: int, filesOpened: int, linksOpened: int}>
     */
    private function perDay(DateTimeImmutable $today): array
    {
        $rows = $this->since(
            'SELECT u.day, ' . self::COUNTS . ' FROM toledo_usage u WHERE u.day >= :since GROUP BY u.day',
            $today->modify(sprintf('-%d days', self::TREND_DAYS - 1))
        );
        $perDay = array_column($rows, null, 'day');

        return array_map(
            static function (int $ago) use ($today, $perDay): array {
                $day = $today->modify(sprintf('-%d days', $ago));

                return ['day' => $day] + self::counts($perDay[$day->format('Y-m-d')] ?? []);
            },
            range(0, self::TREND_DAYS - 1)
        );
    }

    /**
     * An item a moderator moved to another course counts for the course it is on now.
     *
     * @return list<array{
     *     code: ?string, name: ?string, items: int,
     *     filesShared: int, linksShared: int, filesOpened: int, linksOpened: int
     * }>
     */
    private function topCourses(DateTimeImmutable $since): array
    {
        $rows = $this->since(
            'SELECT c.code, c.name, ' . self::COUNTS . ",
                    (SELECT COUNT(*) FROM toledo_item here WHERE here.course_id = c.id) AS items
             FROM toledo_usage u
             LEFT JOIN toledo_item i ON i.id = u.item_id
             JOIN course c ON c.id = COALESCE(i.course_id, u.course_id)
             WHERE u.day >= :since
             GROUP BY c.id
             ORDER BY SUM(u.amount) FILTER (WHERE u.action = 'opened') DESC NULLS LAST,
                      SUM(u.amount) DESC, c.name, c.id
             LIMIT " . self::TOP,
            $since
        );

        return array_map(
            static fn (array $row): array => [
                'code' => $row['code'],
                'name' => $row['name'],
                'items' => (int) $row['items'],
            ] + self::counts($row),
            $rows
        );
    }

    /**
     * Only what is still there: of a deleted item no title is left.
     *
     * @return list<array{title: string, isLink: bool, extension: ?string, course: string, opened: int}>
     */
    private function topItems(DateTimeImmutable $since): array
    {
        $rows = $this->since(
            "SELECT i.title, i.file_name, c.code, c.name, SUM(u.amount) AS opened
             FROM toledo_usage u
             JOIN toledo_item i ON i.id = u.item_id
             JOIN course c ON c.id = i.course_id
             WHERE u.action = 'opened' AND u.day >= :since
             GROUP BY i.id, c.id
             ORDER BY opened DESC, i.title, i.id
             LIMIT " . self::TOP,
            $since
        );

        return array_map(
            static fn (array $row): array => [
                'title' => $row['title'],
                'isLink' => null === $row['file_name'],
                'extension' => pathinfo((string) $row['file_name'], PATHINFO_EXTENSION) ?: null,
                'course' => trim($row['code'] . ' ' . $row['name']),
                'opened' => (int) $row['opened'],
            ],
            $rows
        );
    }

    /**
     * @return list<array<string, mixed>>
     */
    private function since(string $sql, DateTimeImmutable $since): array
    {
        return $this->connection->fetchAllAssociative($sql, ['since' => $since], ['since' => Types::DATE_IMMUTABLE]);
    }

    /**
     * @param array<string, mixed> $row
     *
     * @return array{filesShared: int, linksShared: int, filesOpened: int, linksOpened: int}
     */
    private static function counts(array $row): array
    {
        return [
            'filesShared' => (int) ($row['files_shared'] ?? 0),
            'linksShared' => (int) ($row['links_shared'] ?? 0),
            'filesOpened' => (int) ($row['files_opened'] ?? 0),
            'linksOpened' => (int) ($row['links_opened'] ?? 0),
        ];
    }
}
