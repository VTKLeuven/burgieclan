<?php

namespace App\Service\Analytics;

use App\Repository\LegacyBackupVisitRepository;
use DateTimeImmutable;
use DateTimeZone;
use Doctrine\DBAL\ArrayParameterType;
use Doctrine\DBAL\Connection;
use Doctrine\DBAL\Types\Types;

/**
 * Aggregates usage statistics for both the new Burgieclan platform and the legacy
 * Burgieclan backup (`burgieclan-backup.vtk.be`), broken down by channel (sidebar vs.
 * direct), study year, r-number cohort, programme, and weekly trend.
 */
class UsageAnalyticsService
{
    /** @var array<string, array{label: string, days: ?int}> */
    public const WINDOWS = [
        '7d' => ['label' => 'Last 7 days', 'days' => 7],
        '30d' => ['label' => 'Last 30 days', 'days' => 30],
        '90d' => ['label' => 'Last 90 days', 'days' => 90],
        'all' => ['label' => 'All time', 'days' => null],
    ];

    /** Canonical ordering from youngest to oldest VTK study years. */
    private const STUDY_YEAR_ORDER = [
        'BACHELOR_1' => 10,
        'BACHELOR_2' => 20,
        'BACHELOR_3' => 30,
        'PREPARATORY' => 40,
        'BRIDGING' => 45,
        'MASTER_1' => 50,
        'MASTER_2' => 60,
        'ADVANCED_MASTER' => 70,
        'PHD' => 80,
        'ALUMNI' => 90,
        'OTHER' => 95,
        'UNKNOWN' => 999,
    ];

    private const STUDY_YEAR_LABELS = [
        'BACHELOR_1' => 'Bachelor 1',
        'BACHELOR_2' => 'Bachelor 2',
        'BACHELOR_3' => 'Bachelor 3',
        'PREPARATORY' => 'Preparatory',
        'BRIDGING' => 'Bridging',
        'MASTER_1' => 'Master 1',
        'MASTER_2' => 'Master 2',
        'ADVANCED_MASTER' => 'Advanced Master',
        'PHD' => 'PhD',
        'ALUMNI' => 'Alumni',
        'OTHER' => 'Other',
        'UNKNOWN' => 'Unknown (not synced yet)',
    ];

    public function __construct(
        private readonly Connection $connection,
        private readonly LegacyBackupSyncSignature $syncSignature,
        private readonly LegacyBackupVisitRepository $backupVisitRepository,
    ) {}

