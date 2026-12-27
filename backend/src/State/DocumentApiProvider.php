<?php

namespace App\State;

use ApiPlatform\Doctrine\Orm\Paginator;
use ApiPlatform\Doctrine\Orm\State\CollectionProvider;
use ApiPlatform\Doctrine\Orm\State\ItemProvider;
use ApiPlatform\Metadata\CollectionOperationInterface;
use ApiPlatform\Metadata\Get;
use ApiPlatform\Metadata\Operation;
use ApiPlatform\State\Pagination\TraversablePaginator;
use ApiPlatform\State\ProviderInterface;
use App\ApiResource\DocumentApi;
use App\Constants\MappingContext;
use App\Entity\Document;
use App\Entity\DocumentCategory;
use App\Entity\User;
use App\Repository\DocumentOutdatedFlagRepository;
use App\Security\Voter\DocumentFileVoter;
use Symfony\Bundle\SecurityBundle\Security;
use Symfony\Component\DependencyInjection\Attribute\Autowire;
use Symfony\Component\Mime\MimeTypes;
use Symfonycasts\MicroMapper\MicroMapperInterface;
use Vich\UploaderBundle\Storage\StorageInterface;

class DocumentApiProvider implements ProviderInterface
{
    private MimeTypes $mimeTypes;

    public function __construct(
        #[Autowire(service: ItemProvider::class)] private readonly ProviderInterface $itemProvider,
        #[Autowire(service: CollectionProvider::class)] private readonly ProviderInterface $collectionProvider,
        private readonly MicroMapperInterface $microMapper,
        private readonly StorageInterface $storage,
        private readonly Security $security,
        private readonly DocumentOutdatedFlagRepository $outdatedFlags,
    ) {
        $this->mimeTypes = new MimeTypes();
    }

    public function provide(Operation $operation, array $uriVariables = [], array $context = []): object|array|null
    {
        $request = $context['request'] ?? null;
        $lang = $request?->query->get('lang') ?? DocumentCategory::$DEFAULT_LANGUAGE;
        $includeFileMetadata = null === $request
            || $request->query->getBoolean('includeFileMetadata', true);
        $mapperContext = [
            'lang' => $lang,
            MappingContext::INCLUDE_FILE_METADATA => $includeFileMetadata,
        ];
        if ($operation instanceof CollectionOperationInterface) {
            // Get the current user
            $currentUser = $this->security->getUser();
            $context['filters'] = $context['filters'] ?? [];

            // Add custom filter parameter to use App\Doctrine\Orm\Extension\DocumentUnderReviewExtension
            if ($currentUser) {
                $context['filters']['_under_review_filter'] = [
                    'currentUserId' => $currentUser
                ];
            }

            // Add custom filter parameter to use App\Doctrine\Orm\Extension\AnonymousCreatorFilterExtension
            if (isset($context['filters']['creator.fullName'])) {
                $context['filters']['_anonymous_creator_filter'] = [
                    'value' => $context['filters']['creator.fullName']
                ];
                unset($context['filters']['creator.fullName']);
            }

            // Add a custom sort parameter to use App\Doctrine\Orm\Extension\AnonymousCreatorSortExtension
            if (isset($context['filters']['order']['creator.fullName'])) {
                // We need to handle this sorting specially to protect anonymous documents
                // Remove the original sort parameter
                $direction = $context['filters']['order']['creator.fullName'];
                unset($context['filters']['order']['creator.fullName']);

                $context['filters']['_anonymous_creator_sort'] = [
                    'direction' => $direction
                ];
            }


            // Rename createdAt and updatedAt to createDate and updateDate
            // DocumentApi has the fields createdAt and updatedAt,
            // but Document has them as createDate and updateDate (from Node).
            // The sorting happens in the database, so we need to rename them here.
            if (isset($context['filters']['order'])) { // Sorting
                if (isset($context['filters']['order']['createdAt'])) {
                    $context['filters']['order']['createDate'] = $context['filters']['order']['createdAt'];
                    unset($context['filters']['order']['createdAt']);
                }
                if (isset($context['filters']['order']['updatedAt'])) {
                    $context['filters']['order']['updateDate'] = $context['filters']['order']['updatedAt'];
                    unset($context['filters']['order']['updatedAt']);
                }
            }
            if (isset($context['filters']['createdAt'])) { // Filtering
                // Rename createdAt to createDate
                $context['filters']['createDate'] = $context['filters']['createdAt'];
                unset($context['filters']['createdAt']);
            }
            if (isset($context['filters']['updatedAt'])) {
                // Rename updatedAt to updateDate
                $context['filters']['updateDate'] = $context['filters']['updatedAt'];
                unset($context['filters']['updatedAt']);
            }

            $paginator = $this->collectionProvider->provide($operation, $uriVariables, $context);

            // If it's an Paginator
            if ($paginator instanceof Paginator) {
                // Process each document while maintaining pagination
                $documents = iterator_to_array($paginator, false);
                $outdated = $this->outdatedAmong($documents);
                $processedItems = [];
                foreach ($documents as $document) {
                    $processedItems[] = $this->processDocument($document, $mapperContext, $outdated);
                }

                // Create a custom TraversablePaginator with our processed items
                return new TraversablePaginator(
                    new \ArrayIterator($processedItems),
                    $paginator->getCurrentPage(),
                    $paginator->getItemsPerPage(),
                    $paginator->getTotalItems()
                );
            }

            // For non-paginated results (should not happen, but just in case)
            $documents = iterator_to_array($paginator, false);
            $outdated = $this->outdatedAmong($documents);

            return array_map(
                fn($document) => $this->processDocument($document, $mapperContext, $outdated),
                $documents
            );
        }

        if ($operation instanceof Get) {
            $document = $this->itemProvider->provide($operation, $uriVariables, $context);
            if (!$document) {
                return null;
            }
            if (
                null !== $request
                && $request->isMethod('GET')
                && DocumentApi::class === $request->attributes->get('_api_resource_class')
                && !$this->security->isGranted(DocumentFileVoter::VIEW_FILE, $document)
            ) {
                return null;
            }
            return $this->processDocument($document, $mapperContext, $this->outdatedAmong([$document]));
        }

        return $this->itemProvider->provide($operation, $uriVariables, $context);
    }

