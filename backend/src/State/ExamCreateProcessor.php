<?php

namespace App\State;

use ApiPlatform\Metadata\Operation;
use ApiPlatform\State\ProcessorInterface;
use App\ApiResource\ExamApi;
use App\Entity\Exam;
use App\Service\Collab\CollabDocumentStore;
use App\Service\Notification\CourseNotifier;
use App\Service\RateLimit\UserRateLimiter;
use Doctrine\DBAL\Exception\UniqueConstraintViolationException;
use Doctrine\ORM\EntityManagerInterface;
use Psr\Log\LoggerInterface;
use Symfony\Component\DependencyInjection\Attribute\Autowire;
use Symfony\Component\DependencyInjection\Attribute\Target;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;
use Symfony\Component\RateLimiter\RateLimiterFactoryInterface;
use Symfonycasts\MicroMapper\MicroMapperInterface;
use Throwable;

/**
 * Starts an exam reconstruction, optionally as a copy of another one.
 *
 * The copy is made here, while the new exam cannot be open anywhere yet, by copying the stored
 * Yjs state of the source (CollabDocumentStore::copy). Whatever was typed in the source during
 * the last few seconds before its latest store is not included; that is fine for a starting
 * point.
 *
 * Starting one counts against the exam_start rate limit (config/packages/rate_limiter.yaml);
 * moderators are exempt. Only requests that passed validation get here, so a refused attempt
 * does not count.
 *
 * @implements ProcessorInterface<ExamApi, ExamApi>
 */
class ExamCreateProcessor implements ProcessorInterface
{
    public function __construct(
        #[Autowire(service: EntityClassDtoStateProcessor::class)]
        private readonly ProcessorInterface $inner,
        private readonly CollabDocumentStore $store,
        private readonly EntityManagerInterface $entityManager,
        private readonly MicroMapperInterface $microMapper,
        private readonly UserRateLimiter $rateLimiter,
        #[Target('exam_start')]
        private readonly RateLimiterFactoryInterface $examStartLimiter,
        private readonly CourseNotifier $notifier,
        private readonly LoggerInterface $logger,
    ) {}

    public function process(mixed $data, Operation $operation, array $uriVariables = [], array $context = []): ExamApi
    {
        $this->rateLimiter->consume(
            $this->examStartLimiter,
            'You have started a lot of reconstructions today. Try again later.'
        );

        try {
            $created = $this->inner->process($data, $operation, $uriVariables, $context);
            assert($created instanceof ExamApi);
        } catch (UniqueConstraintViolationException) {
            // Two people starting the same exam at the same moment; NewExam catches the rest.
            throw new ConflictHttpException('There already is a reconstruction of this exam.');
        }

        $exam = $this->entityManager->find(Exam::class, $created->id);
        assert($exam instanceof Exam);

        $source = $exam->getCopiedFrom();
        if (null === $source) {
            return $created;
        }

        // Copy outside the insert transaction so Postgres locks are not held across the HTTP call
        // to the collab server.
        $copied = $this->store->copy($source->getDocumentName(), $exam->getDocumentName());
        $this->entityManager->flush();

        $dto = $this->microMapper->map($exam, ExamApi::class);
        // Empty reconstructions stay silent until their first question is saved via CollabDocumentStore;
        // a copy that already brings questions announces itself right away.
        if (null !== $copied && $dto->questionCount > 0) {
            $creatorId = $exam->getCreator()?->getId();
            try {
                $this->notifier->examStarted($exam, null === $creatorId ? [] : [$creatorId]);
            } catch (Throwable $exception) {
                $this->logger->error(
                    'Could not notify the followers of copied exam {exam}: {reason}',
                    [
                        'exam' => $exam->getId(),
                        'reason' => $exception->getMessage(),
                        'exception' => $exception,
                    ]
                );
            }
        }

        return $dto;
    }
}
