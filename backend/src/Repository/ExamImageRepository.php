<?php

namespace App\Repository;

use App\Entity\Course;
use App\Entity\Exam;
use App\Entity\ExamImage;
use DateTimeImmutable;
use Doctrine\Bundle\DoctrineBundle\Repository\ServiceEntityRepository;
use Doctrine\Persistence\ManagerRegistry;

/**
 * @extends ServiceEntityRepository<ExamImage>
 */
class ExamImageRepository extends ServiceEntityRepository
{
    public function __construct(ManagerRegistry $registry)
    {
        parent::__construct($registry, ExamImage::class);
    }

    public function findOneByUuid(string $uuid): ?ExamImage
    {
        // Postgres would reject a malformed value for the uuid column outright.
        if (!ExamImage::isValidUuid($uuid)) {
            return null;
        }

        return $this->findOneBy(['uuid' => $uuid]);
    }

    /**
     * Non-removed images uploaded to this exam; moderator-removed ones no longer count against
     * ExamImage::MAX_PER_EXAM.
     */
    public function countForExam(Exam $exam): int
    {
        return $this->count(['exam' => $exam, 'removedAt' => null]);
    }

    /**
     * The exam itself and any earlier reconstruction(s) it started as a copy of.
     *
     * @return list<Exam>
     */
    public function examChain(Exam $exam): array
    {
        $chain = [];
        $seen = [];
        for ($current = $exam; null !== $current; $current = $current->getCopiedFrom()) {
            $id = $current->getId();
            if (null !== $id && isset($seen[$id])) {
                break;
            }
            if (null !== $id) {
                $seen[$id] = true;
            }
            $chain[] = $current;
        }

        return $chain;
    }

    /**
     * Newest first, removed ones included, along with images from any exam it was copied from.
     * Eagerly loads uploader and exam to avoid N+1 queries on admin detail pages.
     *
     * @return ExamImage[]
     */
    public function findForExam(Exam $exam): array
    {
        /** @var ExamImage[] $result */
        $result = $this->createQueryBuilder('i')
            ->addSelect('u', 'e')
            ->join('i.exam', 'e')
            ->leftJoin('i.uploader', 'u')
            ->where('i.exam IN (:exams)')
            ->setParameter('exams', $this->examChain($exam))
            ->orderBy('i.createdAt', 'DESC')
            ->addOrderBy('i.id', 'DESC')
            ->getQuery()
            ->getResult();

        return $result;
    }

    /**
     * Images shown on /admin/exam/{id}: everything uploaded to this exam or its copiedFrom chain,
     * plus any image from another exam of the same course that is actively referenced in this
     * exam's document (so cross-exam pasted images can always be moderated here).
     *
     * @param list<string> $referencedUuids
     *
     * @return ExamImage[]
     */
    public function findForAdmin(Exam $exam, array $referencedUuids): array
    {
        $uuids = array_values(array_filter($referencedUuids, ExamImage::isValidUuid(...)));
        $chain = $this->examChain($exam);

        $qb = $this->createQueryBuilder('i')
            ->addSelect('u', 'e')
            ->join('i.exam', 'e')
            ->leftJoin('i.uploader', 'u')
            ->orderBy('i.createdAt', 'DESC')
            ->addOrderBy('i.id', 'DESC');

        if ([] === $uuids) {
            $qb->where('i.exam IN (:exams)')
                ->setParameter('exams', $chain);
        } else {
            $qb->where('i.exam IN (:exams) OR (e.course = :course AND i.uuid IN (:uuids))')
                ->setParameter('exams', $chain)
                ->setParameter('course', $exam->getCourse())
                ->setParameter('uuids', $uuids);
        }

        /** @var ExamImage[] $result */
        $result = $qb->getQuery()->getResult();

        return $result;
    }

    /**
     * Images a viewer of $exam may receive links for: any image belonging to the same course
     * whose UUID is currently referenced in the stored document (so copy-pasting between exams of
     * the same course works), plus images uploaded to $exam since $recentSince (covering the
     * collab server's store debounce before the UUID reaches the stored document).
     *
     * Older images deleted from the document stay in the database for moderator rollback, without
     * exposing signed links to viewers.
     *
     * @param list<string> $referencedUuids
     *
     * @return ExamImage[]
     */
    public function findVisibleForExam(Exam $exam, array $referencedUuids, DateTimeImmutable $recentSince): array
    {
        $uuids = array_values(array_filter($referencedUuids, ExamImage::isValidUuid(...)));

        $queryBuilder = $this->createQueryBuilder('i')
            ->join('i.exam', 'e')
            ->orderBy('i.createdAt', 'DESC')
            ->addOrderBy('i.id', 'DESC');

        if ([] === $uuids) {
            $queryBuilder
                ->where('i.exam = :exam AND i.createdAt >= :recentSince')
                ->setParameter('exam', $exam)
                ->setParameter('recentSince', $recentSince);
        } else {
            $queryBuilder
                ->where(
                    '(e.course = :course AND i.uuid IN (:uuids))'
                    . ' OR (i.exam = :exam AND i.createdAt >= :recentSince)'
                )
                ->setParameter('course', $exam->getCourse())
                ->setParameter('uuids', $uuids)
                ->setParameter('exam', $exam)
                ->setParameter('recentSince', $recentSince);
        }

        /** @var ExamImage[] $result */
        $result = $queryBuilder->getQuery()->getResult();

        return $result;
    }

    /**
     * Images a viewer of a course's exam bundle may receive links for: only images belonging to
     * $course whose UUID is referenced in one of the loaded documents.
     *
     * @param list<string> $referencedUuids
     *
     * @return ExamImage[]
     */
    public function findVisibleForCourse(Course $course, array $referencedUuids): array
    {
        $uuids = array_values(array_unique(array_filter($referencedUuids, ExamImage::isValidUuid(...))));
        if ([] === $uuids) {
            return [];
        }

        /** @var ExamImage[] $result */
        $result = $this->createQueryBuilder('i')
            ->join('i.exam', 'e')
            ->where('e.course = :course')
            ->andWhere('i.uuid IN (:uuids)')
            ->setParameter('course', $course)
            ->setParameter('uuids', $uuids)
            ->orderBy('i.createdAt', 'DESC')
            ->addOrderBy('i.id', 'DESC')
            ->getQuery()
            ->getResult();

        return $result;
    }

    /**
     * @return list<string>
     */
    public function fileNamesForExam(Exam $exam): array
    {
        return $this->createQueryBuilder('i')
            ->select('i.fileName')
            ->where('i.exam = :exam')
            ->setParameter('exam', $exam)
            ->getQuery()
            ->getSingleColumnResult();
    }

    /**
     * The files of every exam of a course.
     *
     * @return list<string>
     */
    public function fileNamesForCourse(Course $course): array
    {
        return $this->createQueryBuilder('i')
            ->select('i.fileName')
            ->join('i.exam', 'e')
            ->where('e.course = :course')
            ->setParameter('course', $course)
            ->getQuery()
            ->getSingleColumnResult();
    }
}
