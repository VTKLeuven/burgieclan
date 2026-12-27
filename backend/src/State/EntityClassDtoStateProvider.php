<?php

namespace App\State;

use ApiPlatform\Doctrine\Orm\Paginator;
use ApiPlatform\Doctrine\Orm\State\CollectionProvider;
use ApiPlatform\Doctrine\Orm\State\ItemProvider;
use ApiPlatform\Metadata\CollectionOperationInterface;
use ApiPlatform\Metadata\Operation;
use ApiPlatform\State\Pagination\TraversablePaginator;
use ApiPlatform\State\ProviderInterface;
use App\ApiResource\CourseApi;
use App\Constants\MappingContext;
use App\Repository\DocumentRepository;
use ArrayIterator;
use Symfony\Component\DependencyInjection\Attribute\Autowire;
use Symfony\Component\HttpFoundation\RequestStack;
use Symfonycasts\MicroMapper\MicroMapperInterface;

class EntityClassDtoStateProvider implements ProviderInterface
{
    public function __construct(
        #[Autowire(service: CollectionProvider::class)] private readonly ProviderInterface $collectionProvider,
        #[Autowire(service: ItemProvider::class)] private readonly ProviderInterface $itemProvider,
        private readonly MicroMapperInterface $microMapper,
        private readonly RequestStack $requestStack,
        private readonly DocumentRepository $documentRepository,
    ) {}

    public function provide(Operation $operation, array $uriVariables = [], array $context = []): object|array|null
    {
        $resourceClass = $operation->getClass();
        if ($operation instanceof CollectionOperationInterface) {
            $request = $this->requestStack->getCurrentRequest();
            $disablePagination = $request && $request->query->has('pagination') &&
                ($request->query->get('pagination') === 'false'
                    || $request->query->get('pagination') === '0');

            $entities = $this->collectionProvider->provide($operation, $uriVariables, $context);

            $downloadSizes = $this->downloadSizes($operation);
            $dtos = [];
            foreach ($entities as $entity) {
                $dtos[] = $this->mapEntityToDto($entity, $resourceClass, $operation, true, $downloadSizes);
            }

            // If pagination is disabled, return the raw array of DTOs
            if ($disablePagination) {
                return $dtos;
            }

            assert($entities instanceof Paginator);

            // Otherwise return a paginated result
            return new TraversablePaginator(
                new ArrayIterator($dtos),
                $entities->getCurrentPage(),
                $entities->getItemsPerPage(),
                $entities->getTotalItems()
            );
        }

        $entity = $this->itemProvider->provide($operation, $uriVariables, $context);

        if (!$entity) {
            return null;
        }

        return $this->mapEntityToDto($entity, $resourceClass, $operation, false, $this->downloadSizes($operation));
    }

    /**
     * What the download buttons in a curriculum tree or the list of programmes say. Asked once for
     * the whole response: a tree holds hundreds of courses.
     *
     * @return array<int, int> bytes per course, or per programme for the list
     */
    private function downloadSizes(Operation $operation): array
    {
        return match ($operation->getName()) {
            'program_tree', 'program_branch', 'module_branch' => $this->documentRepository->downloadSizePerCourse(),
            'program_list' => $this->documentRepository->downloadSizePerProgram(),
            default => [],
        };
    }

    /**
     * @param array<int, int> $downloadSizes
     */
    private function mapEntityToDto(
        object $entity,
        string $resourceClass,
        Operation $operation,
        bool $collectionOperation,
        array $downloadSizes,
    ): object {
        $request = $this->requestStack->getCurrentRequest();
        $lang = $request->query->get('lang'); // If the language is given as param, pass it to the mapper
        $summary = CourseApi::class === $resourceClass && $request->query->getBoolean('summary');
        $related = CourseApi::class === $resourceClass && $request->query->getBoolean('related');
        return $this->microMapper->map(
            $entity,
            $resourceClass,
            [
                'lang' => $lang,
                MappingContext::COLLECTION_OPERATION => $collectionOperation,
                MappingContext::OPERATION_NAME => $operation->getName(),
                MappingContext::SUMMARY => $summary,
                MappingContext::WITH_RELATED => $related,
                MappingContext::DOWNLOAD_SIZES => $downloadSizes,
            ]
        );
    }
}
