<?php

namespace App\Repository;

use App\Entity\ToledoItem;
use App\Entity\ToledoUsage;
use App\Service\StudyPlanner\LeuvenTime;
use DateTimeImmutable;
use DateTimeZone;
use Doctrine\Bundle\DoctrineBundle\Repository\ServiceEntityRepository;
use Doctrine\DBAL\Exception;
use Doctrine\DBAL\Types\Types;
use Doctrine\Persistence\ManagerRegistry;
use Psr\Log\LoggerInterface;

/**
 * @extends ServiceEntityRepository<ToledoUsage>
 */
class ToledoUsageRepository extends ServiceEntityRepository
{
    public function __construct(
        ManagerRegistry $registry,
        private readonly LoggerInterface $logger,
    ) {
        parent::__construct($registry, ToledoUsage::class);
    }

    /**
     * Adds one to today's count of a stored item. One statement, so requests at the same time all
     * count. A count that fails is only logged: it must never keep a student from a file.
     */
    public function record(ToledoItem $item, string $action, ?DateTimeImmutable $at = null): void
    {
        $day = ($at ?? new DateTimeImmutable())->setTimezone(new DateTimeZone(LeuvenTime::TIME_ZONE));
        try {
            $this->getEntityManager()->getConnection()->executeStatement(
                'INSERT INTO toledo_usage (item_id, course_id, is_link, action, day, amount)
                 VALUES (:item, :course, :link, :action, :day, 1)
                 ON CONFLICT (item_id, action, day) DO UPDATE SET amount = toledo_usage.amount + 1',
                [
                    'item' => $item->getId(),
                    'course' => $item->getCourse()->getId(),
                    'link' => $item->isLink(),
                    'action' => $action,
                    'day' => $day,
                ],
                ['link' => Types::BOOLEAN, 'day' => Types::DATE_IMMUTABLE],
            );
        } catch (Exception $exception) {
            $this->logger->error(
                'Could not count that Toledo item {id} was {action}: {message}',
                [
                    'id' => $item->getId(),
                    'action' => $action,
                    'message' => $exception->getMessage(),
                    'exception' => $exception,
                ]
            );
        }
    }
}
