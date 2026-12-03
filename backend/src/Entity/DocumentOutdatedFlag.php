<?php

namespace App\Entity;

use App\Constants\OutdatedReason;
use App\Repository\DocumentOutdatedFlagRepository;
use Doctrine\ORM\Mapping as ORM;

/**
 * Someone saying a document is outdated, with why: one per user per document, taken back by
 * deleting it. From THRESHOLD flags on, the site shows a red flag on the document.
 *
 * Who flagged is only ever shown to moderators (in the admin). The site shows the reasons and
 * notes, never their authors. A moderator replacing the file clears them all
 * (DocumentFileReplacedListener), as does the "Clear outdated flags" admin action.
 */
#[ORM\Entity(repositoryClass: DocumentOutdatedFlagRepository::class)]
#[ORM\UniqueConstraint(name: 'unique_user_outdated_flag_per_document', columns: ['creator_id', 'document_id'])]
class DocumentOutdatedFlag extends Node
{
    /** How many flags it takes before the site marks a document as outdated. */
    public const THRESHOLD = 5;

    public const NOTE_MAX_LENGTH = 200;

    #[ORM\ManyToOne(targetEntity: Document::class, inversedBy: 'outdatedFlags')]
    #[ORM\JoinColumn(nullable: false, onDelete: 'CASCADE')]
    private Document $document;

    #[ORM\Column(length: 16, enumType: OutdatedReason::class)]
    private OutdatedReason $reason;

    /** Optional plain text: rendered as text everywhere, never as HTML. */
    #[ORM\Column(length: self::NOTE_MAX_LENGTH, nullable: true)]
    private ?string $note = null;

    public function __construct(User $creator, Document $document, OutdatedReason $reason, ?string $note = null)
    {
        parent::__construct($creator);
        $this->document = $document;
        $this->reason = $reason;
        $this->note = $note;
    }

    public function getDocument(): Document
    {
        return $this->document;
    }

    public function getReason(): OutdatedReason
    {
        return $this->reason;
    }

    public function setReason(OutdatedReason $reason): static
    {
        $this->reason = $reason;

        return $this;
    }

    public function getNote(): ?string
    {
        return $this->note;
    }

    public function setNote(?string $note): static
    {
        $this->note = $note;

        return $this;
    }

    public function __toString(): string
    {
        return sprintf('%s (%s)', $this->reason->value, $this->document->getName());
    }
}
