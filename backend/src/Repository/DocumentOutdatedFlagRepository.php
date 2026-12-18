<?php

namespace App\Repository;

use App\Constants\OutdatedReason;
use App\Entity\Document;
use App\Entity\DocumentOutdatedFlag;
use App\Entity\User;
use DateTimeImmutable;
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
     * Inserts or updates a user's flag atomically via Postgres ON CONFLICT, so concurrent
     * double-clicks never hit a UniqueConstraintViolationException and close the EntityManager.
     */
    public function upsert(User $user, Document $document, OutdatedReason $reason, ?string $note): void
    {
        $now = (new DateTimeImmutable('now'))->format('Y-m-d H:i:s');

        $this->getEntityManager()->getConnection()->executeStatement(
            'INSERT INTO document_outdated_flag (creator_id, document_id, reason, note, created_at, updated_at)
             VALUES (:creatorId, :documentId, :reason, :note, :now, :now)
             ON CONFLICT (creator_id, document_id) DO UPDATE
                 SET reason = EXCLUDED.reason,
                     note = EXCLUDED.note,
                     updated_at = EXCLUDED.updated_at',
            [
                'creatorId' => $user->getId(),
                'documentId' => $document->getId(),
                'reason' => $reason->value,
                'note' => $note,
                'now' => $now,
            ]
        );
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
