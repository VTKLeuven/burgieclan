<?php

namespace App\Repository;

use App\Constants\DocumentAnalysisDisposition;
use App\Constants\DocumentOerStatus;
use App\Entity\Document;
use App\Entity\DocumentAnalysis;
use Doctrine\Bundle\DoctrineBundle\Repository\ServiceEntityRepository;
use Doctrine\Persistence\ManagerRegistry;

/**
 * @extends ServiceEntityRepository<DocumentAnalysis>
 */
class DocumentAnalysisRepository extends ServiceEntityRepository
{
    public function __construct(ManagerRegistry $registry)
    {
        parent::__construct($registry, DocumentAnalysis::class);
    }

    /**
     * Most recent analysis for the document's currently stored file, or null if none exists yet.
     */
    public function findLatestForDocument(Document $document): ?DocumentAnalysis
    {
        $fileName = $document->getFileName();
        if (null === $fileName || null === $document->getId()) {
            return null;
        }

        return $this->createQueryBuilder('a')
            ->andWhere('a.document = :document')
            ->andWhere('a.file_name = :fileName')
            ->setParameter('document', $document)
            ->setParameter('fileName', $fileName)
            ->orderBy('a.id', 'DESC')
            ->setMaxResults(1)
            ->getQuery()
            ->getOneOrNullResult();
    }

    /**
     * Completed analysis for the exact same stored file and rubric version, so migrated Seafile
     * twins sharing one file never pay Kenny's GPU cost twice.
     */
    public function findReusableByFileName(string $fileName, string $rubricVersion): ?DocumentAnalysis
    {
        return $this->createQueryBuilder('a')
            ->andWhere('a.file_name = :fileName')
            ->andWhere('a.rubric_version = :rubricVersion')
            ->andWhere('a.status IN (:statuses)')
            ->setParameter('fileName', $fileName)
            ->setParameter('rubricVersion', $rubricVersion)
            ->setParameter('statuses', [DocumentOerStatus::CLEAN, DocumentOerStatus::FLAGGED])
            ->orderBy('a.id', 'DESC')
            ->setMaxResults(1)
            ->getQuery()
            ->getOneOrNullResult();
    }

    /**
     * Pending (under_review) documents currently flagged by Kenny whose latest analysis has not
     * been dismissed by a moderator, for the admin sidebar badge.
     */
    public function countPendingFlagged(): int
    {
        $count = $this->getEntityManager()->getConnection()->fetchOne(
            'SELECT COUNT(*)
             FROM document d
             WHERE d.under_review = TRUE
               AND d.oer_status = :flagged
               AND COALESCE(
                   (SELECT a.moderator_disposition
                    FROM document_analysis a
                    WHERE a.document_id = d.id AND a.file_name = d.file_name
                    ORDER BY a.id DESC
                    LIMIT 1),
                   \'\'
               ) <> :dismissed',
            [
                'flagged' => DocumentOerStatus::FLAGGED->value,
                'dismissed' => DocumentAnalysisDisposition::DISMISSED->value,
            ]
        );

        return (int) $count;
    }
}
