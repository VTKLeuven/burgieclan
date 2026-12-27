<?php

namespace App\Mapper;

use App\ApiResource\DocumentApi;
use App\Entity\Course;
use App\Entity\Document;
use App\Entity\DocumentCategory;
use App\Entity\Tag;
use App\Repository\DocumentRepository;
use Exception;
use Symfony\Bundle\SecurityBundle\Security;
use Symfony\Component\HttpKernel\Exception\UnprocessableEntityHttpException;
use Symfonycasts\MicroMapper\AsMapper;
use Symfonycasts\MicroMapper\MapperInterface;
use Symfonycasts\MicroMapper\MicroMapperInterface;

#[AsMapper(from: DocumentApi::class, to: Document::class)]
class DocumentApiToEntityMapper implements MapperInterface
{
    public function __construct(
        private readonly DocumentRepository $repository,
        private readonly Security $security,
        private readonly MicroMapperInterface $microMapper,
    ) {}

    /**
     * @throws Exception
     */
    public function load(object $from, string $toClass, array $context): object
    {
        assert($from instanceof DocumentApi);

        $entity = $from->id ? $this->repository->find($from->id) : new Document($this->security->getUser());
        if (!$entity) {
            throw new Exception('Document not found');
        }

        return $entity;
    }

    public function populate(object $from, object $to, array $context): object
    {
        assert($from instanceof DocumentApi);
        assert($to instanceof Document);

        $to->setName($from->name);
        $to->setCourse(
            $this->microMapper->map(
                $from->course,
                Course::class,
                [
                    MicroMapperInterface::MAX_DEPTH => 0,
                ]
            )
        );
        $to->setCategory(
            $this->microMapper->map(
                $from->category,
                DocumentCategory::class,
                [
                    MicroMapperInterface::MAX_DEPTH => 0,
                ]
            )
        );
        $to->setYear($from->year);
        $to->setAuthor($from->author);
        $to->setUnderReview($from->under_review);
        $to->setAnonymous($from->anonymous);
        $to->setAiGenerated($from->ai_generated);
        $to->setParts($from->parts);

        $allowedParts = $to->getCourse()->getParts();
        foreach ($to->getParts() as $part) {
            if (!in_array($part, $allowedParts, true)) {
                throw new UnprocessableEntityHttpException(
                    sprintf('Invalid course part "%s" for course %s.', $part, $to->getCourse()->getCode())
                );
            }
        }

        foreach ($from->tags as $tag) {
            $tagEntity = $this->microMapper->map(
                $tag,
                Tag::class,
                [
                    MicroMapperInterface::MAX_DEPTH => 0,
                ]
            );
            $to->addTag($tagEntity);
        }

        return $to;
    }
}
