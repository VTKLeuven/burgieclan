<?php

namespace App\Entity;

use App\Constants\AcademicYear;
use App\Repository\DocumentRepository;
use Doctrine\Common\Collections\ArrayCollection;
use Doctrine\Common\Collections\Collection;
use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;
use Symfony\Component\HttpFoundation\File\File;
use Symfony\Component\Validator\Constraints as Assert;
use Symfony\Component\Validator\Context\ExecutionContextInterface;
use Vich\UploaderBundle\Mapping\Attribute as Vich;

#[Vich\Uploadable]
#[ORM\Entity(repositoryClass: DocumentRepository::class)]
#[ORM\UniqueConstraint(name: 'uniq_document_seafile_file_id_course', columns: ['seafile_file_id', 'course_id'])]
class Document extends Node implements VotableInterface
{
    /** Queued for the worker, or being converted. */
    public const PREVIEW_PENDING = 'pending';
    /** The PDF copy exists. */
    public const PREVIEW_READY = 'ready';
    /** The converter gave up: corrupt, password-protected, too large, or kept timing out. */
    public const PREVIEW_FAILED = 'failed';

    #[ORM\Column(length: 255)]
    private string $name;

    #[ORM\ManyToOne]
    #[ORM\JoinColumn(nullable: false)]
    private Course $course;

    #[ORM\ManyToOne]
    #[ORM\JoinColumn(nullable: false)]
    private DocumentCategory $category;

    #[ORM\Column]
    private bool $under_review;

    #[ORM\Column]
    private bool $anonymous;

    #[Vich\UploadableField(mapping: 'document_object', fileNameProperty: 'file_name', size: 'file_size')]
    private ?File $file = null;

    #[ORM\Column(nullable: true)]
    private ?string $file_name = null;

    #[ORM\Column(nullable: true)]
    private ?int $file_size = null;

    /**
     * How many times the file was downloaded: a download link handed out, or the document
     * included in a zip. Previews in the browser do not count. Only ever raised through
     * DocumentRepository::incrementDownloadCount(), a single UPDATE, so concurrent downloads
     * cannot overwrite each other.
     */
    #[ORM\Column(options: ['default' => 0])]
    private int $download_count = 0;

    /**
     * Where the PDF copy of an office file stands (App\Constants\PreviewableFile::convertsToPdf).
     *
     * Null for every other file, and for office files uploaded before previews existed until
     * `app:documents:generate-previews` has queued them. The copy itself sits in the previews
     * storage under the file name plus ".pdf" (App\Service\DocumentPreview\DocumentPreviewStore).
     */
    #[ORM\Column(length: 16, nullable: true)]
    private ?string $preview_status = null;

    /**
     * Summary state of Kenny's latest OER/copyright compliance analysis for the current file
     * (App\Constants\DocumentOerStatus values), or null if never queued. Full findings, AI
     * description, and embedding live in App\Entity\DocumentAnalysis. Moderator-only; never
     * exposed in DocumentApi.
     */
    #[ORM\Column(length: 16, nullable: true)]
    private ?string $oer_status = null;

    /**
     * Highest risk level from Kenny's latest analysis (App\Constants\DocumentOerRiskLevel values).
     */
    #[ORM\Column(length: 16, nullable: true)]
    private ?string $oer_risk_level = null;

    #[ORM\Column(length: 11, nullable: true)]
    private ?string $year = null; // Ex. 2024 - 2025

    #[ORM\Column(length: 255, nullable: true)]
    private ?string $author = null;

    /**
     * Seafile content hash of the file this document was migrated from.
     *
     * Null for anything uploaded through the app. Set only by the Seafile import,
     * where it is the resume key: a re-run skips every (file_id, course) pair
     * already present, so an interrupted import can simply be started again.
     *
     * Unique per course rather than globally: one Seafile file can legitimately
     * belong to two courses, and 170 of the migrated files do.
     */
    #[ORM\Column(length: 40, nullable: true)]
    private ?string $seafile_file_id = null;

    /**
     * @var string[]
     */
    #[ORM\Column(type: Types::JSONB, options: ['default' => '[]'])]
    private array $parts = [];

    /**
     * @var Collection<int, Tag>
     */
    #[ORM\ManyToMany(targetEntity: Tag::class, mappedBy: 'documents', cascade: ['persist'])]
    private Collection $tags;

