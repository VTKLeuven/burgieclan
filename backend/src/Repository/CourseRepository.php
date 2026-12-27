<?php

namespace App\Repository;

use App\Entity\Course;
use App\Utils\SearchRank;
use Doctrine\Bundle\DoctrineBundle\Repository\ServiceEntityRepository;
use Doctrine\Persistence\ManagerRegistry;

use function Symfony\Component\String\u;

/**
 * @extends ServiceEntityRepository<Course>
 *
 * @method Course|null find($id, $lockMode = null, $lockVersion = null)
 * @method Course|null findOneBy(array $criteria, array $orderBy = null)
 * @method Course[]    findAll()
 * @method Course[]    findBy(array $criteria, array $orderBy = null, $limit = null, $offset = null)
 */
class CourseRepository extends ServiceEntityRepository
{
    public function __construct(ManagerRegistry $registry)
    {
        parent::__construct($registry, Course::class);
    }

    public function save(Course $entity, bool $flush = false): void
    {
        $this->getEntityManager()->persist($entity);

        if ($flush) {
            $this->getEntityManager()->flush();
        }
    }

    public function remove(Course $entity, bool $flush = false): void
    {
        $this->getEntityManager()->remove($entity);

        if ($flush) {
            $this->getEntityManager()->flush();
        }
    }

    /**
     * The courses matching every term by title (in either language) or code, best match first.
     *
     * @return Course[]
     */
    public function findBySearchQuery(string $query, int $limit = 20): array
    {
        $searchTerms = $this->extractSearchTerms($query);

        if (0 === \count($searchTerms)) {
            return [];
        }

        $queryBuilder = $this->createQueryBuilder('c')
            ->select('c.id, c.name, c.nameNl, c.nameEn, c.code');
        foreach ($searchTerms as $key => $term) {
            $parameter = 't_' . $key;
            $queryBuilder
                ->andWhere(
                    '(LOWER(c.name) LIKE :' . $parameter
                    . ' OR LOWER(c.nameNl) LIKE :' . $parameter
                    . ' OR LOWER(c.nameEn) LIKE :' . $parameter
                    . ' OR LOWER(c.code) LIKE :' . $parameter . ')'
                )
                ->setParameter($parameter, '%' . addcslashes(mb_strtolower((string) $term), '%_\\') . '%');
        }

        // Ranked before the limit, or the best match could be cut off for its place in the alphabet.
        $normalizedQuery = SearchRank::normalize($query);
        $ranked = [];
        foreach ($queryBuilder->getQuery()->getArrayResult() as $row) {
            $rank = self::rank($normalizedQuery, $row);
            if (null !== $rank) {
                $ranked[] = [$rank, SearchRank::normalize((string) $row['name']), (int) $row['id']];
            }
        }
        usort(
            $ranked,
            static fn (array $a, array $b): int => $a[0] <=> $b[0] ?: strnatcmp($a[1], $b[1]) ?: $a[2] <=> $b[2]
        );
        $ids = array_column(array_slice($ranked, 0, $limit), 2);

        $courses = [];
        foreach ($this->findBy(['id' => $ids]) as $course) {
            $courses[(int) $course->getId()] = $course;
        }

        return array_values(array_filter(array_map(static fn (int $id): ?Course => $courses[$id] ?? null, $ids)));
    }

    /**
     * Every course, by title, with empty fields left out to keep the list small.
     *
     * @return list<array<string, mixed>>
     */
    public function findIndex(): array
    {
        $rows = $this->createQueryBuilder('c')
            ->select('c.id, c.code, c.name, c.nameNl, c.nameEn, c.language, c.parts')
            ->orderBy('c.name', 'ASC')
            ->addOrderBy('c.id', 'ASC')
            ->getQuery()
            ->getArrayResult();

        return array_map(
            static fn (array $row): array => array_filter($row, static fn (mixed $value): bool => null !== $value && '' !== $value && [] !== $value),
            $rows
        );
    }

    /**
     * @param array<string, mixed> $row
     */
    private static function rank(string $query, array $row): ?float
    {
        $code = SearchRank::normalize((string) $row['code']);
        $name = SearchRank::normalize((string) $row['name']);
        $translations = [
            SearchRank::normalize((string) $row['nameNl']),
            SearchRank::normalize((string) $row['nameEn']),
        ];

        $ranks = [SearchRank::of($query, $code), SearchRank::of($query, $name)];
        foreach ($translations as $title) {
            $rank = SearchRank::of($query, $title);
            // The course's own title, the one that is shown, wins over the same match in a translation.
            $ranks[] = null === $rank ? null : $rank + 0.5;
        }
        // Terms spread over the title and the code: "wiskunde H01".
        $everything = SearchRank::of($query, implode(' ', [$name, ...$translations, $code]));
        $ranks[] = null === $everything ? null : 5;
        $ranks = array_filter($ranks, static fn (int|float|null $rank): bool => null !== $rank);

        return [] === $ranks ? null : (float) min($ranks);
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
