<?php

namespace App\Entity;

use App\Repository\ToledoUsageRepository;
use DateTimeImmutable;
use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;

/**
 * How often one item of the Toledo tab was shared (once) or opened on one day, for the statistics
 * in the admin (App\Service\Toledo\ToledoStatistics).
 *
 * Only a number per day: the tab is anonymous (see ToledoItem), so nothing here says who shared or
 * opened something, or at what time. Keep it that way. Written with one upsert, never through the
 * ORM: ToledoUsageRepository::record().
 */
#[ORM\Entity(repositoryClass: ToledoUsageRepository::class)]
#[ORM\UniqueConstraint(name: 'uniq_toledo_usage_item_action_day', columns: ['item_id', 'action', 'day'])]
#[ORM\Index(name: 'idx_toledo_usage_day', columns: ['day'])]
class ToledoUsage
{
    public const SHARED = 'shared';
    public const OPENED = 'opened';

    #[ORM\Id]
    #[ORM\GeneratedValue(strategy: 'IDENTITY')]
    #[ORM\Column]
    private ?int $id = null;

    /** Not a relation: what was shared still counts after a moderator deleted the item. */
    #[ORM\Column]
    private int $itemId;

    /** The course at the time, for items that are gone. */
    #[ORM\ManyToOne]
    #[ORM\JoinColumn(nullable: false, onDelete: 'CASCADE')]
    private Course $course;

    #[ORM\Column]
    private bool $isLink;

    /** SHARED or OPENED. */
    #[ORM\Column(length: 10)]
    private string $action;

    /** In Brussels time. */
    #[ORM\Column(type: Types::DATE_IMMUTABLE)]
    private DateTimeImmutable $day;

    #[ORM\Column]
    private int $amount = 1;

    public function __construct(ToledoItem $item, string $action, DateTimeImmutable $day)
    {
        $this->itemId = (int) $item->getId();
        $this->course = $item->getCourse();
        $this->isLink = $item->isLink();
        $this->action = $action;
        $this->day = $day;
    }
}