    /**
     * @return array{
     *     window: array{key: string, label: string, cutoff: ?DateTimeImmutable},
     *     windows: array<string, array{label: string, days: ?int}>,
     *     platform: array{
     *         totalUsers: int,
     *         fluxusUsers: int,
     *         usersWithStudyYear: int,
     *         newUsersInWindow: int,
     *         activeUsers7d: int,
     *         activeUsers30d: int,
     *         activeUsersInWindow: int,
     *         documentViewsInWindow: int,
     *         documentViewersInWindow: int,
     *         documentsUploadedInWindow: int,
     *         commentsInWindow: int,
     *         examConfirmationsInWindow: int,
     *         activePlannersInWindow: int,
     *         usersWithFavorites: int,
     *     },
     *     legacy: array{
     *         syncConfigured: bool,
     *         lastSyncedAt: ?DateTimeImmutable,
     *         sidebarUsersTotal: int,
     *         sidebarClicksTotal: int,
     *         sidebarUsersInWindow: int,
     *         sidebarClicksSumInWindow: int,
     *         backupUsersTotal: int,
     *         backupLoginsTotal: int,
     *         backupUsersInWindow: int,
     *         channels: array{
     *             both: int,
     *             directKnown: int,
     *             directUnmatched: int,
     *             directTotal: int,
     *             sidebarOnly: int,
     *             totalLegacyReach: int,
     *             directSharePct: ?int,
     *         },
     *     },
     *     byStudyYear: list<array{
     *         key: string,
     *         label: string,
     *         newActiveUsers: int,
     *         sidebarUsers: int,
     *         backupDirectUsers: int,
     *         legacyAnyUsers: int,
     *         legacySharePct: ?int,
     *     }>,
     *     byCohort: list<array{
     *         key: string,
     *         label: string,
     *         newActiveUsers: int,
     *         sidebarUsers: int,
     *         backupDirectUsers: int,
     *         legacyAnyUsers: int,
     *         legacySharePct: ?int,
     *     }>,
     *     byProgramme: list<array{
     *         key: string,
     *         label: string,
     *         newActiveUsers: int,
     *         sidebarUsers: int,
     *         backupDirectUsers: int,
     *         legacyAnyUsers: int,
     *         legacySharePct: ?int,
     *     }>,
     *     byFavoriteProgram: list<array{
     *         name: string,
     *         newActiveUsers: int,
     *         legacyUsers: int,
     *         legacySharePct: ?int,
     *     }>,
     *     weeklyTrend: array{
     *         weeks: list<array{
     *             weekStart: string,
     *             newActiveUsers: int,
     *             sidebarUsers: int,
     *             backupUsers: int,
     *         }>,
     *         maxUsers: int,
     *     },
     *     topLegacyUsers: list<array{
     *         userId: ?int,
     *         label: string,
     *         sublabel: string,
     *         studyYears: list<string>,
     *         cohort: string,
     *         sidebarClicks: int,
     *         backupLogins: int,
     *         channel: string,
     *         lastActivityAt: DateTimeImmutable,
     *     }>,
     * }
     */
    public function getDashboardData(string $windowKey = '30d', ?DateTimeImmutable $now = null): array
    {
        if (!isset(self::WINDOWS[$windowKey])) {
            $windowKey = '30d';
        }

        $now ??= new DateTimeImmutable('now', new DateTimeZone('UTC'));
        $days = self::WINDOWS[$windowKey]['days'];
        $cutoff = $days !== null ? $now->modify(sprintf('-%d days', $days)) : null;

        $activeUserIds = $this->fetchActiveUserIds($cutoff);
        $activeUsers7d = count($this->fetchActiveUserIds($now->modify('-7 days')));
        $activeUsers30d = count($this->fetchActiveUserIds($now->modify('-30 days')));

        $platform = $this->fetchPlatformSummary($cutoff, count($activeUserIds), $activeUsers7d, $activeUsers30d);

        $sidebarInWindow = $this->fetchSidebarClicks($cutoff);
        $backupInWindow = $this->fetchBackupVisits($cutoff);

        $sidebarTotals = $this->connection->fetchAssociative(
            'SELECT COUNT(*) AS users, COALESCE(SUM(click_count), 0) AS clicks FROM legacy_site_click'
        ) ?: ['users' => 0, 'clicks' => 0];

        $backupTotals = $this->connection->fetchAssociative(
            'SELECT COUNT(*) AS users, COALESCE(SUM(login_count), 0) AS logins FROM legacy_backup_visit'
        ) ?: ['users' => 0, 'logins' => 0];

        // Gather every Burgieclan user touched by either new-platform activity or legacy usage in this window.
        $allUserIds = array_values(
            array_unique(
                array_merge(
                    array_keys($activeUserIds),
                    array_keys($sidebarInWindow),
                    array_values(
                        array_filter(
                            array_map(static fn (array $v): ?int => $v['userId'], $backupInWindow),
                            static fn (?int $id): bool => $id !== null
                        )
                    ),
                )
            )
        );

        $users = $this->fetchUsersByIds($allUserIds);

        // Index matched backup visits by user_id (combining if multiple Seafile identifiers map to one user).
        $backupByUser = [];
        $unmatchedBackup = [];
        foreach ($backupInWindow as $visit) {
            if ($visit['userId'] !== null && isset($users[$visit['userId']])) {
                $uid = $visit['userId'];
                if (isset($backupByUser[$uid])) {
                    $backupByUser[$uid]['loginCount'] += $visit['loginCount'];
                    if ($visit['lastSeenAt'] > $backupByUser[$uid]['lastSeenAt']) {
                        $backupByUser[$uid]['lastSeenAt'] = $visit['lastSeenAt'];
                    }
                } else {
                    $backupByUser[$uid] = $visit;
                }
            } else {
                $unmatchedBackup[] = $visit;
            }
        }

        // Channel split in window.
        $both = 0;
        $directKnown = 0;
        $sidebarOnly = 0;
        $sidebarClicksSumInWindow = 0;

        foreach ($sidebarInWindow as $uid => $click) {
            $sidebarClicksSumInWindow += $click['clickCount'];
            if (isset($backupByUser[$uid])) {
                ++$both;
            } else {
                ++$sidebarOnly;
            }
        }

        foreach ($backupByUser as $uid => $visit) {
            if (!isset($sidebarInWindow[$uid])) {
                ++$directKnown;
            }
        }

        $directUnmatched = count($unmatchedBackup);
        $directTotal = $directKnown + $directUnmatched;
        $totalLegacyReach = $both + $directKnown + $directUnmatched + $sidebarOnly;
        $backupWithChannel = $both + $directTotal;
        $directSharePct = $backupWithChannel > 0 ? (int) round(($directTotal / $backupWithChannel) * 100) : null;

        // Cohort / study year / programme breakdowns.
        $studyYearBuckets = [];
        $cohortBuckets = [];
        $programmeBuckets = [];

        foreach ($users as $uid => $user) {
            $isNewActive = isset($activeUserIds[$uid]);
            $hasSidebar = isset($sidebarInWindow[$uid]);
            $hasBackup = isset($backupByUser[$uid]);
            $isBackupDirect = $hasBackup && !$hasSidebar;
            $hasAnyLegacy = $hasSidebar || $hasBackup;

            $years = $user['studyYears'] !== [] ? $user['studyYears'] : ['UNKNOWN'];
            foreach ($years as $year) {
                $this->accumulateBucket(
                    $studyYearBuckets,
                    $year,
                    self::formatStudyYear($year),
                    $isNewActive,
                    $hasSidebar,
                    $isBackupDirect,
                    $hasAnyLegacy
                );
            }

            $cohortKey = self::extractCohort($user['username'], $user['email']);
            $this->accumulateBucket(
                $cohortBuckets,
                $cohortKey,
                self::formatCohort($cohortKey),
                $isNewActive,
                $hasSidebar,
                $isBackupDirect,
                $hasAnyLegacy
            );

            $programmes = $user['studyProgrammes'];
            foreach ($programmes as $programme) {
                $this->accumulateBucket(
                    $programmeBuckets,
                    $programme,
                    self::formatEnumLabel($programme),
                    $isNewActive,
                    $hasSidebar,
                    $isBackupDirect,
                    $hasAnyLegacy
                );
            }
        }

        // Include unmatched direct backup visitors in study year (UNKNOWN) and r-number cohort breakdowns.
        foreach ($unmatchedBackup as $visit) {
            $this->accumulateBucket(
                $studyYearBuckets,
                'UNKNOWN',
                self::formatStudyYear('UNKNOWN'),
                false,
                false,
                true,
                true
            );

            $cohortKey = self::extractCohort($visit['identifier'], $visit['identifier']);
            $this->accumulateBucket(
                $cohortBuckets,
                $cohortKey,
                self::formatCohort($cohortKey),
                false,
                false,
                true,
                true
            );
        }

        $byStudyYear = $this->finalizeBuckets(
            $studyYearBuckets,
            static function (array $a, array $b): int {
                $orderA = self::STUDY_YEAR_ORDER[$a['key']] ?? 85;
                $orderB = self::STUDY_YEAR_ORDER[$b['key']] ?? 85;

                return $orderA <=> $orderB ?: strcmp($a['label'], $b['label']);
            }
        );

        $byCohort = $this->finalizeBuckets(
            $cohortBuckets,
            static function (array $a, array $b): int {
                return self::cohortSortKey($a['key']) <=> self::cohortSortKey($b['key']);
            }
        );

        $byProgramme = $this->finalizeBuckets(
            $programmeBuckets,
            static function (array $a, array $b): int {
                return ($b['legacyAnyUsers'] + $b['newActiveUsers']) <=> ($a['legacyAnyUsers'] + $a['newActiveUsers'])
                ?: strcmp($a['label'], $b['label']);
            }
        );
        $byProgramme = array_slice($byProgramme, 0, 15);

        $legacyUserIds = array_values(
            array_unique(
                array_merge(
                    array_keys($sidebarInWindow),
                    array_keys($backupByUser)
                )
            )
        );

        $byFavoriteProgram = $this->fetchFavoriteProgramBreakdown(array_keys($activeUserIds), $legacyUserIds);
        $weeklyTrend = $this->fetchWeeklyTrend($now);
        $topLegacyUsers = $this->buildTopLegacyUsers($users, $sidebarInWindow, $backupByUser, $unmatchedBackup);

        return [
            'window' => [
                'key' => $windowKey,
                'label' => self::WINDOWS[$windowKey]['label'],
                'cutoff' => $cutoff,
            ],
            'windows' => self::WINDOWS,
            'platform' => $platform,
            'legacy' => [
                'syncConfigured' => $this->syncSignature->isConfigured(),
                'lastSyncedAt' => $this->backupVisitRepository->getLastSyncedAt(),
                'sidebarUsersTotal' => (int) $sidebarTotals['users'],
                'sidebarClicksTotal' => (int) $sidebarTotals['clicks'],
                'sidebarUsersInWindow' => count($sidebarInWindow),
                'sidebarClicksSumInWindow' => $sidebarClicksSumInWindow,
                'backupUsersTotal' => (int) $backupTotals['users'],
                'backupLoginsTotal' => (int) $backupTotals['logins'],
                'backupUsersInWindow' => count($backupByUser) + $directUnmatched,
                'channels' => [
                    'both' => $both,
                    'directKnown' => $directKnown,
                    'directUnmatched' => $directUnmatched,
                    'directTotal' => $directTotal,
                    'sidebarOnly' => $sidebarOnly,
                    'totalLegacyReach' => $totalLegacyReach,
                    'directSharePct' => $directSharePct,
                ],
            ],
            'byStudyYear' => $byStudyYear,
            'byCohort' => $byCohort,
            'byProgramme' => $byProgramme,
            'byFavoriteProgram' => $byFavoriteProgram,
            'weeklyTrend' => $weeklyTrend,
            'topLegacyUsers' => $topLegacyUsers,
        ];
    }

