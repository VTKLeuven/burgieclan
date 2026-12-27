<?php

/*
 * This file is part of the Symfony package.
 *
 * (c) Fabien Potencier <fabien@symfony.com>
 *
 * For the full copyright and license information, please view the LICENSE
 * file that was distributed with this source code.
 */

namespace App\Repository;

use App\Constants\DocumentOerRiskLevel;
use App\Constants\DocumentOerStatus;
use App\Entity\Course;
use App\Entity\Document;
use Doctrine\Bundle\DoctrineBundle\Repository\ServiceEntityRepository;
use Doctrine\ORM\NonUniqueResultException;
use Doctrine\ORM\NoResultException;
use Doctrine\ORM\QueryBuilder;
use Doctrine\Persistence\ManagerRegistry;
use Psr\Log\LoggerInterface;

use function Symfony\Component\String\u;

/**
 * @extends ServiceEntityRepository<Document>
 *
 * @method Document|null find($id, $lockMode = null, $lockVersion = null)
 * @method Document|null findOneBy(array $criteria, array $orderBy = null)
 * @method Document[]    findAll()
 * @method Document[]    findBy(array $criteria, array $orderBy = null, $limit = null, $offset = null)
 */
class DocumentRepository extends ServiceEntityRepository
{
    public function __construct(
        ManagerRegistry $registry,
        private readonly LoggerInterface $logger
    ) {
        parent::__construct($registry, Document::class);
    }

    /**
     * @return float|bool|int|string
     */
    public function getAmountPending(): float|bool|int|string
    {
        try {
            return $this->createQueryBuilder('d')
                ->select('count(d.id)')
                ->andWhere('d.under_review = :under_review')
                ->setParameter('under_review', true)
                ->getQuery()
                ->getSingleScalarResult() ?? 0;
        } catch (NoResultException | NonUniqueResultException $e) {
            $this->logger->warning(
                'Error counting pending documents',
                [
                    'error' => $e->getMessage()
                ]
            );
            return 0;
        }
    }

    /**
     * Adds one download to each of the given documents, in a single UPDATE so that concurrent
     * downloads add up instead of overwriting each other. A DQL update skips the entity's
     * lifecycle callbacks, so a download does not touch updateDate.
     *
     * @param int[] $documentIds
     */
    public function incrementDownloadCount(array $documentIds): void
    {
        $documentIds = array_values(array_unique($documentIds));
        if ([] === $documentIds) {
            return;
        }

        $this->getEntityManager()->createQueryBuilder()
            ->update(Document::class, 'd')
            ->set('d.download_count', 'd.download_count + 1')
            ->where('d.id IN (:ids)')
            ->setParameter('ids', $documentIds)
            ->getQuery()
            ->execute();
    }

    /**
     * Marks a document as waiting for its PDF copy again, without touching updatedAt.
     */
    public function markPreviewPending(int $documentId, string $fileName): void
    {
        $this->getEntityManager()->createQueryBuilder()
            ->update(Document::class, 'd')
            ->set('d.preview_status', ':pending')
            ->where('d.id = :id')
            ->andWhere('d.file_name = :fileName')
            ->setParameter('pending', Document::PREVIEW_PENDING)
            ->setParameter('id', $documentId)
            ->setParameter('fileName', $fileName)
            ->getQuery()
            ->execute();
    }

    /**
     * Narrows a query to the documents students can download now and that may not belong there:
     * Kenny flagged them, or their title says they are a published textbook or its solution manual.
     * Titles count until Kenny found the file clean or a moderator allowed it. Someone's summary of
     * a textbook is no textbook.
     */
    public static function onlyFlaggedOnline(QueryBuilder $queryBuilder, string $alias): QueryBuilder
    {
        $titleHas = static fn(string $word): string => sprintf("LOWER(%s.name) LIKE '%%%s%%'", $alias, $word);
        $textbook = implode(
            ' OR ',
            array_map($titleHas, ['handboek', 'textbook', 'solution manual', 'solutions manual', 'instructor', ' edition']),
        );
        $ownWork = implode(' OR ', array_map($titleHas, ['samenvatting', 'summary', 'notities', 'notes']));

        return $queryBuilder
            ->andWhere(sprintf('%s.under_review = false', $alias))
            ->andWhere(
                sprintf(
                    '%1$s.oer_status = :flagged OR ((%2$s) AND NOT (%3$s)'
                    . ' AND (%1$s.oer_status IS NULL OR %1$s.oer_status NOT IN (:settled)))',
                    $alias,
                    $textbook,
                    $ownWork,
                )
            )
            ->setParameter('flagged', DocumentOerStatus::FLAGGED->value)
            ->setParameter('settled', [DocumentOerStatus::CLEAN->value, DocumentOerStatus::DISMISSED->value]);
    }

