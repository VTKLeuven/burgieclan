<?php

namespace App\Repository;

use App\Entity\LegacyBackupVisit;
use DateTimeImmutable;
use Doctrine\Bundle\DoctrineBundle\Repository\ServiceEntityRepository;
use Doctrine\DBAL\Types\Types;
use Doctrine\Persistence\ManagerRegistry;

/**
 * @extends ServiceEntityRepository<LegacyBackupVisit>
 *
 * @method LegacyBackupVisit|null find($id, $lockMode = null, $lockVersion = null)
 * @method LegacyBackupVisit|null findOneBy(array $criteria, array $orderBy = null)
 * @method LegacyBackupVisit[] findAll()
 * @method LegacyBackupVisit[] findBy(array $criteria, array $orderBy = null, $limit = null, $offset = null)
 */
class LegacyBackupVisitRepository extends ServiceEntityRepository
{
    public function __construct(ManagerRegistry $registry)
    {
        parent::__construct($registry, LegacyBackupVisit::class);
    }

    /**
     * Upserts a batch of Seafile visitor snapshots and links any matching Burgieclan accounts.
     *
     * @param list<array{
     *     identifier: string,
     *     firstSeenAt: DateTimeImmutable,
     *     lastSeenAt: DateTimeImmutable,
     *     loginCount: ?int,
     * }> $visitors
     *
     * @return array{upserted: int, linked: int}
     */
    public function upsertBatch(array $visitors, DateTimeImmutable $syncedAt): array
    {
        if ($visitors === []) {
            return ['upserted' => 0, 'linked' => $this->linkUnmatchedUsers()];
        }

        $connection = $this->getEntityManager()->getConnection();
        $upserted = 0;

        $connection->transactional(
            function () use ($connection, $visitors, $syncedAt, &$upserted): void {
                foreach ($visitors as $visitor) {
                    $explicitCount = $visitor['loginCount'];
                    $initialCount = $explicitCount !== null ? max(1, $explicitCount) : 1;

                    // When the backup source reports an explicit login_count (e.g. from Seafile's
                    // login log), keep the higher count; when it only sends base_userlastlogin,
                    // bump the count whenever last_seen_at moves forward.
                    $loginCountExpr = $explicitCount !== null
                        ? 'GREATEST(legacy_backup_visit.login_count, EXCLUDED.login_count)'
                        : 'CASE WHEN EXCLUDED.last_seen_at > legacy_backup_visit.last_seen_at '
                            . 'THEN legacy_backup_visit.login_count + 1 '
                            . 'ELSE legacy_backup_visit.login_count END';

                    $connection->executeStatement(
                        <<<SQL
                            INSERT INTO legacy_backup_visit (
                                identifier,
                                login_count,
                                first_seen_at,
                                last_seen_at,
                                synced_at,
                                created_at,
                                updated_at
                            ) VALUES (
                                :identifier,
                                :loginCount,
                                :firstSeenAt,
                                :lastSeenAt,
                                :syncedAt,
                                :syncedAt,
                                :syncedAt
                            )
                            ON CONFLICT (identifier) DO UPDATE SET
                                login_count = {$loginCountExpr},
                                first_seen_at = LEAST(legacy_backup_visit.first_seen_at, EXCLUDED.first_seen_at),
                                last_seen_at = GREATEST(legacy_backup_visit.last_seen_at, EXCLUDED.last_seen_at),
                                synced_at = EXCLUDED.synced_at,
                                updated_at = EXCLUDED.updated_at
                            SQL,
                        [
                            'identifier' => $visitor['identifier'],
                            'loginCount' => $initialCount,
                            'firstSeenAt' => $visitor['firstSeenAt'],
                            'lastSeenAt' => $visitor['lastSeenAt'],
                            'syncedAt' => $syncedAt,
                        ],
                        [
                            'identifier' => Types::STRING,
                            'loginCount' => Types::INTEGER,
                            'firstSeenAt' => Types::DATETIME_IMMUTABLE,
                            'lastSeenAt' => Types::DATETIME_IMMUTABLE,
                            'syncedAt' => Types::DATETIME_IMMUTABLE,
                        ]
                    );
                    ++$upserted;
                }
            }
        );

        $linked = $this->linkUnmatchedUsers();

        return ['upserted' => $upserted, 'linked' => $linked];
    }

    /**
     * Links backup visitor rows whose identifier matches a Burgieclan account by email,
     * username, or an r/s/m/u-number local-part (e.g. `r0812345@kuleuven.be` -> `r0812345`).
     */
    public function linkUnmatchedUsers(): int
    {
        $updated = $this->getEntityManager()->getConnection()->executeStatement(
            <<<'SQL'
                UPDATE legacy_backup_visit v
                SET user_id = matched.user_id,
                    updated_at = NOW()
                FROM (
                    SELECT DISTINCT ON (v2.id) v2.id AS visit_id, u.id AS user_id
                    FROM legacy_backup_visit v2
                    JOIN burgieclan_user u
                      ON LOWER(u.email) = v2.identifier
                      OR LOWER(u.username) = v2.identifier
                      OR (
                          v2.identifier ~ '^[rsmu][0-9]{7}@'
                          AND LOWER(u.username) = split_part(v2.identifier, '@', 1)
                      )
                    WHERE v2.user_id IS NULL
                    ORDER BY v2.id,
                        CASE WHEN LOWER(u.email) = v2.identifier THEN 0 ELSE 1 END,
                        u.id
                ) matched
                WHERE v.id = matched.visit_id
                SQL
        );

        return (int) $updated;
    }

    public function getLastSyncedAt(): ?DateTimeImmutable
    {
        $raw = $this->getEntityManager()->getConnection()->fetchOne(
            'SELECT MAX(synced_at) FROM legacy_backup_visit'
        );

        if (!is_string($raw) || $raw === '') {
            return null;
        }

        return new DateTimeImmutable($raw);
    }
}
