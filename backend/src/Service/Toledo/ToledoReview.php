<?php

namespace App\Service\Toledo;

use App\Entity\ToledoItem;
use App\Entity\User;
use App\Message\GenerateToledoPreview;
use App\Repository\ToledoItemRepository;
use DateTimeImmutable;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Component\Messenger\MessageBusInterface;

/**
 * Reviewing what students shared on the Toledo tab. Everything there is on the site already; a
 * moderator approves an item, which only marks it reviewed, or deletes it.
 *
 * Several moderators can review at once: each holds the few items on their screen for
 * CLAIM_MINUTES, renewed while they are busy, and the others get different ones.
 */
class ToledoReview
{
    /** The item on screen and the ones loading behind it. */
    public const CLAIM_SIZE = 4;

    private const CLAIM_MINUTES = 10;

    /** How many office files are converted ahead of the reviewers. */
    private const PREVIEWS_AHEAD = 12;

    /** Longer than a conversion with all its retries takes (messenger.yaml). */
    private const PREVIEW_STALE_MINUTES = 15;

    public function __construct(
        private readonly EntityManagerInterface $entityManager,
        private readonly ToledoItemRepository $items,
        private readonly ToledoFileStore $store,
        private readonly ToledoDuplicates $duplicates,
        private readonly MessageBusInterface $bus,
    ) {}

    /**
     * The items this moderator holds, topped up to CLAIM_SIZE and held for a while longer.
     *
     * @param list<int> $skip items they decided on or passed over
     *
     * @return ToledoItem[]
     */
    public function claim(User $moderator, array $skip = []): array
    {
        // So a file is never reviewed twice.
        $this->duplicates->drop();

        $now = new DateTimeImmutable();
        $stale = $now->modify(sprintf('-%d minutes', self::PREVIEW_STALE_MINUTES));
        foreach ($this->items->takeForPreview(self::PREVIEWS_AHEAD, $now, $stale) as $id) {
            $this->bus->dispatch(new GenerateToledoPreview($id));
        }

        return $this->items->claim(
            $moderator,
            $skip,
            self::CLAIM_SIZE,
            $now,
            $now->modify(sprintf('+%d minutes', self::CLAIM_MINUTES)),
        );
    }

    /**
     * The item, if this moderator can still decide on it: nobody else did, or is about to.
     */
    public function findOpen(int $id, User $moderator): ?ToledoItem
    {
        $item = $this->items->find($id);

        return null === $item || $item->isReviewed() || $item->isClaimedByAnother($moderator, new DateTimeImmutable())
            ? null
            : $item;
    }

    /**
     * @param iterable<ToledoItem> $items
     */
    public function approve(iterable $items, User $moderator): void
    {
        $now = new DateTimeImmutable();
        $converted = [];
        foreach ($items as $item) {
            if (null !== $item->getPreviewStatus()) {
                $converted[] = (string) $item->getFileName();
            }
            $item->markReviewed($moderator, $now);
        }
        $this->entityManager->flush();
        // Only the review shows these; students get the original.
        array_walk($converted, fn (string $fileName) => $this->store->deletePreview($fileName));
    }

    /** Deletes it from the site for good, file included (ToledoFileCleanup). */
    public function delete(ToledoItem $item): void
    {
        $this->entityManager->remove($item);
        $this->entityManager->flush();
    }

    /**
     * @param iterable<ToledoItem> $items
     */
    public function putBack(iterable $items): void
    {
        foreach ($items as $item) {
            $item->markUnreviewed();
        }
        $this->entityManager->flush();
    }
}