    public function countFlaggedOnline(): int
    {
        return (int) self::onlyFlaggedOnline($this->createQueryBuilder('d')->select('COUNT(d.id)'), 'd')
            ->getQuery()
            ->getSingleScalarResult();
    }

    /**
     * Records where Kenny's screening of this file stands. A DQL update for the same reason as
     * incrementDownloadCount(): screening is no edit, so it must not touch updatedAt (which orders
     * lists and is part of every zip's hash) nor have ZipPrewarmListener rebuild zips.
     *
     * The entity in memory keeps its old values; refresh() it to read the new ones.
     *
     * @return bool false when the document is gone or has been given another file since
     */
    public function updateOerState(
        int $documentId,
        string $fileName,
        DocumentOerStatus $status,
        DocumentOerRiskLevel $riskLevel = DocumentOerRiskLevel::NONE,
    ): bool {
        $updated = $this->getEntityManager()->createQueryBuilder()
            ->update(Document::class, 'd')
            ->set('d.oer_status', ':status')
            ->set('d.oer_risk_level', ':riskLevel')
            ->where('d.id = :id')
            ->andWhere('d.file_name = :fileName')
            ->setParameter('status', $status->value)
            ->setParameter('riskLevel', $riskLevel->value)
            ->setParameter('id', $documentId)
            ->setParameter('fileName', $fileName)
            ->getQuery()
            ->execute();

        return $updated > 0;
    }

    /**
     * Migrated Seafile documents on identical courses can share one stored file name.
     */
    public function isFileSharedWithOtherDocument(string $fileName, ?int $excludeDocumentId): bool
    {
        $qb = $this->createQueryBuilder('d')
            ->select('d.id')
            ->andWhere('d.file_name = :fileName')
            ->setParameter('fileName', $fileName)
            ->setMaxResults(1);

        if (null !== $excludeDocumentId) {
            $qb->andWhere('d.id != :excludeId')
                ->setParameter('excludeId', $excludeDocumentId);
        }

        return [] !== $qb->getQuery()->getScalarResult();
    }

    /**
     * @param Course $course
     * @return Document[]
     */
    public function findApprovedByCourseWithFile(Course $course): array
    {
        // Documents under review stay out: zips are shared between everyone who asks for the same
        // content, and only an uploader and moderators may see a document before it is approved.
        return $this->createQueryBuilder('d')
            ->andWhere('d.course = :course')
            ->andWhere('d.file_name IS NOT NULL')
            ->andWhere('d.under_review = false')
            ->setParameter('course', $course)
            // Always the same order: zips are cached by a hash of this list. Without one Postgres
            // may answer in the order of the rows on disk, which every counted download changes.
            ->orderBy('d.id', 'ASC')
            ->getQuery()
            ->getResult();
    }

    /**
     * @return array<int, int> Map of categoryId => documentCount for a given course
     */
    public function countByCategoryForCourse(Course $course): array
    {
        $qb = $this->createQueryBuilder('d')
            ->select('IDENTITY(d.category) AS categoryId, COUNT(d.id) AS docCount')
            ->andWhere('d.course = :course')
            ->andWhere('d.under_review = :under_review')
            ->setParameter('course', $course)
            ->setParameter('under_review', false)
            ->groupBy('d.category');

        $results = $qb->getQuery()->getArrayResult();
        $counts = [];
        foreach ($results as $row) {
            $counts[(int) $row['categoryId']] = (int) $row['docCount'];
        }

        return $counts;
    }

