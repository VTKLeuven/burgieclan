<?php

namespace App\EventListener;

use App\Entity\Document;
use App\Repository\DocumentOutdatedFlagRepository;
use Doctrine\Bundle\DoctrineBundle\Attribute\AsEntityListener;
use Doctrine\ORM\Event\PreUpdateEventArgs;
use Doctrine\ORM\Events;

/**
 * A new file on a document answers the outdated flags on the old one, so they go. Only a
 * moderator can replace a file (in the admin); users upload a new document instead, which starts
 * without flags anyway.
 *
 * Vich renames the stored file on every upload, so a changed file_name is a replaced file.
 */
#[AsEntityListener(event: Events::preUpdate, method: 'preUpdate', entity: Document::class)]
class DocumentFileReplacedListener
{
    public function __construct(
        private readonly DocumentOutdatedFlagRepository $flags,
    ) {}

    public function preUpdate(Document $document, PreUpdateEventArgs $args): void
    {
        if (!$args->hasChangedField('file_name') || null === $args->getOldValue('file_name')) {
            return;
        }

        // A DQL delete runs straight away, inside the flush's transaction.
        $this->flags->clearForDocument($document);
    }
}
