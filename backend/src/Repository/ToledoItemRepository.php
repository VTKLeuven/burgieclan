<?php

namespace App\Repository;

use App\Entity\Course;
use App\Entity\ToledoItem;
use Doctrine\Bundle\DoctrineBundle\Repository\ServiceEntityRepository;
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
}
