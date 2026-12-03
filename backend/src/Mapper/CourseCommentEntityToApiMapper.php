<?php

namespace App\Mapper;

use App\ApiResource\CommentCategoryApi;
use App\ApiResource\CourseApi;
use App\ApiResource\CourseCommentApi;
use App\ApiResource\UserApi;
use App\Constants\MappingContext;
use App\Entity\CourseComment;
use Symfony\Bundle\SecurityBundle\Security;
use Symfonycasts\MicroMapper\AsMapper;
use Symfonycasts\MicroMapper\MicroMapperInterface;

#[AsMapper(from: CourseComment::class, to: CourseCommentApi::class)]
class CourseCommentEntityToApiMapper extends BaseEntityToApiMapper
{
    public function __construct(
        private readonly MicroMapperInterface $microMapper,
        private readonly Security $security,
    ) {}

    public function load(object $from, string $toClass, array $context): object
    {
        assert($from instanceof CourseComment);

        $dto = new CourseCommentApi();
        $this->mapBaseFields($from, $dto);

        return $dto;
    }

    public function populate(object $from, object $to, array $context): object
    {
        assert($from instanceof CourseComment);
        assert($to instanceof CourseCommentApi);

        $to->content = $from->getContent();
        $to->anonymous = $from->isAnonymous();
        $to->academicYear = $from->getAcademicYear();
        $to->parts = $from->getParts();
        $to->course = $this->microMapper->map(
            $from->getCourse(),
            CourseApi::class,
            [
                MicroMapperInterface::MAX_DEPTH => 0,
            ]
        );
        $to->category = $this->microMapper->map(
            $from->getCategory(),
            CommentCategoryApi::class,
            [
                MicroMapperInterface::MAX_DEPTH => 1,
                'lang' => $context['lang'] ?? null,
            ]
        );

        // Only map the creator if the user is not anonymous or if the user is the creator.
        // getUser() is null on any anonymous request, so guard it: every endpoint reaching
        // this mapper happens to require authentication today, but a fatal here would
        // surface as a bare 500 rather than an empty creator.
        $currentUser = $this->security->getUser();
        if (
            !$from->isAnonymous() ||
            ($currentUser !== null &&
                $from->getCreator()->getUserIdentifier() === $currentUser->getUserIdentifier())
        ) {
            $to->creator = $this->microMapper->map(
                $from->getCreator(),
                UserApi::class,
                [
                    MicroMapperInterface::MAX_DEPTH => 1,
                    MappingContext::SUMMARY => true,
                ]
            );
        }
        return $to;
    }
}
