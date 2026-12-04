<?php

namespace App\Entity;

use App\Repository\CourseCommentRepository;
use Doctrine\Common\Collections\ArrayCollection;
use Doctrine\Common\Collections\Collection;
use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;
use Symfony\Component\Validator\Constraints as Assert;
use Symfony\Component\Validator\Context\ExecutionContextInterface;

#[ORM\Entity(repositoryClass: CourseCommentRepository::class)]
class CourseComment extends AbstractComment implements VotableInterface
{
    #[ORM\ManyToOne(inversedBy: 'courseComments')]
    #[ORM\JoinColumn(nullable: false)]
    private Course $course;

    #[ORM\ManyToOne]
    #[ORM\JoinColumn(nullable: false)]
    private CommentCategory $category;

    /**
     * Which academic year this comment is about, e.g. "2024 - 2025".
     *
     * Not the same thing as createdAt: a comment migrated from the old course wiki was
     * written years before it was imported, and one written today may describe last year.
     * Nullable because the wiki could not always be read for a year, and because a comment
     * without one is still worth keeping - it just sorts last.
     */
    #[ORM\Column(length: 11, nullable: true)]
    private ?string $academicYear = null;

    /**
     * @var string[]
     */
    #[ORM\Column(type: Types::JSONB, options: ['default' => '[]'])]
    private array $parts = [];

    /**
     * @var Collection<int, CourseCommentVote>
     */
    #[ORM\OneToMany(
        mappedBy: 'courseComment',
        targetEntity: CourseCommentVote::class,
        cascade: ['persist', 'remove'],
        orphanRemoval: true
    )]
    private Collection $votes;

    public function __construct(User $creator)
    {
        parent::__construct($creator);
        $this->votes = new ArrayCollection();
    }

    public function __toString(): string
    {
        return sprintf('%s (%s)', $this->getContent(), $this->getCourse()->getName());
    }

    public function getCourse(): Course
    {
        return $this->course;
    }

    public function setCourse(Course $course): self
    {
        $this->course = $course;

        return $this;
    }

    public function getCategory(): CommentCategory
    {
        return $this->category;
    }

    public function getAcademicYear(): ?string
    {
        return $this->academicYear;
    }

    public function setAcademicYear(?string $academicYear): static
    {
        $this->academicYear = $academicYear;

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

    public function setCategory(CommentCategory $category): self
    {
        $this->category = $category;

        return $this;
    }

    /**
     * Get votes for this course comment
     *
     * @return Collection<int, CourseCommentVote>
     */
    public function getVotes(): Collection
    {
        return $this->votes;
    }

    /**
     * Calculate the vote score (upvotes - downvotes) for this course comment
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
     * Get a specific user's vote on this course comment
     *
     * @param User $user
     *
     * @return CourseCommentVote|null
     */
    public function getUserVote(User $user): ?CourseCommentVote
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
     * Check if a specific user has voted on this course comment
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
     * Add a vote to this course comment
     *
     * @param CourseCommentVote $vote
     *
     * @return static
     */
    public function addVote(CourseCommentVote $vote): static
    {
        if (!$this->votes->contains($vote)) {
            $this->votes->add($vote);
            $vote->setCourseComment($this);
        }

        return $this;
    }

    /**
     * Remove a vote from this course comment
     *
     * @param CourseCommentVote $vote
     *
     * @return static
     */
    public function removeVote(CourseCommentVote $vote): static
    {
        $this->votes->removeElement($vote);

        return $this;
    }
}