    /**
     * How many bytes the files are that a download of this course holds, per category: the
     * same documents as findApprovedByCourseWithFile().
     *
     * @return array<int, int> Map of categoryId => bytes, without categories that have no files
     */
    public function sizeByCategoryForCourse(Course $course): array
    {
        $rows = $this->createQueryBuilder('d')
            ->select('IDENTITY(d.category) AS categoryId, SUM(d.file_size) AS bytes')
            ->andWhere('d.course = :course')
            ->andWhere('d.file_name IS NOT NULL')
            ->andWhere('d.under_review = false')
            ->setParameter('course', $course)
            ->groupBy('d.category')
            ->getQuery()
            ->getArrayResult();

        $sizes = [];
        foreach ($rows as $row) {
            if ((int) $row['bytes'] > 0) {
                $sizes[(int) $row['categoryId']] = (int) $row['bytes'];
            }
        }

        return $sizes;
    }

    /**
     * How many bytes the zip of each course is, all at once for the rows of a curriculum tree.
     *
     * @return array<int, int> Map of courseId => bytes, without courses that have no files
     */
    public function downloadSizePerCourse(): array
    {
        $rows = $this->getEntityManager()->getConnection()->fetchAllKeyValue(
            'SELECT course_id, SUM(file_size) FROM document
             WHERE file_name IS NOT NULL AND under_review = false
             GROUP BY course_id HAVING SUM(file_size) > 0'
        );

        return array_map(intval(...), $rows);
    }

    /**
     * How many bytes the zip of each programme is. A course that hangs in two of its groups counts
     * twice, as its files are in the zip twice (ZipExportBuilder).
     *
     * @return array<int, int> Map of programId => bytes, without programmes that have no files
     */
    public function downloadSizePerProgram(): array
    {
        $rows = $this->getEntityManager()->getConnection()->fetchAllKeyValue(
            'WITH RECURSIVE tree (program_id, module_id) AS (
                 SELECT program_id, id FROM module WHERE program_id IS NOT NULL
                 UNION ALL
                 SELECT tree.program_id, child.module_target
                 FROM tree JOIN module_module child ON child.module_source = tree.module_id
             ) CYCLE module_id SET is_cycle USING path,
             sizes AS (
                 SELECT course_id, SUM(file_size) AS bytes FROM document
                 WHERE file_name IS NOT NULL AND under_review = false
                 GROUP BY course_id
             )
             SELECT tree.program_id, SUM(sizes.bytes)
             FROM tree
             JOIN module_course ON module_course.module_id = tree.module_id
             JOIN sizes ON sizes.course_id = module_course.course_id
             WHERE NOT tree.is_cycle
             GROUP BY tree.program_id HAVING SUM(sizes.bytes) > 0'
        );

