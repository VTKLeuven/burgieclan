<?php

namespace App\Mapper;

use App\ApiResource\CourseCommentApi;
use App\Constants\AcademicYear;
use App\Entity\CommentCategory;
use App\Entity\Course;
use App\Entity\CourseComment;
use App\Entity\User;
use App\Repository\CourseCommentRepository;
use Exception;
use Symfony\Bundle\SecurityBundle\Security;
use Symfony\Component\HttpKernel\Exception\UnprocessableEntityHttpException;
use Symfonycasts\MicroMapper\AsMapper;
use Symfonycasts\MicroMapper\MapperInterface;
use Symfonycasts\MicroMapper\MicroMapperInterface;

#[AsMapper(from: CourseCommentApi::class, to: CourseComment::class)]
class CourseCommentApiToEntityMapper implements MapperInterface
{
    public function __construct(
        private readonly CourseCommentRepository $repository,
        private readonly Security $security,
        private readonly MicroMapperInterface $microMapper,
    ) {}

    /**
     * @throws Exception
     */
    public function load(object $from, string $toClass, array $context): object
    {
        assert($from instanceof CourseCommentApi);

        $user = $this->security->getUser();
        assert($user instanceof User);

        $entity = $from->id ? $this->repository->find($from->id) : new CourseComment($user);
        if (!$entity) {
            throw new Exception('Course comment not found');
        }

        return $entity;
    }

    public function populate(object $from, object $to, array $context): object
    {
        assert($from instanceof CourseCommentApi);
        assert($to instanceof CourseComment);

        $to->setContent($from->content);
        $to->setAnonymous($from->anonymous);
        // Someone commenting on a course is almost always commenting on the year they are in,
        // and a comment with no year sorts to the bottom of the section - a bad default for
        // the newest thing on the page. Clients may still send one explicitly.
        if ($to->getId() === null) {
            $to->setAcademicYear($from->academicYear ?? AcademicYear::current());
        } elseif ($from->academicYear !== null) {
            $to->setAcademicYear($from->academicYear);
        }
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
                CommentCategory::class,
                [
                    MicroMapperInterface::MAX_DEPTH => 0,
                ]
            )
        );
        $previousParts = $to->getId() !== null ? $to->getParts() : [];
        $to->setParts($from->parts ?? []);

        $allowedParts = $to->getCourse()->getParts();
        $prunedParts = [];
        foreach ($to->getParts() as $part) {
            if (in_array($part, $allowedParts, true)) {
                $prunedParts[] = $part;
                continue;
            }
            // If a course part was removed after this comment was created, silently drop the
            // already-stored orphan so editing the comment text does not brick with 422.
            if (in_array($part, $previousParts, true)) {
                continue;
            }
            throw new UnprocessableEntityHttpException(
                sprintf('Invalid course part "%s" for course %s.', $part, $to->getCourse()->getCode())
            );
        }
        $to->setParts($prunedParts);

        return $to;
    }
}
