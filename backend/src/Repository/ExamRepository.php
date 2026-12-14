<?php

namespace App\Repository;

use App\Constants\ExamPeriod;
use App\Entity\Course;
use App\Entity\Exam;
use DateTimeImmutable;
use Doctrine\Bundle\DoctrineBundle\Repository\ServiceEntityRepository;
use Doctrine\Persistence\ManagerRegistry;

/**
 * @extends ServiceEntityRepository<Exam>
 *
 * @method Exam|null find($id, $lockMode = null, $lockVersion = null)
 * @method Exam|null findOneBy(array $criteria, array $orderBy = null)
 * @method Exam[]    findAll()
 * @method Exam[]    findBy(array $criteria, array $orderBy = null, $limit = null, $offset = null)
 */
class ExamRepository extends ServiceEntityRepository
{
    public function __construct(ManagerRegistry $registry)
    {
        parent::__construct($registry, Exam::class);
    }

    public function findOneFor(Course $course, string $academicYear, ExamPeriod $period): ?Exam
    {
        return $this->findOneBy(['course' => $course, 'academicYear' => $academicYear, 'period' => $period]);
    }

    public function findByDocumentName(string $name): ?Exam
    {
        $id = Exam::idFromDocumentName($name);

        return null === $id ? null : $this->find($id);
    }

    /**
     * The reconstructions that started as a copy of this one, oldest first.
     *
     * @return Exam[]
     */
    public function findCopiesOf(Exam $exam): array
    {
        return $this->findBy(['copiedFrom' => $exam], ['id' => 'ASC']);
    }

    /**
     * Document names ("exam-{id}") of every reconstruction belonging to a course.
     *
     * @return list<string>
     */
    public function documentNamesForCourse(Course $course): array
    {
        $ids = $this->createQueryBuilder('e')
            ->select('e.id')
            ->where('e.course = :course')
            ->setParameter('course', $course)
            ->getQuery()
            ->getSingleColumnResult();

        return array_map(
            static fn(mixed $id): string => Exam::DOCUMENT_PREFIX . (int) $id,
            $ids
        );
    }

    /**
     * Reconstructions for a course (optionally filtered to a list of exam IDs), newest first
     * (academic year DESC, august > june > january, id DESC), eagerly loading `copiedFrom` so
     * callers avoid N+1 queries.
     *
     * @param list<int>|null $ids
     *
     * @return list<Exam>
     */
    public function findForCourse(Course $course, ?array $ids = null): array
    {
        if ([] === $ids) {
            return [];
        }

        $qb = $this->createQueryBuilder('e')
            ->addSelect('c')
            ->leftJoin('e.copiedFrom', 'c')
            ->addSelect(
                'CASE WHEN e.period = :august THEN 3'
                . ' WHEN e.period = :june THEN 2'
                . ' WHEN e.period = :january THEN 1'
                . ' ELSE 0 END AS HIDDEN periodOrder'
            )
            ->where('e.course = :course')
            ->setParameter('course', $course)
            ->setParameter('august', ExamPeriod::AUGUST)
            ->setParameter('june', ExamPeriod::JUNE)
            ->setParameter('january', ExamPeriod::JANUARY)
            ->orderBy('e.academicYear', 'DESC')
            ->addOrderBy('periodOrder', 'DESC')
            ->addOrderBy('e.id', 'DESC');

        if (null !== $ids) {
            $qb->andWhere('e.id IN (:ids)')
                ->setParameter('ids', $ids);
        }

        /** @var list<Exam> $result */
        $result = $qb->getQuery()->getResult();

        return $result;
    }

    /**
     * Exam reconstruction totals for a set of courses, as courseId => count, in one query.
     *
     * @param Course[] $courses
     *
     * @return array<int, int>
     */
    public function countForCourses(array $courses): array
    {
        if ([] === $courses) {
            return [];
        }

        $rows = $this->createQueryBuilder('e')
            ->select('IDENTITY(e.course) AS courseId, COUNT(e.id) AS examCount')
            ->andWhere('e.course IN (:courses)')
            ->setParameter('courses', $courses)
            ->groupBy('e.course')
            ->getQuery()
            ->getArrayResult();

        $counts = [];
        foreach ($rows as $row) {
            $counts[(int) $row['courseId']] = (int) $row['examCount'];
        }

        return $counts;
    }

    /**
     * Document names ("exam-{id}") of reconstructions that are still open for live editing.
     *
     * @return list<string>
     */
    public function findEditableDocumentNames(?DateTimeImmutable $now = null): array
    {
        $ids = $this->createQueryBuilder('e')
            ->select('e.id')
            ->where('e.editableUntil > :now')
            ->setParameter('now', $now ?? new DateTimeImmutable())
            ->getQuery()
            ->getSingleColumnResult();

        return array_map(
            static fn(mixed $id): string => Exam::DOCUMENT_PREFIX . (int) $id,
            $ids
        );
    }
}
