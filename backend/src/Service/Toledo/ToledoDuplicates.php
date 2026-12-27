<?php

namespace App\Service\Toledo;

use App\Repository\ToledoItemRepository;
use DateTimeImmutable;

/**
 * Keeps one of the files a course has more than once: exactly the same name and size, whatever is
 * in them. Many students share the same slides, and Toledo's PDFs can differ in a few bytes per
 * download, which the content hash does not catch.
 *
 * An upload of such a file adds nothing in the first place (ToledoController). This drops the ones
 * that got in another way: from before that check, moved here from the documents, put under another
 * course by a moderator, or two uploads at the same moment.
 */
class ToledoDuplicates
{
    public function __construct(
        private readonly ToledoItemRepository $items,
        private readonly ToledoFileStore $store,
    ) {}

    /**
     * @return int how many were dropped
     */
    public function drop(): int
    {
        // The rows are gone for good by now, so no file is deleted that something still points to.
        $fileNames = $this->items->deleteDuplicateFiles(new DateTimeImmutable());
        foreach ($fileNames as $fileName) {
            $this->store->delete($fileName);
        }

        return count($fileNames);
    }
}
