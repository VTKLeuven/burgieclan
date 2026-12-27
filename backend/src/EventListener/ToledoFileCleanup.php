<?php

namespace App\EventListener;

use App\Entity\Course;
use App\Entity\ToledoItem;
use App\Repository\ToledoItemRepository;
use App\Service\Toledo\ToledoFileStore;
use Doctrine\Bundle\DoctrineBundle\Attribute\AsDoctrineListener;
use Doctrine\ORM\Event\PreRemoveEventArgs;
use Doctrine\ORM\Events;

/**
 * Deletes the stored files of Toledo items once their rows are gone: deleted in the admin, or
 * along with their course, which the database cascades without the ORM seeing them.
 *
 * The names are collected before the flush and deleted after it, so a flush that fails leaves the
 * files in place.
 */
#[AsDoctrineListener(event: Events::preRemove)]
#[AsDoctrineListener(event: Events::postFlush)]
class ToledoFileCleanup
{
    /** @var list<string> */
    private array $pending = [];

    public function __construct(
        private readonly ToledoFileStore $store,
    ) {}

    public function preRemove(PreRemoveEventArgs $args): void
    {
        $entity = $args->getObject();
        if ($entity instanceof ToledoItem && null !== $entity->getFileName()) {
            $this->pending[] = $entity->getFileName();
        } elseif ($entity instanceof Course && null !== $entity->getId()) {
            /** @var ToledoItemRepository $items */
            $items = $args->getObjectManager()->getRepository(ToledoItem::class);
            array_push($this->pending, ...$items->findFileNamesByCourse($entity));
        }
    }

    public function postFlush(): void
    {
        $names = array_unique($this->pending);
        $this->pending = [];
        foreach ($names as $name) {
            $this->store->delete($name);
        }
    }
}
