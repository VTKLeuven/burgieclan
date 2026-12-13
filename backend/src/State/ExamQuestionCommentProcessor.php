<?php

namespace App\State;

use ApiPlatform\Metadata\Delete;
use ApiPlatform\Metadata\Operation;
use ApiPlatform\Metadata\Patch;
use ApiPlatform\Metadata\Post;
use ApiPlatform\State\ProcessorInterface;
use App\ApiResource\ExamQuestionCommentApi;
use App\Repository\ExamQuestionCommentRepository;
use App\Service\Exam\ExamQuestionActivity;
use App\Service\RateLimit\UserRateLimiter;
use Symfony\Component\DependencyInjection\Attribute\Autowire;
use Symfony\Component\DependencyInjection\Attribute\Target;
use Symfony\Component\RateLimiter\RateLimiterFactoryInterface;

/**
 * Saves comments on exam questions like any other resource, and around that: writes count against
 * the exam_comment rate limit, and every real change is announced to whoever has the exam open
 * (ExamQuestionActivity).
 *
 * @implements ProcessorInterface<ExamQuestionCommentApi, ExamQuestionCommentApi|null>
 */
class ExamQuestionCommentProcessor implements ProcessorInterface
{
    public function __construct(
        #[Autowire(service: EntityClassDtoStateProcessor::class)]
        private readonly ProcessorInterface $inner,
        private readonly ExamQuestionCommentRepository $comments,
        private readonly UserRateLimiter $rateLimiter,
        #[Target('exam_comment')]
        private readonly RateLimiterFactoryInterface $commentLimiter,
        private readonly ExamQuestionActivity $activity,
    ) {}

    public function process(mixed $data, Operation $operation, array $uriVariables = [], array $context = []): mixed
    {
        if ($operation instanceof Post || $operation instanceof Patch || $operation instanceof Delete) {
            $this->rateLimiter->consume(
                $this->commentLimiter,
                'You have posted a lot of comments in a short time. Try again later.'
            );
        }

        $unchanged = false;
        if ($operation instanceof Patch && null !== $data->id) {
            $existing = $this->comments->find($data->id);
            $unchanged = null !== $existing && $existing->getContent() === trim((string) $data->content);
        }

        $result = $this->inner->process($data, $operation, $uriVariables, $context);

        if (!$unchanged && null !== $data->exam?->id && null !== $data->questionUid) {
            $this->activity->questionChanged($data->exam->id, $data->questionUid);
        }

        return $result;
    }
}
