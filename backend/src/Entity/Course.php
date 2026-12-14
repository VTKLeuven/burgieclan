<?php

namespace App\Entity;

use App\Repository\CourseRepository;
use Doctrine\Common\Collections\ArrayCollection;
use Doctrine\Common\Collections\Collection;
use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;
use Symfony\Component\Validator\Constraints as Assert;

/**
 * Defines the properties of the Course entity to represent the application courses.
 * See https://burgieclan.atlassian.net/wiki/spaces/Burgieclan/pages/8192123/Vakkenbeheer
 *
 * @author Pedro Devogelaere <pedro.devogelaere@vtk.be>
 */
#[ORM\Entity(repositoryClass: CourseRepository::class)]
#[ORM\Table(name: 'course')]
class Course extends BaseEntity
{
    final public const SEMESTERS = [
        'Semester 1' => 'Semester 1',
        'Semester 2' => 'Semester 2',
    ];

    /**
     * Display name: the title in the course's own language of instruction ($language), as the KU
     * Leuven onderwijsaanbod lists it — whatever the language of the programme or of the reader.
     * Kept as the single non-null name so search, admin lists and every API consumer can use it.
     */
    #[ORM\Column(type: Types::STRING, length: 255)]
    #[Assert\NotBlank]
    private string $name;

    /**
     * The Dutch and English titles KU Leuven publishes for this course.
     *
     * A course carries both: of the 86 courses in Master of Materials Engineering all 86 have an NL
     * and an EN title, and 79 of those differ ("Gedistribueerde systemen" / "Distributed Systems"
     * for H0N08A). Storing only one meant the import language decided it — and since 66 courses in
     * this database belong to more than one programme, importing one programme in Dutch silently
     * renamed the same course inside an English-taught one. Whichever import ran last won.
     *
     * Nullable because a programme may publish only one language; getCatalogName() falls back to
     * $name, so a missing translation degrades to what we already showed.
     */
    #[ORM\Column(type: Types::STRING, length: 255, nullable: true)]
    private ?string $nameNl = null;

    #[ORM\Column(type: Types::STRING, length: 255, nullable: true)]
    private ?string $nameEn = null;

    #[ORM\Column(type: Types::STRING, length: 255, unique: true)]
    #[Assert\NotBlank]
    #[Assert\Length(6)]
    private string $code;

    #[ORM\Column(type: Types::JSON, nullable: true)]
    private ?array $professors = [];

    #[ORM\Column(type: Types::JSON, nullable: true)]
    private ?array $semesters = [];

    /**
     * @var string[]
     */
    #[ORM\Column(type: Types::JSONB, options: ['default' => '[]'])]
    private array $parts = [];

    #[ORM\Column(type: Types::STRING, length: 7)]
    #[Assert\NotBlank]
    #[Assert\Choice(choices: ['nl', 'en'], message: 'Choose a valid language.')]
    private string $language;

    #[ORM\Column(nullable: true)]
    #[Assert\Positive]
    private ?int $credits = null;

    /**
     * @var Collection<int, self>
     */
    #[ORM\ManyToMany(targetEntity: self::class, inversedBy: 'newCourses')]
    private Collection $oldCourses;

    /**
     * @var Collection<int, self>
     */
    #[ORM\ManyToMany(targetEntity: self::class, mappedBy: 'oldCourses')]
    private Collection $newCourses;

    /**
     * @var Collection<int, Module>
     */
    #[ORM\ManyToMany(targetEntity: Module::class, mappedBy: 'courses')]
    private Collection $modules;

    /**
     * @var Collection<int, CourseComment>
     */
    #[ORM\OneToMany(mappedBy: 'course', targetEntity: CourseComment::class, orphanRemoval: true)]
    /**
     * Newest academic year first; oldest comment first inside a year.
     *
     * The two directions differ on purpose. Descending years put the years people still
     * care about at the top, while ascending inside a year is natural reading order and,
     * for comments migrated from the course wiki, preserves the source order of a section's
     * bullets - 91.6% of the imported rows share a createdAt with a sibling, so `id` is what
     * actually orders them and reversing it would reverse every migrated section.
     *
     * Comments with no academic year are moved to the end afterwards, in
     * CourseEntityToApiMapper: Doctrine rejects "DESC NULLS LAST" here, and Postgres sorts
     * nulls first on a descending order, which would float year-less comments to the top.
     */
    #[ORM\OrderBy(['academicYear' => 'DESC', 'createdAt' => 'ASC', 'id' => 'ASC'])]
    private Collection $courseComments;

    /**
     * Symmetric, but mapped unidirectionally: Doctrine has no symmetric self-reference, so
     * addIdenticalCourse() and removeIdenticalCourse() keep both directions as separate rows.
     *
     * @var Collection<int, self>
     */
    #[ORM\ManyToMany(targetEntity: self::class)]
    #[ORM\JoinTable(name: "course_identical_courses")]
    private Collection $identicalCourses;