    /**
     * Distinct users who performed any tracked activity on the new Burgieclan since $cutoff.
     *
     * @return array<int, true>
     */
    private function fetchActiveUserIds(?DateTimeImmutable $cutoff): array
    {
        if ($cutoff === null) {
            $sql = <<<'SQL'
                SELECT id AS user_id FROM burgieclan_user WHERE last_login_at IS NOT NULL
                UNION
                SELECT user_id FROM user_document_view
                UNION
                SELECT creator_id AS user_id FROM document WHERE seafile_file_id IS NULL AND creator_id IS NOT NULL
                UNION
                SELECT creator_id AS user_id FROM course_comment WHERE creator_id IS NOT NULL
                UNION
                SELECT creator_id AS user_id FROM document_comment WHERE creator_id IS NOT NULL
                UNION
                SELECT creator_id AS user_id FROM exam_question_comment WHERE creator_id IS NOT NULL
                UNION
                SELECT creator_id AS user_id FROM exam_question_confirmation WHERE creator_id IS NOT NULL
                UNION
                SELECT user_id FROM study_planner
                UNION
                SELECT user_id FROM study_planner_session
                SQL;
            $ids = $this->connection->fetchFirstColumn($sql);
        } else {
            $sql = <<<'SQL'
                SELECT id AS user_id FROM burgieclan_user WHERE last_login_at >= :cutoff
                UNION
                SELECT user_id FROM user_document_view WHERE last_viewed >= :cutoff
                UNION
                SELECT creator_id AS user_id FROM document WHERE seafile_file_id IS NULL AND creator_id IS NOT NULL AND created_at >= :cutoff
                UNION
                SELECT creator_id AS user_id FROM course_comment WHERE creator_id IS NOT NULL AND created_at >= :cutoff
                UNION
                SELECT creator_id AS user_id FROM document_comment WHERE creator_id IS NOT NULL AND created_at >= :cutoff
                UNION
                SELECT creator_id AS user_id FROM exam_question_comment WHERE creator_id IS NOT NULL AND created_at >= :cutoff
                UNION
                SELECT creator_id AS user_id FROM exam_question_confirmation WHERE creator_id IS NOT NULL AND created_at >= :cutoff
                UNION
                SELECT user_id FROM study_planner WHERE updated_at >= :cutoff
                UNION
                SELECT user_id FROM study_planner_session WHERE created_at >= :cutoff
                SQL;
            $ids = $this->connection->fetchFirstColumn(
                $sql,
                ['cutoff' => $cutoff],
                ['cutoff' => Types::DATETIME_IMMUTABLE]
            );
        }

        $map = [];
        foreach ($ids as $id) {
            $map[(int) $id] = true;
        }

        return $map;
    }