        return array_map(intval(...), $rows);
    }

    /**
     * Published documents per category summed over a set of courses, as categoryId => count.
     *
     * @param Course[] $courses
     * @return array<int, int>
     */
    public function countByCategoryForCourses(array $courses): array
    {
        if ([] === $courses) {
            return [];
        }

        $results = $this->createQueryBuilder('d')
            ->select('IDENTITY(d.category) AS categoryId, COUNT(d.id) AS docCount')
            ->andWhere('d.course IN (:courses)')
            ->andWhere('d.under_review = false')
            ->setParameter('courses', $courses)
            ->groupBy('d.category')
            ->getQuery()
            ->getArrayResult();

        $counts = [];
        foreach ($results as $row) {
            $counts[(int) $row['categoryId']] = (int) $row['docCount'];
        }

        return $counts;
    }

    /**
     * Per category, the published documents of a course's identical courses that its folder adds
     * to the course's own, as categoryId => count.
     *
     * The folder lists the course and its identical courses as one list and shows a migrated
     * Seafile file once, so a file the course itself holds adds nothing, and a file on several
     * identical courses adds one. Documents without a Seafile file (uploads) always count.
     *
     * @param Course[] $identicalCourses
     * @return array<int, int>
     */
    public function countIdenticalExtrasByCategory(Course $course, array $identicalCourses): array
    {
        if ([] === $identicalCourses) {
            return [];
        }

        $uploads = $this->createQueryBuilder('d')
            ->select('IDENTITY(d.category) AS categoryId, COUNT(d.id) AS docCount')
            ->andWhere('d.course IN (:courses)')
            ->andWhere('d.under_review = false')
            ->andWhere('d.seafile_file_id IS NULL')
            ->setParameter('courses', $identicalCourses)
            ->groupBy('d.category')
            ->getQuery()
            ->getArrayResult();

        $ownFiles = $this->createQueryBuilder('own')
            ->select('own.seafile_file_id')
            ->andWhere('own.course = :course')
            ->andWhere('own.under_review = false')
            ->andWhere('own.seafile_file_id IS NOT NULL');

        $migrated = $this->createQueryBuilder('d')
            ->select('IDENTITY(d.category) AS categoryId, COUNT(DISTINCT d.seafile_file_id) AS docCount')
            ->andWhere('d.course IN (:courses)')
            ->andWhere('d.under_review = false')
            ->andWhere('d.seafile_file_id IS NOT NULL')
            ->andWhere('d.seafile_file_id NOT IN (' . $ownFiles->getDQL() . ')')
            ->setParameter('courses', $identicalCourses)
            ->setParameter('course', $course)
            ->groupBy('d.category')
            ->getQuery()
            ->getArrayResult();

        $counts = [];
        foreach ([...$uploads, ...$migrated] as $row) {
            $categoryId = (int) $row['categoryId'];
            $counts[$categoryId] = ($counts[$categoryId] ?? 0) + (int) $row['docCount'];
        }

        return $counts;
    }

    /**
     * Published document totals for a set of courses, as courseId => count.
     *
     * One query for the whole set: the related courses on a course page are counted together,
     * so linking to a predecessor archive costs the same whether there is one or five.
     *
     * @param Course[] $courses
     * @return array<int, int>
     */
    public function countPublishedForCourses(array $courses): array
    {
        if ([] === $courses) {
            return [];
        }

        $rows = $this->createQueryBuilder('d')
            ->select('IDENTITY(d.course) AS courseId, COUNT(d.id) AS docCount')
            ->andWhere('d.course IN (:courses)')
            ->andWhere('d.under_review = :under_review')
            ->setParameter('courses', $courses)
            ->setParameter('under_review', false)
            ->groupBy('d.course')
            ->getQuery()
            ->getArrayResult();

        $counts = [];
        foreach ($rows as $row) {
            $counts[(int) $row['courseId']] = (int) $row['docCount'];
        }

        return $counts;
    }


    /**
     * @return Document[]
     */
    public function findBySearchQuery(string $query, int $limit = 20): array
    {
        $searchTerms = $this->extractSearchTerms($query);

        if (0 === \count($searchTerms)) {
            return [];
        }

        $queryBuilder = $this->createQueryBuilder('d')
            ->andWhere('d.under_review = false');

        foreach ($searchTerms as $key => $term) {
            $queryBuilder
                ->andWhere(
                    '(LOWER(d.name) LIKE :t_' . $key . ' OR LOWER(d.file_name) LIKE :t_' . $key . ')'
                )
                ->setParameter('t_' . $key, '%' . mb_strtolower((string) $term) . '%');
        }

        /** @var Document[] $result */
        $result = $queryBuilder
            ->orderBy('d.updatedAt', 'DESC')
            ->setMaxResults($limit)
            ->getQuery()
            ->getResult();

        return $result;
    }

    /**
     * Transforms the search string into an array of search terms.
     *
     * @return string[]
     */
    private function extractSearchTerms(string $searchQuery): array
    {
        $searchQuery = u($searchQuery)->replaceMatches('/[[:space:]]+/', ' ')->trim();
        $terms = array_unique($searchQuery->split(' '));

        // ignore the search terms that are too short
        return array_filter(
            $terms,
            static function ($term) {
                return 2 <= $term->length();
            }
        );
    }
}
