<?php

namespace App\Entity;

use App\Repository\ToledoItemRepository;
use DateTimeImmutable;
use Doctrine\ORM\Mapping as ORM;
use Symfony\Bridge\Doctrine\Validator\Constraints\UniqueEntity;
use Symfony\Component\Uid\Uuid;
use Symfony\Component\Validator\Constraints as Assert;

/**
 * Course material on the temporary Toledo tab: a file a student downloaded from Toledo before it
 * went down, or a link to where they shared theirs.
 *
 * Anonymous by design: nothing here says who added it, not even for admins. Apart from Document,
 * so it never shows up in search, zips, course pages or notifications.
 *
 * Files sit under a random name in the documents storage (App\Service\Toledo\ToledoFileStore) and
 * are deleted with the row (App\EventListener\ToledoFileCleanup).
 */
#[ORM\Entity(repositoryClass: ToledoItemRepository::class)]
#[ORM\UniqueConstraint(name: 'uniq_toledo_item_course_hash', columns: ['course_id', 'content_hash'])]
#[UniqueEntity(fields: ['course', 'contentHash'], message: 'This course already has the same file or link.', errorPath: 'course')]
class ToledoItem extends BaseEntity
{
    public const MAX_TITLE_LENGTH = 200;

    #[ORM\ManyToOne]
    #[ORM\JoinColumn(nullable: false, onDelete: 'CASCADE')]
    private Course $course;

    /** Shown in the list; a file is downloaded under it, plus its extension. */
    #[ORM\Column(length: 255)]
    #[Assert\NotBlank]
    #[Assert\Length(max: 255)]
    private string $title;

    /** Only for links. */
    #[ORM\Column(length: 2048, nullable: true)]
    private ?string $url = null;

    /** Only for files: a UUID and the extension, if it has one. */
    #[ORM\Column(length: 64, unique: true, nullable: true)]
    private ?string $fileName = null;

    /** In bytes. */
    #[ORM\Column(nullable: true)]
    private ?int $fileSize = null;

    /**
     * SHA-256 of the file's contents or of the link, so the same thing is listed once per course
     * however many students share it. Null for documents moved here from the regular site.
     */
    #[ORM\Column(length: 64, nullable: true)]
    private ?string $contentHash = null;

    private function __construct(Course $course, string $title)
    {
        $this->course = $course;
        $this->title = mb_substr($title, 0, 255);
    }

    public static function file(
        Course $course,
        string $title,
        string $extension,
        ?int $size,
        ?string $contentHash = null,
        ?DateTimeImmutable $createdAt = null,
    ): self {
        $item = new self($course, $title);
        // A document moved here can have any extension, or none: the admin accepts every file.
        // Only what ToledoFileController's routes match is kept.
        $extension = substr((string) preg_replace('/[^a-z0-9]+/', '', strtolower($extension)), 0, 16);
        $item->fileName = Uuid::v4()->toRfc4122() . ('' !== $extension ? '.' . $extension : '');
        $item->fileSize = $size;
        $item->contentHash = $contentHash;
        if (null !== $createdAt) {
            $item->createdAt = $createdAt;
        }

        return $item;
    }

    public static function link(Course $course, string $title, string $url): self
    {
        $item = new self($course, $title);
        $item->url = $url;
        $item->contentHash = hash('sha256', $url);

        return $item;
    }

    public function getCourse(): Course
    {
        return $this->course;
    }

    /** An emptied field in the admin form leaves the item where it was. */
    public function setCourse(?Course $course): static
    {
        $this->course = $course ?? $this->course;

        return $this;
    }

    public function getTitle(): string
    {
        return $this->title;
    }

    public function setTitle(?string $title): static
    {
        $this->title = trim((string) $title);

        return $this;
    }

    public function isLink(): bool
    {
        return null !== $this->url;
    }

    public function getUrl(): ?string
    {
        return $this->url;
    }

    public function getFileName(): ?string
    {
        return $this->fileName;
    }

    public function getExtension(): ?string
    {
        return pathinfo((string) $this->fileName, PATHINFO_EXTENSION) ?: null;
    }

    public function getFileSize(): ?int
    {
        return $this->fileSize;
    }

    public function getContentHash(): ?string
    {
        return $this->contentHash;
    }

    public function __toString(): string
    {
        return $this->title;
    }
}