    /**
     * @return array{
     *     totalUsers: int,
     *     fluxusUsers: int,
     *     usersWithStudyYear: int,
     *     newUsersInWindow: int,
     *     activeUsers7d: int,
     *     activeUsers30d: int,
     *     activeUsersInWindow: int,
     *     documentViewsInWindow: int,
     *     documentViewersInWindow: int,
     *     documentsUploadedInWindow: int,
     *     commentsInWindow: int,
     *     examConfirmationsInWindow: int,
     *     activePlannersInWindow: int,
     *     usersWithFavorites: int,
     * }
     */
    private function fetchPlatformSummary(
        ?DateTimeImmutable $cutoff,
        int $activeUsersInWindow,
        int $activeUsers7d,
        int $activeUsers30d,
    ): array {
        $userStats = $this->connection->fetchAssociative(
            <<<'SQL'
                SELECT
                    COUNT(*) AS total_users,
                    COUNT(*) FILTER (WHERE fluxus_sub IS NOT NULL) AS fluxus_users,
                    COUNT(*) FILTER (WHERE json_array_length(study_years) > 0) AS users_with_study_year
                FROM burgieclan_user
                SQL
        ) ?: ['total_users' => 0, 'fluxus_users' => 0, 'users_with_study_year' => 0];

        $params = $cutoff !== null ? ['cutoff' => $cutoff] : [];
        $types = $cutoff !== null ? ['cutoff' => Types::DATETIME_IMMUTABLE] : [];
        $whereCreated = $cutoff !== null ? 'WHERE created_at >= :cutoff' : '';
        $andCreated = $cutoff !== null ? 'AND created_at >= :cutoff' : '';
        $whereViewed = $cutoff !== null ? 'WHERE last_viewed >= :cutoff' : '';
        $whereUpdated = $cutoff !== null ? 'WHERE updated_at >= :cutoff' : '';

        $newUsersInWindow = (int) $this->connection->fetchOne(
            "SELECT COUNT(*) FROM burgieclan_user {$whereCreated}",
            $params,
            $types
        );

        $docViewRow = $this->connection->fetchAssociative(
            "SELECT COUNT(*) AS views, COUNT(DISTINCT user_id) AS viewers FROM user_document_view {$whereViewed}",
            $params,
            $types
        ) ?: ['views' => 0, 'viewers' => 0];

        $documentsUploaded = (int) $this->connection->fetchOne(
            "SELECT COUNT(*) FROM document WHERE seafile_file_id IS NULL {$andCreated}",
            $params,
            $types
        );

        $comments = (int) $this->connection->fetchOne(
            "SELECT (SELECT COUNT(*) FROM course_comment {$whereCreated}) "
            . "+ (SELECT COUNT(*) FROM document_comment {$whereCreated}) "
            . "+ (SELECT COUNT(*) FROM exam_question_comment {$whereCreated})",
            $params,
            $types
        );

        $examConfirmations = (int) $this->connection->fetchOne(
            "SELECT COUNT(*) FROM exam_question_confirmation {$whereCreated}",
            $params,
            $types
        );

        $activePlanners = (int) $this->connection->fetchOne(
            <<<SQL
                SELECT COUNT(*) FROM (
                    SELECT user_id FROM study_planner {$whereUpdated}
                    UNION
                    SELECT user_id FROM study_planner_session {$whereCreated}
                ) p
                SQL,
            $params,
            $types
        );

        $usersWithFavorites = (int) $this->connection->fetchOne(
            <<<'SQL'
                SELECT COUNT(*) FROM (
                    SELECT user_id FROM favorite_user_course
                    UNION
                    SELECT user_id FROM favorite_user_program
                ) f
                SQL
        );

        return [
            'totalUsers' => (int) $userStats['total_users'],
            'fluxusUsers' => (int) $userStats['fluxus_users'],
            'usersWithStudyYear' => (int) $userStats['users_with_study_year'],
            'newUsersInWindow' => $newUsersInWindow,
            'activeUsers7d' => $activeUsers7d,
            'activeUsers30d' => $activeUsers30d,
            'activeUsersInWindow' => $activeUsersInWindow,
            'documentViewsInWindow' => (int) $docViewRow['views'],
            'documentViewersInWindow' => (int) $docViewRow['viewers'],
            'documentsUploadedInWindow' => $documentsUploaded,
            'commentsInWindow' => $comments,
            'examConfirmationsInWindow' => $examConfirmations,
            'activePlannersInWindow' => $activePlanners,
            'usersWithFavorites' => $usersWithFavorites,
        ];
    }

