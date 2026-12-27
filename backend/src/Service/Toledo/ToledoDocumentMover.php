<?php

namespace App\Service\Toledo;

use App\Entity\Document;
use App\Entity\ToledoItem;
use App\Repository\DocumentRepository;
use DateTimeImmutable;
use Doctrine\ORM\EntityManagerInterface;
use League\Flysystem\FilesystemException;
use Psr\Log\LoggerInterface;
use Throwable;

/**
 * Moves regular documents to the Toledo tab: the file, name, course and upload date go along; the
 * uploader, tags, comments and votes do not, since everything there is anonymous. Documents that
 * were approved count as reviewed there too.
 */
class ToledoDocumentMover
{
    public function __construct(
        private readonly EntityManagerInterface $entityManager,
        private readonly DocumentRepository $documents,
        private readonly ToledoFileStore $store,
        private readonly ToledoDuplicates $duplicates,
        private readonly LoggerInterface $logger,
    ) {}

    /**
     * @param iterable<Document> $documents
     *
     * @return array{moved: int, failed: list<string>} how many moved, and the names of those that could not
     */
    public function move(iterable $documents): array
    {
        $copied = [];
        $failed = [];
        foreach ($documents as $document) {
            $fileName = $document->getFileName();
            // Deleting a document deletes its file, which files migrated from the old archive can
            // share between courses: moving one would break the other.
            if (null === $fileName || $this->documents->isFileSharedWithOtherDocument($fileName, $document->getId())) {
                $failed[] = $document->getName();
                continue;
            }

            $item = ToledoItem::file(
                $document->getCourse(),
                $document->getName(),
                pathinfo($fileName, PATHINFO_EXTENSION),
                $document->getFileSize(),
                createdAt: $document->getCreatedAt(),
            );
            // A moderator let it out of review on the regular site; who it was is not stored there.
            if (!$document->isUnderReview()) {
                $item->markReviewed(null, new DateTimeImmutable());
            }
            try {
                $this->store->copyDocument($fileName, $item);
            } catch (FilesystemException $exception) {
                $this->logger->error(
                    'Could not move document {id} to Toledo: {message}',
                    ['id' => $document->getId(), 'message' => $exception->getMessage()]
                );
                $failed[] = $document->getName();
                continue;
            }

            $copied[] = (string) $item->getFileName();
            $this->entityManager->persist($item);
            // Takes the original file along, once the flush has gone through.
            $this->entityManager->remove($document);
        }

        try {
            $this->entityManager->flush();
        } catch (Throwable $exception) {
            // The original files are deleted after the commit, and an error there comes out of the
            // flush as well. The documents are gone by then, so the copies are all that is left.
            if (!$this->isSaved($copied)) {
                array_walk($copied, $this->store->delete(...));
                throw $exception;
            }
            $this->logger->error(
                'Documents moved to Toledo, but not all their original files were deleted: {message}',
                ['message' => $exception->getMessage(), 'exception' => $exception]
            );
        }

        // The tab may have had some of them already.
        $this->duplicates->drop();

        return ['moved' => count($copied), 'failed' => $failed];
    }

    /**
     * Whether the flush was committed: it saves all of the items or none. Asked of the database,
     * and when that does not answer either, its exception leaves the copies in place.
     *
     * @param list<string> $fileNames
     */
    private function isSaved(array $fileNames): bool
    {
        return [] !== $fileNames && false !== $this->entityManager->getConnection()->fetchOne(
            'SELECT 1 FROM toledo_item WHERE file_name = :fileName',
            ['fileName' => $fileNames[0]]
        );
    }
}
