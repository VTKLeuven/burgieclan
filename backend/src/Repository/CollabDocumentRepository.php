<?php

namespace App\Repository;

use App\Entity\CollabDocument;
use DateTimeImmutable;
use Doctrine\Bundle\DoctrineBundle\Repository\ServiceEntityRepository;
use Doctrine\Persistence\ManagerRegistry;

/**
 * @extends ServiceEntityRepository<CollabDocument>
 *
 * @method CollabDocument|null find($id, $lockMode = null, $lockVersion = null)
 * @method CollabDocument|null findOneBy(array $criteria, array $orderBy = null)
 * @method CollabDocument[]    findAll()
 * @method CollabDocument[]    findBy(array $criteria, array $orderBy = null, $limit = null, $offset = null)
 */
class CollabDocumentRepository extends ServiceEntityRepository
{
    public function __construct(ManagerRegistry $registry)
    {
        parent::__construct($registry, CollabDocument::class);
    }

    public function findOneByName(string $name): ?CollabDocument
    {
        return $this->findOneBy(['name' => $name]);
    }

    /**
     * Counts examQuestion nodes directly in Postgres without hydrating the binary Yjs state BLOB
     * or shipping the JSON document to PHP.
     */
    public function countQuestionsByName(string $name): int
    {
        $count = $this->getEntityManager()->getConnection()->fetchOne(
            "SELECT COUNT(*)
             FROM collab_document d,
                  LATERAL json_array_elements(
                      CASE WHEN json_typeof(d.content->'content') = 'array'
                           THEN d.content->'content'
                           ELSE '[]'::json
                      END
                  ) AS elem
             WHERE d.name = :name
               AND elem->>'type' = 'examQuestion'",
            ['name' => $name]
        );

        return (int) $count;
    }

    /**
     * Loads only content + fields (never the multi-MB binary Yjs state BLOB).
     *
     * @return array{content: array<string, mixed>|null, fields: array<string, mixed>|null}|null
     */
    public function findContentAndFieldsByName(string $name): ?array
    {
        /** @var array{content: array<string, mixed>|null, fields: array<string, mixed>|null}|null $row */
        $row = $this->createQueryBuilder('d')
            ->select('d.content, d.fields')
            ->where('d.name = :name')
            ->setParameter('name', $name)
            ->getQuery()
            ->getOneOrNullResult();

        return $row;
    }

    /**
     * Loads only content + fields for multiple documents in one query (never the binary Yjs state
     * BLOB), keyed by document name.
     *
     * @param list<string> $names
     *
     * @return array<string, array{content: array<string, mixed>|null, fields: array<string, mixed>|null}>
     */
    public function findContentAndFieldsByNames(array $names): array
    {
        if ([] === $names) {
            return [];
        }

        /** @var list<array{name: string, content: array<string, mixed>|null, fields: array<string, mixed>|null}> $rows */
        $rows = $this->createQueryBuilder('d')
            ->select('d.name, d.content, d.fields')
            ->where('d.name IN (:names)')
            ->setParameter('names', array_values(array_unique($names)))
            ->getQuery()
            ->getArrayResult();

        $byName = [];
        foreach ($rows as $row) {
            $byName[$row['name']] = [
                'content' => $row['content'],
                'fields' => $row['fields'],
            ];
        }

        return $byName;
    }

    /**
     * Loads the admin detail summary without hydrating the binary Yjs state BLOB.
     *
     * @return array{
     *     id: int,
     *     updatedAt: DateTimeImmutable,
     *     content: array<string, mixed>|null,
     *     fields: array<string, mixed>|null,
     *     pendingContributors: list<int>
     * }|null
     */
    public function findSummaryByName(string $name): ?array
    {
        /**
         * @var array{
         *     id: int,
         *     updatedAt: DateTimeImmutable,
         *     content: array<string, mixed>|null,
         *     fields: array<string, mixed>|null,
         *     pendingContributors: list<int>
         * }|null $row
         */
        $row = $this->createQueryBuilder('d')
            ->select('d.id, d.updatedAt, d.content, d.fields, d.pendingContributors')
            ->where('d.name = :name')
            ->setParameter('name', $name)
            ->getQuery()
            ->getOneOrNullResult();

        return $row;
    }
}