    /**
     * @return array<int, array{clickCount: int, lastClickedAt: DateTimeImmutable}>
     */
    private function fetchSidebarClicks(?DateTimeImmutable $cutoff): array
    {
        if ($cutoff === null) {
            $rows = $this->connection->fetchAllAssociative(
                'SELECT user_id, click_count, last_clicked_at FROM legacy_site_click'
            );
        } else {
            $rows = $this->connection->fetchAllAssociative(
                'SELECT user_id, click_count, last_clicked_at FROM legacy_site_click WHERE last_clicked_at >= :cutoff',
                ['cutoff' => $cutoff],
                ['cutoff' => Types::DATETIME_IMMUTABLE]
            );
        }

        $result = [];
        foreach ($rows as $row) {
            $result[(int) $row['user_id']] = [
                'clickCount' => (int) $row['click_count'],
                'lastClickedAt' => new DateTimeImmutable((string) $row['last_clicked_at']),
            ];
        }

        return $result;
    }

    /**
     * @return list<array{identifier: string, userId: ?int, loginCount: int, lastSeenAt: DateTimeImmutable}>
     */
    private function fetchBackupVisits(?DateTimeImmutable $cutoff): array
    {
        if ($cutoff === null) {
            $rows = $this->connection->fetchAllAssociative(
                'SELECT identifier, user_id, login_count, last_seen_at FROM legacy_backup_visit'
            );
        } else {
            $rows = $this->connection->fetchAllAssociative(
                'SELECT identifier, user_id, login_count, last_seen_at FROM legacy_backup_visit WHERE last_seen_at >= :cutoff',
                ['cutoff' => $cutoff],
                ['cutoff' => Types::DATETIME_IMMUTABLE]
            );
        }

        $result = [];
        foreach ($rows as $row) {
            $result[] = [
                'identifier' => (string) $row['identifier'],
                'userId' => $row['user_id'] !== null ? (int) $row['user_id'] : null,
                'loginCount' => (int) $row['login_count'],
                'lastSeenAt' => new DateTimeImmutable((string) $row['last_seen_at']),
            ];
        }

        return $result;
    }

    /**
     * @param list<int> $ids
     *
     * @return array<int, array{
     *     id: int,
     *     fullName: string,
     *     username: string,
     *     email: string,
     *     studyYears: list<string>,
     *     studyProgrammes: list<string>,
     * }>
     */
    private function fetchUsersByIds(array $ids): array
    {
        if ($ids === []) {
            return [];
        }

        $rows = $this->connection->fetchAllAssociative(
            'SELECT id, full_name, username, email, study_years, study_programmes '
            . 'FROM burgieclan_user WHERE id IN (:ids)',
            ['ids' => $ids],
            ['ids' => ArrayParameterType::INTEGER]
        );

        $users = [];
        foreach ($rows as $row) {
            $years = json_decode((string) ($row['study_years'] ?? '[]'), true);
            $programmes = json_decode((string) ($row['study_programmes'] ?? '[]'), true);
            $users[(int) $row['id']] = [
                'id' => (int) $row['id'],
                'fullName' => (string) $row['full_name'],
                'username' => (string) $row['username'],
                'email' => (string) $row['email'],
                'studyYears' => is_array($years) ? array_values(array_filter($years, 'is_string')) : [],
                'studyProgrammes' => is_array($programmes) ? array_values(array_filter($programmes, 'is_string')) : [],
            ];
        }

        return $users;
    }