    public function __construct()
    {
        $this->oldCourses = new ArrayCollection();
        $this->newCourses = new ArrayCollection();
        $this->courseComments = new ArrayCollection();
        $this->modules = new ArrayCollection();
        $this->identicalCourses = new ArrayCollection();
    }

    public function __toString(): string
    {
        return sprintf('%s (%s)', $this->getName(), $this->getCode());
    }

    public function getName(): string
    {
        return $this->name;
    }

    public function setName(string $name): self
    {
        $this->name = $name;

        return $this;
    }

    public function getNameNl(): ?string
    {
        return $this->nameNl;
    }

    public function setNameNl(?string $nameNl): self
    {
        $this->nameNl = $nameNl;

        return $this;
    }

    public function getNameEn(): ?string
    {
        return $this->nameEn;
    }

    public function setNameEn(?string $nameEn): self
    {
        $this->nameEn = $nameEn;

        return $this;
    }

    /**
     * The title in the course's own language of instruction, falling back to $name when KU Leuven
     * publishes none in that language. This is the only title to show, to every reader.
     */
    public function getCatalogName(): string
    {
        $title = $this->language === 'en' ? $this->nameEn : $this->nameNl;

        return $title !== null && $title !== '' ? $title : $this->name;
    }

    public function getModules(): Collection
    {
        return $this->modules;
    }

    public function setModules(Collection $modules): self
    {
        $this->modules = $modules;

        return $this;
    }

    public function getProfessors(): array
    {
        return $this->professors ?? [];
    }

    public function setProfessors(?array $professors): static
    {
        $this->professors = $professors;

        return $this;
    }

    public function getSemesters(): array
    {
        return $this->semesters ?? [];
    }

    public function setSemesters(?array $semesters): self
    {
        $this->semesters = $semesters;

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
    public function setParts(?array $parts): self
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

    public function getLanguage(): string
    {
        return $this->language;
    }

    public function setLanguage(string $language): self
    {
        $this->language = $language;

        return $this;
    }

    public function getCode(): string
    {
        return $this->code;
    }

    public function setCode(string $code): self
    {
        $this->code = $code;

        return $this;
    }

    /**
     * @return Collection<int, self>
     */
    public function getOldCourses(): Collection
    {
        return $this->oldCourses;
    }

    public function addOldCourse(self $oldCourse): self
    {
        if (!$this->oldCourses->contains($oldCourse)) {
            $this->oldCourses->add($oldCourse);
            $oldCourse->addNewCourse($this);
        }

        return $this;
    }

    public function removeOldCourse(self $oldCourse): self
    {
        if ($this->oldCourses->removeElement($oldCourse)) {
            $oldCourse->removeNewCourse($this);
        }
        return $this;
    }

    /**
     * @return Collection<int, self>
     */
    public function getNewCourses(): Collection
    {
        return $this->newCourses;
    }

    public function addNewCourse(self $newCourse): self
    {
        if (!$this->newCourses->contains($newCourse)) {
            $this->newCourses->add($newCourse);
            $newCourse->addOldCourse($this);
        }

        return $this;
    }

    public function removeNewCourse(self $newCourse): self
    {
        if ($this->newCourses->removeElement($newCourse)) {
            $newCourse->removeOldCourse($this);
        }

        return $this;
    }

    public function getCredits(): ?int
    {
        return $this->credits;
    }

    public function setCredits(?int $credits): self
    {
        $this->credits = $credits;

        return $this;
    }

    /**
     * @return Collection<int, CourseComment>
     */
    public function getCourseComments(): Collection
    {
        return $this->courseComments;
    }

    public function addCourseComment(CourseComment $courseComment): self
    {
        if (!$this->courseComments->contains($courseComment)) {
            $this->courseComments->add($courseComment);
            $courseComment->setCourse($this);
        }

        return $this;
    }

    public function addModule(Module $module): self
    {
        if (!$this->modules->contains($module)) {
            $this->modules->add($module);
            $module->addCourse($this);
        }

        return $this;
    }

    public function removeCourseComment(CourseComment $courseComment): self
    {
        $this->courseComments->removeElement($courseComment);

        return $this;
    }

    public function removeModule(Module $module): self
    {
        if ($this->modules->removeElement($module)) {
            $module->removeCourse($this);
        }

        return $this;
    }

    /**
     * @return Collection<int, self>
     */
    public function getIdenticalCourses(): Collection
    {
        return $this->identicalCourses;
    }

    public function addIdenticalCourse(self $course): self
    {
        if (!$this->identicalCourses->contains($course)) {
            $this->identicalCourses[] = $course;
            $course->addIdenticalCourse($this); // Mirror the relation on the other course
        }

        return $this;
    }

    public function removeIdenticalCourse(self $course): self
    {
        if ($this->identicalCourses->removeElement($course)) {
            $course->removeIdenticalCourse($this);
        }

        return $this;
    }
}
