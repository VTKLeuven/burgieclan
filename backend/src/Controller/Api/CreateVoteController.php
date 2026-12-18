<?php

namespace App\Controller\Api;

use App\Entity\CourseComment;
use App\Entity\CourseCommentVote;
use App\Entity\Document;
use App\Entity\DocumentComment;
use App\Entity\DocumentCommentVote;
use App\Entity\DocumentVote;
use App\Entity\User;
use App\Entity\VotableInterface;
use DateTimeImmutable;
use Doctrine\ORM\EntityManagerInterface;
use RuntimeException;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Bundle\SecurityBundle\Security;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;
use Symfony\Component\Serializer\SerializerInterface;
use Symfonycasts\MicroMapper\MicroMapperInterface;

class CreateVoteController extends AbstractController
{
    public function __construct(
        private readonly EntityManagerInterface $entityManager,
        private readonly Security $security,
        private readonly SerializerInterface $serializer,
        private readonly MicroMapperInterface $microMapper,
    ) {}

    public function __invoke(Request $request): JsonResponse
    {
        $user = $this->security->getUser();
        assert($user instanceof User);

        $id = $request->attributes->get('id');
        $route = $request->attributes->get('_route');

        $requestData = json_decode($request->getContent(), true);
        if (!isset($requestData['voteType'])) {
            throw new BadRequestHttpException('voteType is required');
        }

        $voteType = $requestData['voteType'];
        if (!in_array($voteType, [1, -1], true)) {
            throw new BadRequestHttpException('voteType must be either 1 (upvote) or -1 (downvote)');
        }

        // Determine the entity and vote types based on the route
        [$entityClass, $voteClass, $apiClass, $tableName, $targetColumn] = match (true) {
            str_contains($route, 'document-comments') => [
                DocumentComment::class,
                DocumentCommentVote::class,
                \App\ApiResource\DocumentCommentVoteApi::class,
                'document_comment_vote',
                'document_comment_id',
            ],
            str_contains($route, 'course-comments') => [
                CourseComment::class,
                CourseCommentVote::class,
                \App\ApiResource\CourseCommentVoteApi::class,
                'course_comment_vote',
                'course_comment_id',
            ],
            str_contains($route, 'documents') => [
                Document::class,
                DocumentVote::class,
                \App\ApiResource\DocumentVoteApi::class,
                'document_vote',
                'document_id',
            ],
            default => throw new NotFoundHttpException('Invalid route for vote creation'),
        };

        $entity = $this->entityManager->getRepository($entityClass)->find($id);

        if (!$entity instanceof VotableInterface) {
            throw new NotFoundHttpException('Entity not found or not votable');
        }

        // Check if user already has a vote on this entity
        $existingVote = $entity->getUserVote($user);

        if ($existingVote) {
            // If same vote type, do nothing (skip)
            if ($existingVote->getVoteType() === $voteType) {
                $voteApi = $this->microMapper->map($existingVote, $apiClass);
                return new JsonResponse(
                    $this->serializer->serialize($voteApi, 'json', ['groups' => ['vote:read']]),
                    Response::HTTP_OK,
                    [],
                    true
                );
            }

            // Update existing vote
            $existingVote->setVoteType($voteType);
            $this->entityManager->flush();

            $voteApi = $this->microMapper->map($existingVote, $apiClass);
            return new JsonResponse(
                $this->serializer->serialize($voteApi, 'json', ['groups' => ['vote:read']]),
                Response::HTTP_OK,
                [],
                true
            );
        }

        // Atomic upsert via Postgres ON CONFLICT so concurrent double-clicks never trigger a
        // UniqueConstraintViolationException that closes Doctrine's EntityManager.
        $now = (new DateTimeImmutable('now'))->format('Y-m-d H:i:s');
        /** @var array{id: int|string, inserted: bool|int|string}|false $row */
        $row = $this->entityManager->getConnection()->fetchAssociative(
            sprintf(
                'INSERT INTO %s (creator_id, %s, vote_type, created_at, updated_at)
                 VALUES (:creatorId, :targetId, :voteType, :now, :now)
                 ON CONFLICT (creator_id, %s) DO UPDATE
                     SET vote_type = EXCLUDED.vote_type,
                         updated_at = EXCLUDED.updated_at
                 RETURNING id, (xmax = 0) AS inserted',
                $tableName,
                $targetColumn,
                $targetColumn,
            ),
            [
                'creatorId' => $user->getId(),
                'targetId' => $entity->getId(),
                'voteType' => $voteType,
                'now' => $now,
            ]
        );

        if (false === $row) {
            throw new RuntimeException('Failed to persist vote.');
        }

        $vote = $this->entityManager->getRepository($voteClass)->find((int) $row['id']);
        if (null === $vote) {
            throw new RuntimeException('Failed to load persisted vote.');
        }

        $inserted = filter_var($row['inserted'], FILTER_VALIDATE_BOOLEAN);
        $status = $inserted ? Response::HTTP_CREATED : Response::HTTP_OK;

        $voteApi = $this->microMapper->map($vote, $apiClass);
        return new JsonResponse(
            $this->serializer->serialize($voteApi, 'json', ['groups' => ['vote:read']]),
            $status,
            [],
            true
        );
    }
}