    /**
     * @param list<int> $activeUserIds
     * @param list<int> $legacyUserIds
     *
     * @return list<array{name: string, newActiveUsers: int, legacyUsers: int, legacySharePct: ?int}>
     */
    private function fetchFavoriteProgramBreakdown(array $activeUserIds, array $legacyUserIds): array
    {
        $relevant = array_values(array_unique(array_merge($activeUserIds, $legacyUserIds)));
        if ($relevant === []) {
            return [];
        }

        $rows = $this->connection->fetchAllAssociative(
            <<<'SQL'
                SELECT p.id, p.name, fp.user_id
                FROM favorite_user_program fp
                JOIN program p ON p.id = fp.program_id
                WHERE fp.user_id IN (:ids)
                SQL,
            ['ids' => $relevant],
            ['ids' => ArrayParameterType::INTEGER]
        );

        $activeMap = array_fill_keys($activeUserIds, true);
        $legacyMap = array_fill_keys($legacyUserIds, true);
        $byProgram = [];

        foreach ($rows as $row) {
            $pid = (int) $row['id'];
            $uid = (int) $row['user_id'];
            if (!isset($byProgram[$pid])) {
                $byProgram[$pid] = [
                    'name' => (string) $row['name'],
                    'new' => [],
                    'legacy' => [],
                    'union' => [],
                ];
            }
            if (isset($activeMap[$uid])) {
                $byProgram[$pid]['new'][$uid] = true;
                $byProgram[$pid]['union'][$uid] = true;
            }
            if (isset($legacyMap[$uid])) {
                $byProgram[$pid]['legacy'][$uid] = true;
                $byProgram[$pid]['union'][$uid] = true;
            }
        }

        $result = [];
        foreach ($byProgram as $entry) {
            $newCount = count($entry['new']);
            $legacyCount = count($entry['legacy']);
            $unionCount = count($entry['union']);
            $result[] = [
                'name' => $entry['name'],
                'newActiveUsers' => $newCount,
                'legacyUsers' => $legacyCount,
                'legacySharePct' => $unionCount > 0 ? (int) round(($legacyCount / $unionCount) * 100) : null,
            ];
        }

        usort(
            $result,
            static function (array $a, array $b): int {
                return ($b['legacyUsers'] + $b['newActiveUsers']) <=> ($a['legacyUsers'] + $a['newActiveUsers'])
                ?: strcmp($a['name'], $b['name']);
            }
        );

        return array_slice($result, 0, 12);
    }

    /**
     * Weekly activity across the last 12 ISO weeks (Monday-based).
     *
     * @return array{
     *     weeks: list<array{weekStart: string, newActiveUsers: int, sidebarUsers: int, backupUsers: int}>,
     *     maxUsers: int,
     * }
     */
    private function fetchWeeklyTrend(DateTimeImmutable $now): array
    {
        $currentMonday = $now->modify('monday this week')->setTime(0, 0, 0);
        $startMonday = $currentMonday->modify('-11 weeks');

        $newRows = $this->connection->fetchAllAssociative(
            <<<'SQL'
                SELECT to_char(date_trunc('week', ts), 'YYYY-MM-DD') AS wk, COUNT(DISTINCT user_id) AS cnt
                FROM (
                    SELECT id AS user_id, last_login_at AS ts FROM burgieclan_user WHERE last_login_at >= :start
                    UNION ALL
                    SELECT user_id, last_viewed AS ts FROM user_document_view WHERE last_viewed >= :start
                    UNION ALL
                    SELECT creator_id AS user_id, created_at AS ts FROM document WHERE seafile_file_id IS NULL AND creator_id IS NOT NULL AND created_at >= :start
                    UNION ALL
                    SELECT creator_id AS user_id, created_at AS ts FROM course_comment WHERE creator_id IS NOT NULL AND created_at >= :start
                    UNION ALL
                    SELECT creator_id AS user_id, created_at AS ts FROM document_comment WHERE creator_id IS NOT NULL AND created_at >= :start
                    UNION ALL
                    SELECT creator_id AS user_id, created_at AS ts FROM exam_question_comment WHERE creator_id IS NOT NULL AND created_at >= :start
                    UNION ALL
                    SELECT creator_id AS user_id, created_at AS ts FROM exam_question_confirmation WHERE creator_id IS NOT NULL AND created_at >= :start
                    UNION ALL
                    SELECT user_id, updated_at AS ts FROM study_planner WHERE updated_at >= :start
                    UNION ALL
                    SELECT user_id, created_at AS ts FROM study_planner_session WHERE created_at >= :start
                ) events
                GROUP BY 1
                SQL,
            ['start' => $startMonday],
            ['start' => Types::DATETIME_IMMUTABLE]
        );

        $sidebarRows = $this->connection->fetchAllAssociative(
            "SELECT to_char(date_trunc('week', last_clicked_at), 'YYYY-MM-DD') AS wk, COUNT(*) AS cnt "
            . 'FROM legacy_site_click WHERE last_clicked_at >= :start GROUP BY 1',
            ['start' => $startMonday],
            ['start' => Types::DATETIME_IMMUTABLE]
        );

        $backupRows = $this->connection->fetchAllAssociative(
            "SELECT to_char(date_trunc('week', last_seen_at), 'YYYY-MM-DD') AS wk, COUNT(*) AS cnt "
            . 'FROM legacy_backup_visit WHERE last_seen_at >= :start GROUP BY 1',
            ['start' => $startMonday],
            ['start' => Types::DATETIME_IMMUTABLE]
        );

        $newByWeek = [];
        foreach ($newRows as $r) {
            $newByWeek[(string) $r['wk']] = (int) $r['cnt'];
        }
        $sidebarByWeek = [];
        foreach ($sidebarRows as $r) {
            $sidebarByWeek[(string) $r['wk']] = (int) $r['cnt'];
        }
        $backupByWeek = [];
        foreach ($backupRows as $r) {
            $backupByWeek[(string) $r['wk']] = (int) $r['cnt'];
        }

        $weeks = [];
        $maxUsers = 1;
        for ($i = 0; $i < 12; ++$i) {
            $wk = $startMonday->modify(sprintf('+%d weeks', $i))->format('Y-m-d');
            $newCnt = $newByWeek[$wk] ?? 0;
            $sidebarCnt = $sidebarByWeek[$wk] ?? 0;
            $backupCnt = $backupByWeek[$wk] ?? 0;
            $maxUsers = max($maxUsers, $newCnt, $sidebarCnt, $backupCnt);
            $weeks[] = [
                'weekStart' => $wk,
                'newActiveUsers' => $newCnt,
                'sidebarUsers' => $sidebarCnt,
                'backupUsers' => $backupCnt,
            ];
        }

        return [
            'weeks' => $weeks,
            'maxUsers' => $maxUsers,
        ];
    }

