<?php

namespace App\Repository;

use App\Constants\PreviewableFile;
use App\Entity\Course;
use App\Entity\Document;
use App\Entity\ToledoItem;
use App\Entity\User;
use DateTimeImmutable;
use Doctrine\Bundle\DoctrineBundle\Repository\ServiceEntityRepository;
use Doctrine\DBAL\ArrayParameterType;
use Doctrine\DBAL\Connection;
use Doctrine\DBAL\Types\Types;
use Doctrine\Persistence\ManagerRegistry;

/**
 * @extends ServiceEntityRepository<ToledoItem>
 */
class ToledoItemRepository extends ServiceEntityRepository
{
    public function __construct(ManagerRegistry $registry)
    {
        parent::__construct($registry, ToledoItem::class);
    }

    /**
     * Every course with something on the Toledo tab.
     *
     * @return list<array{id: int, code: ?string, name: ?string, nameNl: ?string, nameEn: ?string, files: int, links: int}>
     */
    public function countPerCourse(): array
    {
        $rows = $this->createQueryBuilder('i')
            ->join('i.course', 'c')
            ->select('c.id AS id, c.code AS code, c.name AS name, c.nameNl AS nameNl, c.nameEn AS nameEn')
            ->addSelect('COUNT(i.id) AS total, COUNT(i.url) AS links')
            ->groupBy('c.id, c.code, c.name, c.nameNl, c.nameEn')
            ->orderBy('c.name', 'ASC')
            ->getQuery()
            ->getArrayResult();

        return array_map(
            static fn (array $row): array => [
                'id' => (int) $row['id'],
                'code' => $row['code'],
                'name' => $row['name'],
                'nameNl' => $row['nameNl'],
                'nameEn' => $row['nameEn'],
                'files' => (int) $row['total'] - (int) $row['links'],
                'links' => (int) $row['links'],
            ],
            $rows
        );
    }

    /**
     * @return ToledoItem[]
     */
    public function findByCourse(Course $course): array
    {
        return $this->findBy(['course' => $course], ['title' => 'ASC', 'id' => 'ASC']);
    }

    public function findDuplicate(Course $course, string $contentHash): ?ToledoItem
    {
        return $this->findOneBy(['course' => $course, 'contentHash' => $contentHash]);
    }

    /** What the course already has under exactly this name and size, if it is a file. */
    public function findSameFile(ToledoItem $item): ?ToledoItem
    {
        if ($item->isLink() || null === $item->getFileSize()) {
            return null;
        }
        $candidates = $this->findBy(
            ['course' => $item->getCourse(), 'title' => $item->getTitle(), 'fileSize' => $item->getFileSize()],
            ['id' => 'ASC']
        );

        return array_find(
            $candidates,
            static fn (ToledoItem $candidate): bool => $candidate->getExtension() === $item->getExtension()
        );
    }

    /**
     * Leaves one of the files with the same course, name, extension and size: a reviewed one, else
     * one a moderator is looking at, else the oldest.
     *
     * @return list<string> the stored files whose rows are gone
     */
    public function deleteDuplicateFiles(DateTimeImmutable $now): array
    {
        return $this->getEntityManager()->getConnection()->transactional(
            static function (Connection $connection) use ($now): array {
                // One at a time: two that each keep another copy would leave none.
                $connection->executeStatement("SELECT pg_advisory_xact_lock(hashtext('toledo_duplicates'))");

                return $connection->executeQuery(
                    'DELETE FROM toledo_item WHERE id IN (
                         SELECT id FROM (
                             SELECT id, row_number() OVER (
                                 PARTITION BY course_id, title, file_size, substring(file_name from \'[.][^.]+$\')
                                 ORDER BY reviewed_at IS NULL, claimed_until IS NULL OR claimed_until < :now, id
                             ) AS place
                             FROM toledo_item
                             WHERE file_name IS NOT NULL AND file_size IS NOT NULL
                         ) ranked
                         WHERE place > 1
                     )
                     RETURNING file_name',
                    ['now' => $now],
                    ['now' => Types::DATETIME_IMMUTABLE],
                )->fetchFirstColumn();
            }
        );
    }

    /**
     * @return list<string>
     */
    public function findFileNamesByCourse(Course $course): array
    {
        return $this->createQueryBuilder('i')
            ->select('i.fileName')
            ->andWhere('i.course = :course')
            ->andWhere('i.fileName IS NOT NULL')
            ->setParameter('course', $course)
            ->getQuery()
            ->getSingleColumnResult();
    }

    public function countUnreviewed(): int
    {
        return $this->count(['reviewedAt' => null]);
    }

    /** How many other moderators are reviewing right now. */
    public function countOtherReviewers(User $user, DateTimeImmutable $now): int
    {
        return (int) $this->createQueryBuilder('i')
            ->select('COUNT(DISTINCT i.reviewer)')
            ->andWhere('i.reviewedAt IS NULL')
            ->andWhere('i.claimedUntil >= :now')
            ->andWhere('i.reviewer != :user')
            ->setParameter('now', $now, Types::DATETIME_IMMUTABLE)
            ->setParameter('user', $user)
            ->getQuery()
            ->getSingleScalarResult();
    }