    /**
     * @param Document[] $documents
     * @return array<int, true> the ids of the ones flagged as outdated, in one query
     */
    private function outdatedAmong(array $documents): array
    {
        return $this->outdatedFlags->findOutdatedAmong(
            array_map(static fn(Document $document): int => (int) $document->getId(), $documents)
        );
    }

    /**
     * Returns DocumentApi object with author removed if document is anonymous
     *
     * @param array<int, true> $outdated from outdatedAmong()
     */
    private function processDocument(Document $document, array $mapperContext, array $outdated = [])
    {
        $documentApi = $this->microMapper->map($document, DocumentApi::class, $mapperContext);
        $documentApi->outdated = isset($outdated[$document->getId()]);

        // Answered before the creator is stripped below, and kept in step with
        // App\Security\Voter\DocumentVoter: only the uploader, and only while the document is
        // still waiting on moderation.
        $currentUser = $this->security->getUser();
        $documentApi->canDelete = $currentUser instanceof User
            && $document->isUnderReview()
            && $document->getCreator()->getId() === $currentUser->getId();

        if ($document->isAnonymous()) {
            $documentApi->creator = null; // Remove author in GET-requests if document is anonymous
        }

        // A column of the row itself, so every list has it: a download button says how much it is.
        $documentApi->fileSize = $document->getFileSize();

        // Collection screens only need the document's descriptive fields. Resolving and MIME-sniffing
        // every file is deferred until a user opens or downloads that document.
        if (!($mapperContext[MappingContext::INCLUDE_FILE_METADATA] ?? true)) {
            return $documentApi;
        }

        if ($document->getFileName()) {
            $filename = $document->getFileName();
            $documentApi->filename = $filename;

            $mimeType = null;
            try {
                $filePath = $this->storage->resolvePath($document, 'file');
                if ($filePath && file_exists($filePath)) {
                    $mimeType = $this->mimeTypes->guessMimeType($filePath);
                }
            } catch (\Throwable $e) {
                // If path resolution or guessMimeType fails (e.g. remote Flysystem storage), fallback below
            }

            if (!$mimeType || $mimeType === 'application/octet-stream') {
                $ext = pathinfo($filename, PATHINFO_EXTENSION);
                if ($ext) {
                    $guessedTypes = $this->mimeTypes->getMimeTypes($ext);
                    $mimeType = $guessedTypes[0] ?? null;
                }
            }

            $documentApi->mimetype = $mimeType ?: 'application/octet-stream';
        }

        return $documentApi;
    }
}