    /**
     * @var Collection<int, DocumentVote>
     */
    #[ORM\OneToMany(
        mappedBy: 'document',
        targetEntity: DocumentVote::class,
        cascade: ['persist', 'remove'],
        orphanRemoval: true
    )]
    private Collection $votes;

    /**
     * Read through DocumentOutdatedFlagRepository; mapped here so the admin can count them and
     * deleting a document takes its flags along.
     *
     * @var Collection<int, DocumentOutdatedFlag>
     */
    #[ORM\OneToMany(
        mappedBy: 'document',
        targetEntity: DocumentOutdatedFlag::class,
        fetch: 'EXTRA_LAZY'
    )]
    private Collection $outdatedFlags;

    public function __construct($creator)
    {
        parent::__construct($creator);
        $this->tags = new ArrayCollection();
        $this->votes = new ArrayCollection();
        $this->outdatedFlags = new ArrayCollection();
    }

    /**
     * @return Collection<int, DocumentOutdatedFlag>
     */
    public function getOutdatedFlags(): Collection
    {
        return $this->outdatedFlags;
    }

    public function getOutdatedFlagCount(): int
    {
        return $this->outdatedFlags->count();
    }

    public function getName(): string
    {
        return $this->name;
    }

    public function setName(string $name): static
    {
        $this->name = $name;
        return $this;
    }

    public function getCourse(): Course
    {
        return $this->course;
    }

    public function setCourse(?Course $course): static
    {
        $this->course = $course;

        return $this;
    }

    public function getCategory(): DocumentCategory
    {
        return $this->category;
    }

    public function setCategory(?DocumentCategory $category): static
    {
        $this->category = $category;

        return $this;
    }

    public function isUnderReview(): bool
    {
        return $this->under_review;
    }

    public function setUnderReview(bool $under_review): static
    {
        $this->under_review = $under_review;

        return $this;
    }

    public function isAnonymous(): bool
    {
        return $this->anonymous;
    }

    public function setAnonymous(bool $anonymous): static
    {
        $this->anonymous = $anonymous;

        return $this;
    }

    public function getFileName(): ?string
    {
        return $this->file_name;
    }

    public function setFileName(?string $file_name): static
    {
        $this->file_name = $file_name;

        return $this;
    }

    public function getFileSize(): ?int
    {
        return $this->file_size;
    }

    public function setFileSize(?int $file_size): static
    {
        $this->file_size = $file_size;
        return $this;
    }

    public function getDownloadCount(): int
    {
        return $this->download_count;
    }

    public function getPreviewStatus(): ?string
    {
        return $this->preview_status;
    }

    public function setPreviewStatus(?string $previewStatus): static
    {
        $this->preview_status = $previewStatus;

        return $this;
    }

    public function getOerStatus(): ?string
    {
        return $this->oer_status;
    }

    public function setOerStatus(?string $oerStatus): static
    {
        $this->oer_status = $oerStatus;

        return $this;
    }

    public function getOerRiskLevel(): ?string
    {
        return $this->oer_risk_level;
    }

    public function setOerRiskLevel(?string $oerRiskLevel): static
    {
        $this->oer_risk_level = $oerRiskLevel;

        return $this;
    }

    public function getFile(): ?File
    {
        return $this->file;
    }

    public function setFile(?File $file = null): void
    {
        $this->file = $file;

        if (null !== $file) {
            // It is required that at least one field changes if you are using doctrine
            // otherwise the event listeners won't be called and the file is lost
            $this->onPreUpdate();
        }
    }

    public function __toString(): string
    {
        return $this->getName();
    }

    public function getYear(): ?string
    {
        return $this->year;
    }

    public function setYear(?string $year): static
    {
        $this->year = $year;

        return $this;
    }

    public function getAuthor(): ?string
    {
        return $this->author;
    }

    public function setAuthor(?string $author): static
    {
        $this->author = $author;

        return $this;
    }

    /**
     * @see AcademicYear::choices() - kept as a passthrough because the admin controllers
     *      and the fixtures already call it here.
     *
     * @return array<string, string>
     */
    public static function getAcademicYearChoices(int $amountOfYears = 10, ?string $firstYear = null): array
    {
        return AcademicYear::choices($amountOfYears, $firstYear);
    }

    public function getSeafileFileId(): ?string
    {
        return $this->seafile_file_id;
    }

    public function setSeafileFileId(?string $seafile_file_id): static
    {
        $this->seafile_file_id = $seafile_file_id;
        return $this;
    }

    /**
     * @return string[]
     */
    public function getParts(): array
    {
        return $this->parts;
    }

    /**
     * @param array<int|string, mixed>|null $parts
     */
    public function setParts(?array $parts): static
    {
        $this->parts = array_values(
            array_unique(
                array_filter(
                    array_map(
                        static function (mixed $part): string {
                            if (!is_string($part)) {
                                return '';
                            }
                            $clean = trim(str_replace("\u{00A0}", ' ', $part));
                            if ($clean !== '' && class_exists(\Normalizer::class)) {
                                $normalized = \Normalizer::normalize($clean, \Normalizer::FORM_C);
                                if (is_string($normalized)) {
                                    $clean = $normalized;
                                }
                            }
                            return $clean;
                        },
                        $parts ?? []
                    ),
                    static fn(string $part): bool => $part !== ''
                )
            )
        );

        return $this;
    }

    #[Assert\Callback]
    public function validateParts(ExecutionContextInterface $context): void
    {
        if ($this->parts === [] || !isset($this->course)) {
            return;
        }

        $allowedParts = $this->course->getParts();
        foreach ($this->parts as $part) {
            if (!in_array($part, $allowedParts, true)) {
                $context->buildViolation('The course part "{{ part }}" is not valid for this course.')
                    ->setParameter('{{ part }}', $part)
                    ->atPath('parts')
                    ->addViolation();
            }
        }
    }

    /**
     * @return Collection<int, Tag>
     */
    public function getTags(): Collection
    {
        return $this->tags;
    }

    public function addTag(Tag $tag): static
    {
        if (!$this->tags->contains($tag)) {
            $this->tags->add($tag);
            $tag->addDocument($this);
        }

        return $this;
    }

    public function removeTag(Tag $tag): static
    {
        if ($this->tags->removeElement($tag)) {
            $tag->removeDocument($this);
        }

        return $this;
    }

    /**
     * Get votes for this document
     *
     * @return Collection<int, DocumentVote>
     */
    public function getVotes(): Collection
    {
        return $this->votes;
    }

    /**
     * Calculate the vote score (upvotes - downvotes) for this document
     *
     * @return int
     */
    public function getVoteScore(): int
    {
        $score = 0;
        foreach ($this->getVotes() as $vote) {
            $score += $vote->getVoteType();
        }

        return $score;
    }

    /**
     * Get a specific user's vote on this document
     *
     * @param User $user
     *
     * @return DocumentVote|null
     */
    public function getUserVote(User $user): ?DocumentVote
    {
        foreach ($this->getVotes() as $vote) {
            if ($vote->getCreator() === $user) {
                return $vote;
            }
        }

        return null;
    }

    /**
     * Get the number of upvotes
     *
     * @return int
     */
    public function getUpvoteCount(): int
    {
        $count = 0;
        foreach ($this->getVotes() as $vote) {
            if ($vote->isUpvote()) {
                $count++;
            }
        }

        return $count;
    }

    /**
     * Get the number of downvotes
     *
     * @return int
     */
    public function getDownvoteCount(): int
    {
        $count = 0;
        foreach ($this->getVotes() as $vote) {
            if ($vote->isDownvote()) {
                $count++;
            }
        }

        return $count;
    }

    /**
     * Check if a specific user has voted on this document
     *
     * @param User $user
     *
     * @return bool
     */
    public function hasUserVoted(User $user): bool
    {
        return $this->getUserVote($user) !== null;
    }

    /**
     * Add a vote to this document
     *
     * @param DocumentVote $vote
     *
     * @return static
     */
    public function addVote(DocumentVote $vote): static
    {
        if (!$this->votes->contains($vote)) {
            $this->votes->add($vote);
            $vote->setDocument($this);
        }

        return $this;
    }

    /**
     * Remove a vote from this document
     * The vote will be deleted from the database due to the orphanRemoval setting
     *
     * @param DocumentVote $vote
     *
     * @return static
     */
    public function removeVote(DocumentVote $vote): static
    {
        $this->votes->removeElement($vote);

        return $this;
    }
}
