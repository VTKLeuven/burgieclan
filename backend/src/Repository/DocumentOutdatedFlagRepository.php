<?php

namespace App\Repository;

use App\Entity\Document;
use App\Entity\DocumentOutdatedFlag;
use App\Entity\User;
use Doctrine\Bundle\DoctrineBundle\Repository\ServiceEntityRepository;
use Doctrine\Persistence\ManagerRegistry;

/**
 * @extends ServiceEntityRepository<DocumentOutdatedFlag>
 */
class DocumentOutdatedFlagRepository extends ServiceEntityRepository
{
    public function __construct(ManagerRegistry $registry)
    {
        parent::__construct($registry, DocumentOutdatedFlag::class);
    }

    public function findOneByUserAndDocument(User $user, Document $document): ?DocumentOutdatedFlag
    {
        return $this->findOneBy(['creator' => $user, 'document' => $document]);
    }

    /**
     * Which of these documents have at least DocumentOutdatedFlag::THRESHOLD flags, in one
     * query, so a list of documents can show the red flag without a count per row.
     *
     * @param int[] $documentIds
     * @return array<int, true> keyed by document id
     */
    public function findOutdatedAmong(array $documentIds): array
    {
        if ([] === $documentIds) {
            return [];
        }

        $rows = $this->createQueryBuilder('f')
            ->select('IDENTITY(f.document) AS documentId')
            ->andWhere('f.document IN (:ids)')
            ->groupBy('f.document')
            ->having('COUNT(f.id) >= :threshold')
            ->setParameter('ids', array_values(array_unique($documentIds)))
            ->setParameter('threshold', DocumentOutdatedFlag::THRESHOLD)
            ->getQuery()
            ->getScalarResult();

        $outdated = [];
        foreach ($rows as $row) {
            $outdated[(int) $row['documentId']] = true;
        }

        return $outdated;
    }

    /** Removes every flag on a document; returns how many there were. */
    public function clearForDocument(Document $document): int
    {
        return $this->createQueryBuilder('f')
            ->delete()
            ->andWhere('f.document = :document')
            ->setParameter('document', $document)
            ->getQuery()
            ->execute();
    }
}