    /**
     * Holds up to $limit unreviewed items for this moderator until $until: the ones they already
     * had, then the oldest nobody else holds. Safe when several ask at once: SKIP LOCKED passes
     * over rows another request is claiming, so an item only ever goes to one of them.
     *
     * @param list<int> $skip items to leave alone
     *
     * @return ToledoItem[]
     */
    public function claim(User $user, array $skip, int $limit, DateTimeImmutable $now, DateTimeImmutable $until): array
    {
        $connection = $this->getEntityManager()->getConnection();
        $parameters = ['user' => $user->getId(), 'skip' => [] === $skip ? [0] : $skip, 'now' => $now, 'until' => $until];
        $types = [
            'skip' => ArrayParameterType::INTEGER,
            'now' => Types::DATETIME_IMMUTABLE,
            'until' => Types::DATETIME_IMMUTABLE,
        ];

        $ids = $connection->executeQuery(
            'UPDATE toledo_item SET claimed_until = :until
             WHERE reviewer_id = :user AND reviewed_at IS NULL AND id NOT IN (:skip)
             RETURNING id',
            $parameters,
            $types,
        )->fetchFirstColumn();

        if (count($ids) < $limit) {
            // MATERIALIZED, so the LIMIT is applied once and not per row of the UPDATE.
            $new = $connection->executeQuery(
                'WITH free AS MATERIALIZED (
                     SELECT id FROM toledo_item
                     WHERE reviewed_at IS NULL
                       AND (claimed_until IS NULL OR claimed_until < :now)
                       AND id NOT IN (:skip)
                     ORDER BY created_at, id
                     LIMIT :limit
                     FOR UPDATE SKIP LOCKED
                 )
                 UPDATE toledo_item item SET reviewer_id = :user, claimed_until = :until
                 FROM free WHERE item.id = free.id
                 RETURNING item.id',
                $parameters + ['limit' => $limit - count($ids)],
                $types,
            )->fetchFirstColumn();
            $ids = [...$ids, ...$new];
        }

        return $this->createQueryBuilder('i')
            ->addSelect('c')
            ->join('i.course', 'c')
            ->andWhere('i.id IN (:ids)')
            ->setParameter('ids', $ids)
            ->orderBy('i.createdAt', 'ASC')
            ->addOrderBy('i.id', 'ASC')
            ->getQuery()
            ->getResult();
    }

    /**
     * Lets go of items this moderator holds, so another can get them at once.
     *
     * @param list<int> $ids
     */
    public function release(User $user, array $ids): void
    {
        $this->getEntityManager()->getConnection()->executeStatement(
            'UPDATE toledo_item SET reviewer_id = NULL, claimed_until = NULL
             WHERE reviewer_id = :user AND reviewed_at IS NULL AND id IN (:ids)',
            ['user' => $user->getId(), 'ids' => $ids],
            ['ids' => ArrayParameterType::INTEGER],
        );
    }

    /**
     * Marks the oldest unreviewed office files without a PDF copy as pending, and returns them for
     * the caller to queue. Also the ones pending since before $staleBefore: their message got lost.
     *
     * @return list<int>
     */
    public function takeForPreview(int $limit, DateTimeImmutable $now, DateTimeImmutable $staleBefore): array
    {
        return array_map(
            intval(...),
            $this->getEntityManager()->getConnection()->executeQuery(
                'WITH waiting AS MATERIALIZED (
                     SELECT id FROM toledo_item
                     WHERE reviewed_at IS NULL
                       AND substring(file_name from \'[^.]+$\') IN (:extensions)
                       AND (preview_status IS NULL OR (preview_status = :pending AND preview_queued_at < :stale))
                     ORDER BY created_at, id
                     LIMIT :limit
                     FOR UPDATE SKIP LOCKED
                 )
                 UPDATE toledo_item item SET preview_status = :pending, preview_queued_at = :now
                 FROM waiting WHERE item.id = waiting.id
                 RETURNING item.id',
                [
                    'extensions' => PreviewableFile::CONVERTED_EXTENSIONS,
                    'pending' => Document::PREVIEW_PENDING,
                    'stale' => $staleBefore,
                    'limit' => $limit,
                    'now' => $now,
                ],
                [
                    'extensions' => ArrayParameterType::STRING,
                    'stale' => Types::DATETIME_IMMUTABLE,
                    'now' => Types::DATETIME_IMMUTABLE,
                ],
            )->fetchFirstColumn()
        );
    }

    /**
     * Straight in the database: the worker may take a minute, and the item can be reviewed or
     * deleted meanwhile.
     *
     * @return bool whether the item still waited for its copy
     */
    public function finishPreview(int $id, string $status): bool
    {
        return 0 < $this->getEntityManager()->getConnection()->executeStatement(
            'UPDATE toledo_item SET preview_status = :status
             WHERE id = :id AND reviewed_at IS NULL AND preview_status = :pending',
            ['status' => $status, 'id' => $id, 'pending' => Document::PREVIEW_PENDING],
        );
    }
}