    /**
     * @param array<int, array{id: int, fullName: string, username: string, email: string, studyYears: list<string>, studyProgrammes: list<string>}> $users
     * @param array<int, array{clickCount: int, lastClickedAt: DateTimeImmutable}> $sidebarInWindow
     * @param array<int, array{identifier: string, userId: ?int, loginCount: int, lastSeenAt: DateTimeImmutable}> $backupByUser
     * @param list<array{identifier: string, userId: ?int, loginCount: int, lastSeenAt: DateTimeImmutable}> $unmatchedBackup
     *
     * @return list<array{
     *     userId: ?int,
     *     label: string,
     *     sublabel: string,
     *     studyYears: list<string>,
     *     cohort: string,
     *     sidebarClicks: int,
     *     backupLogins: int,
     *     channel: string,
     *     lastActivityAt: DateTimeImmutable,
     * }>
     */
    private function buildTopLegacyUsers(
        array $users,
        array $sidebarInWindow,
        array $backupByUser,
        array $unmatchedBackup,
    ): array {
        $rows = [];

        $legacyUserIds = array_values(
            array_unique(
                array_merge(
                    array_keys($sidebarInWindow),
                    array_keys($backupByUser)
                )
            )
        );

        foreach ($legacyUserIds as $uid) {
            if (!isset($users[$uid])) {
                continue;
            }
            $user = $users[$uid];
            $sidebar = $sidebarInWindow[$uid] ?? null;
            $backup = $backupByUser[$uid] ?? null;
            $sidebarClicks = $sidebar !== null ? $sidebar['clickCount'] : 0;
            $backupLogins = $backup !== null ? $backup['loginCount'] : 0;

            if ($sidebar !== null && $backup !== null) {
                $channel = 'Sidebar + Backup';
                $lastActivity = $sidebar['lastClickedAt'] > $backup['lastSeenAt']
                    ? $sidebar['lastClickedAt']
                    : $backup['lastSeenAt'];
            } elseif ($backup !== null) {
                $channel = 'Direct (known user)';
                $lastActivity = $backup['lastSeenAt'];
            } else {
                $channel = 'Sidebar only';
                /** @var array{clickCount: int, lastClickedAt: DateTimeImmutable} $sidebar */
                $lastActivity = $sidebar['lastClickedAt'];
            }

            $rows[] = [
                'userId' => $uid,
                'label' => $user['fullName'],
                'sublabel' => $user['username'],
                'studyYears' => array_map([self::class, 'formatStudyYear'], $user['studyYears']),
                'cohort' => self::formatCohort(self::extractCohort($user['username'], $user['email'])),
                'sidebarClicks' => $sidebarClicks,
                'backupLogins' => $backupLogins,
                'channel' => $channel,
                'lastActivityAt' => $lastActivity,
            ];
        }

        foreach ($unmatchedBackup as $visit) {
            $rows[] = [
                'userId' => null,
                'label' => $visit['identifier'],
                'sublabel' => 'No new Burgieclan account',
                'studyYears' => [],
                'cohort' => self::formatCohort(self::extractCohort($visit['identifier'], $visit['identifier'])),
                'sidebarClicks' => 0,
                'backupLogins' => $visit['loginCount'],
                'channel' => 'Direct (no new account)',
                'lastActivityAt' => $visit['lastSeenAt'],
            ];
        }

        usort(
            $rows,
            static function (array $a, array $b): int {
                $scoreA = $a['sidebarClicks'] + $a['backupLogins'];
                $scoreB = $b['sidebarClicks'] + $b['backupLogins'];

                return $scoreB <=> $scoreA
                ?: $b['lastActivityAt'] <=> $a['lastActivityAt'];
            }
        );

        return array_slice($rows, 0, 20);
    }

