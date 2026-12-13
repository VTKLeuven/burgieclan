<?php

namespace App\Repository;

use App\Entity\CollabDocument;
use App\Entity\CollabDocumentRevision;
use DateTimeImmutable;
use Doctrine\Bundle\DoctrineBundle\Repository\ServiceEntityRepository;
use Doctrine\Persistence\ManagerRegistry;

/**
 * @extends ServiceEntityRepository<CollabDocumentRevision>
 */
class CollabDocumentRevisionRepository extends ServiceEntityRepository
{
    public const ADMIN_LIMIT = 50;

    public function __construct(ManagerRegistry $registry)
    {
        parent::__construct($registry, CollabDocumentRevision::class);
    }

    public function findLatest(CollabDocument $document): ?CollabDocumentRevision
    {
        return $this->findOneBy(['document' => $document], ['createdAt' => 'DESC', 'id' => 'DESC']);
    }

    /**
     * Newest first.
     *
     * @return CollabDocumentRevision[]
     */
    public function findForDocument(CollabDocument $document, int $limit = 200): array
    {
        return $this->findBy(['document' => $document], ['createdAt' => 'DESC', 'id' => 'DESC'], $limit);
    }

    /**
     * Lightweight revision rows for the admin detail page: omits the binary Yjs `state` BLOB so
     * loading history never exhausts PHP's memory limit.
     *
     * @return list<array{
     *     id: int,
     *     createdAt: DateTimeImmutable,
     *     note: string|null,
     *     content: array<string, mixed>|null,
     *     fields: array<string, mixed>|null,
     *     contributors: list<int>
     * }>
     */
    public function findSummariesForDocument(int $documentId, int $limit = self::ADMIN_LIMIT): array
    {
        /**
         * @var list<array{
         *     id: int,
         *     createdAt: DateTimeImmutable,
         *     note: string|null,
         *     content: array<string, mixed>|null,
         *     fields: array<string, mixed>|null,
         *     contributors: list<int>
         * }> $rows
         */
        $rows = $this->createQueryBuilder('r')
            ->select('r.id, r.createdAt, r.note, r.content, r.fields, r.contributors')
            ->where('IDENTITY(r.document) = :documentId')
            ->setParameter('documentId', $documentId)
            ->orderBy('r.createdAt', 'DESC')
            ->addOrderBy('r.id', 'DESC')
            ->setMaxResults($limit)
            ->getQuery()
            ->getArrayResult();

        return $rows;
    }

    public function countForDocument(int $documentId): int
    {
        return (int) $this->createQueryBuilder('r')
            ->select('COUNT(r.id)')
            ->where('IDENTITY(r.document) = :documentId')
            ->setParameter('documentId', $documentId)
            ->getQuery()
            ->getSingleScalarResult();
    }

    /**
     * Prunes automatic (note-less) snapshots beyond the newest `$keep` so active exams cannot
     * accumulate unbounded multi-MB BYTEA history. Manual/pre-restore snapshots are kept.
     */
    public function pruneAutomaticRevisions(CollabDocument $document, int $keep = 100): int
    {
        $documentId = $document->getId();
        if (null === $documentId) {
            return 0;
        }

        return (int) $this->getEntityManager()->getConnection()->executeStatement(
            'DELETE FROM collab_document_revision
             WHERE id IN (
                 SELECT id FROM collab_document_revision
                 WHERE document_id = :documentId AND note IS NULL
                 ORDER BY created_at DESC, id DESC
                 OFFSET :keep
             )',
            ['documentId' => $documentId, 'keep' => $keep]
        );
    }

    /**
     * @return list<int>
     */
    public function findIdsForDocument(CollabDocument $document): array
    {
        /** @var list<int> $ids */
        $ids = $this->createQueryBuilder('r')
            ->select('r.id')
            ->where('r.document = :document')
            ->setParameter('document', $document)
            ->getQuery()
            ->getSingleColumnResult();

        return array_map('intval', $ids);
    }
}