    /**
     * @param array<string, array{
     *     key: string,
     *     label: string,
     *     newActiveUsers: int,
     *     sidebarUsers: int,
     *     backupDirectUsers: int,
     *     legacyAnyUsers: int,
     *     unionUsers: int,
     * }> $buckets
     */
    private function accumulateBucket(
        array &$buckets,
        string $key,
        string $label,
        bool $isNewActive,
        bool $hasSidebar,
        bool $isBackupDirect,
        bool $hasAnyLegacy,
    ): void {
        if (!isset($buckets[$key])) {
            $buckets[$key] = [
                'key' => $key,
                'label' => $label,
                'newActiveUsers' => 0,
                'sidebarUsers' => 0,
                'backupDirectUsers' => 0,
                'legacyAnyUsers' => 0,
                'unionUsers' => 0,
            ];
        }

        if ($isNewActive) {
            ++$buckets[$key]['newActiveUsers'];
        }
        if ($hasSidebar) {
            ++$buckets[$key]['sidebarUsers'];
        }
        if ($isBackupDirect) {
            ++$buckets[$key]['backupDirectUsers'];
        }
        if ($hasAnyLegacy) {
            ++$buckets[$key]['legacyAnyUsers'];
        }
        if ($isNewActive || $hasAnyLegacy) {
            ++$buckets[$key]['unionUsers'];
        }
    }

    /**
     * @param array<string, array{
     *     key: string,
     *     label: string,
     *     newActiveUsers: int,
     *     sidebarUsers: int,
     *     backupDirectUsers: int,
     *     legacyAnyUsers: int,
     *     unionUsers: int,
     * }> $buckets
     * @param callable(array<string, mixed>, array<string, mixed>): int $sorter
     *
     * @return list<array{
     *     key: string,
     *     label: string,
     *     newActiveUsers: int,
     *     sidebarUsers: int,
     *     backupDirectUsers: int,
     *     legacyAnyUsers: int,
     *     legacySharePct: ?int,
     * }>
     */
    private function finalizeBuckets(array $buckets, callable $sorter): array
    {
        $list = [];
        foreach ($buckets as $bucket) {
            $union = $bucket['unionUsers'];
            $list[] = [
                'key' => $bucket['key'],
                'label' => $bucket['label'],
                'newActiveUsers' => $bucket['newActiveUsers'],
                'sidebarUsers' => $bucket['sidebarUsers'],
                'backupDirectUsers' => $bucket['backupDirectUsers'],
                'legacyAnyUsers' => $bucket['legacyAnyUsers'],
                'legacySharePct' => $union > 0 ? (int) round(($bucket['legacyAnyUsers'] / $union) * 100) : null,
            ];
        }

        usort($list, $sorter);

        return $list;
    }

    public static function extractCohort(string $username, string $email): string
    {
        foreach ([$username, $email] as $candidate) {
            $local = strtolower(trim(strstr($candidate, '@', true) ?: $candidate));
            if (1 === preg_match('/^r(\d{2})\d{5}$/', $local, $matches)) {
                $prefix = (int) $matches[1];
                if ($prefix <= 6) {
                    return 'r06_older';
                }

                return sprintf('r%02d', $prefix);
            }
            if (1 === preg_match('/^[smu]\d{7}$/', $local)) {
                return 'other_kul';
            }
        }

        return 'other';
    }

    private static function formatCohort(string $key): string
    {
        return match ($key) {
            'r06_older' => 'r06 & older',
            'other_kul' => 'Staff / s-m-u number',
            'other' => 'Other / email',
            default => $key . 'xxxxx',
        };
    }

    private static function cohortSortKey(string $key): int
    {
        if ($key === 'r06_older') {
            return 6;
        }
        if (1 === preg_match('/^r(\d{2})$/', $key, $matches)) {
            return (int) $matches[1];
        }
        if ($key === 'other_kul') {
            return 900;
        }

        return 999;
    }

    public static function formatStudyYear(string $value): string
    {
        return self::STUDY_YEAR_LABELS[$value] ?? self::formatEnumLabel($value);
    }

    private static function formatEnumLabel(string $value): string
    {
        return ucwords(strtolower(str_replace('_', ' ', $value)));
    }
}
