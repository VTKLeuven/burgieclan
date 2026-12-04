<?php

namespace App\Entity;

use App\Repository\UserRepository;
use DateTimeImmutable;
use Doctrine\Common\Collections\ArrayCollection;
use Doctrine\Common\Collections\Collection;
use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;
use League\OAuth2\Client\Token\AccessToken;
use Symfony\Component\Security\Core\User\PasswordAuthenticatedUserInterface;
use Symfony\Component\Security\Core\User\UserInterface;
use Symfony\Component\Validator\Constraints as Assert;

#[ORM\Entity(repositoryClass: UserRepository::class)]
#[ORM\Table(name: 'burgieclan_user')]
#[ORM\Index(columns: ['last_login_at'])]
class User extends BaseEntity implements UserInterface, PasswordAuthenticatedUserInterface
{
    // We can use constants for roles to find usages all over the application rather
    // than doing a full-text search on the "ROLE_" string.
    // It also prevents from making typo errors.
    final public const ROLE_USER = 'ROLE_USER';
    final public const ROLE_ADMIN = 'ROLE_ADMIN';
    final public const ROLE_MODERATOR = 'ROLE_MODERATOR';
    final public const ROLE_SUPER_ADMIN = 'ROLE_SUPER_ADMIN';

    #[ORM\Column(type: Types::STRING)]
    #[Assert\NotBlank]
    private string $fullName;

    #[ORM\Column(type: Types::STRING, unique: true)]
    #[Assert\NotBlank]
    #[Assert\Length(min: 2, max: 50)]
    private string $username;

    #[ORM\Column(type: Types::STRING, unique: true)]
    #[Assert\Email]
    private string $email;

    #[ORM\Column(type: Types::STRING)]
    private string $password;

    /**
     * @var string|null $plainPassword
     * This variable contains the plaintext password during creation. It is needed for the @see UserFactory
     * This isn't saved in the database.
     */
    private ?string $plainPassword = null;

    /**
     * Roles assigned inside Burgieclan itself, through the admin panel.
     *
     * These are the local overrides: they can only add to what VTK grants, never
     * take away. Kept separate from @see $ssoRoles so a resync never wipes a role
     * a moderator handed out here, and so ROLE_SUPER_ADMIN can stay local-only.
     *
     * @var string[]
     */
    #[ORM\Column(type: Types::JSON)]
    private array $roles = [];

    /**
     * Roles derived from the `permissions` claim on VTK's /oauth2/userinfo during
     * the last login where VTK actually answered.
     *
     * Persisted rather than resolved per request on purpose: when VTK is
     * unreachable the previous value stays put, so a moderator does not silently
     * lose their rights over one failed HTTP call. See FluxusRoleSynchronizer.
     *
     * @var string[]
     */
    #[ORM\Column(type: Types::JSON, options: ['default' => '[]'])]
    private array $ssoRoles = [];

    /**
     * The OIDC subject identifier from VTK, stable across email changes.
     *
     * Nullable because accounts that predate the VTK SSO switch only get it filled
     * in on their first login through VTK; after that it is the primary way an
     * account is matched.
     */
    #[ORM\Column(type: Types::STRING, unique: true, nullable: true)]
    private ?string $fluxusSub = null;

    /**
     * Study years reported by VTK (`vtk:study_years`, e.g. `BACHELOR_1`, `MASTER_2`).
     * Updated on every Fluxus SSO login so analytics reflect each student's current year.
     *
     * @var list<string>
     */
    #[ORM\Column(type: Types::JSON, options: ['default' => '[]'])]
    private array $studyYears = [];

    /**
     * Study programmes reported by VTK (`vtk:study_programmes`, e.g. `COMPUTER_SCIENCE`).
     * Updated on every Fluxus SSO login.
     *
     * @var list<string>
     */
    #[ORM\Column(type: Types::JSON, options: ['default' => '[]'])]
    private array $studyProgrammes = [];

    /**
     * Timestamp of the user's most recent Fluxus SSO login.
     */
    #[ORM\Column(type: Types::DATETIME_IMMUTABLE, nullable: true)]
    private ?DateTimeImmutable $lastLoginAt = null;

    /**
     * @var string|null
     */
    #[ORM\Column(type: Types::JSON, nullable: true)]
    private ?string $accesstoken;

    /**
     * @var Collection<int, Program>
     */
    #[ORM\ManyToMany(targetEntity: Program::class)]
    #[ORM\JoinTable(name: 'favorite_user_program')]
    private Collection $favoritePrograms;

    /**
     * @var Collection<int, Module>
     */
    #[ORM\ManyToMany(targetEntity: Module::class)]
    #[ORM\JoinTable(name: 'favorite_user_module')]
    private Collection $favoriteModules;

    /**
     * @var Collection<int, Course>
     */
    #[ORM\ManyToMany(targetEntity: Course::class)]
    #[ORM\JoinTable(name: 'favorite_user_course')]
    private Collection $favoriteCourses;

    /**
     * @var Collection<int, Document>
     */
    #[ORM\ManyToMany(targetEntity: Document::class)]
    #[ORM\JoinTable(name: 'favorite_user_document')]
    private Collection $favoriteDocuments;

    /**
     * Courses among the favourites whose notifications this user switched off. A favourite course
     * is followed; this is the exception, so a course starred later starts out followed.
     *
     * @var Collection<int, Course>
     */
    #[ORM\ManyToMany(targetEntity: Course::class)]
    #[ORM\JoinTable(name: 'notification_muted_course')]
    #[ORM\JoinColumn(onDelete: 'CASCADE')]
    #[ORM\InverseJoinColumn(onDelete: 'CASCADE')]
    private Collection $mutedCourses;

    /**
     * Indicates if the user wants uploads/comments to be anonymous by default.
     */
    #[ORM\Column(type: Types::BOOLEAN, options: ['default' => false])]
    private bool $defaultAnonymous = false;

    /**
     * @var Collection<int, UserDocumentView>
     */
    #[ORM\OneToMany(mappedBy: 'user', targetEntity: UserDocumentView::class)]
    private Collection $viewedDocuments;

    /**
     * @var Collection<int, DocumentVote>
     */
    #[ORM\OneToMany(
        mappedBy: 'creator',
        targetEntity: DocumentVote::class,
        cascade: ['remove'],
        orphanRemoval: true
    )]
    private Collection $documentVotes;

    /**
     * @var Collection<int, DocumentCommentVote>
     */
    #[ORM\OneToMany(
        mappedBy: 'creator',
        targetEntity: DocumentCommentVote::class,
        cascade: ['remove'],
        orphanRemoval: true
    )]
    private Collection $documentCommentVotes;

    /**
     * @var Collection<int, CourseCommentVote>
     */
    #[ORM\OneToMany(
        mappedBy: 'creator',
        targetEntity: CourseCommentVote::class,
        cascade: ['remove'],
        orphanRemoval: true
    )]
    private Collection $courseCommentVotes;

    public function __construct()
    {
        $this->favoritePrograms = new ArrayCollection();
        $this->favoriteModules = new ArrayCollection();
        $this->favoriteCourses = new ArrayCollection();
        $this->favoriteDocuments = new ArrayCollection();
        $this->mutedCourses = new ArrayCollection();
        $this->viewedDocuments = new ArrayCollection();
        $this->documentVotes = new ArrayCollection();
        $this->documentCommentVotes = new ArrayCollection();
        $this->courseCommentVotes = new ArrayCollection();
    }

    public function setFullName(string $fullName): void
    {
        $this->fullName = $fullName;
    }

    public function getFullName(): string
    {
        return $this->fullName;
    }

    public function getUserIdentifier(): string
    {
        return (string) $this->username;
    }

    public function getUsername(): string
    {
        return $this->getUserIdentifier();
    }

    public function setUsername(string $username): void
    {
        $this->username = $username;
    }

    public function getEmail(): string
    {
        return $this->email;
    }

    public function setEmail(string $email): void
    {
        $this->email = $email;
    }

    public function getPassword(): string
    {
        return $this->password;
    }

    public function setPassword(string $password): void
    {
        $this->password = $password;
    }

    public function getPlainPassword(): ?string
    {
        return $this->plainPassword;
    }

    public function setPlainPassword(string $plainPassword): void
    {
        $this->plainPassword = $plainPassword;
    }

    /**
     * Returns the roles or permissions granted to the user for security.
     *
     * The union of what VTK grants and what was assigned locally. Union-only and
     * never subtraction, so there is never a question of which side wins: both can
     * grant, neither can revoke the other.
     */
    public function getRoles(): array
    {
        $roles = array_merge($this->roles, $this->ssoRoles);

        // guarantees that a user always has at least one role for security
        if (empty($roles)) {
            $roles[] = self::ROLE_USER;
        }

        return array_values(array_unique($roles));
    }

    /**
     * The locally assigned roles only, without the ones VTK granted.
     *
     * Anything editing the local roles has to go through the `localRoles` property
     * rather than `roles`: a form bound to `roles` reads back through getRoles(),
     * which returns the union, and would write the VTK-granted roles into the local
     * column on save — making them permanent and unrevokable. UserCrudController
     * binds to this pair for exactly that reason. @see getRoles() for the effective
     * set.
     *
     * @return string[]
     */
    public function getLocalRoles(): array
    {
        return $this->roles;
    }

    /**
     * @param string[] $localRoles
     */
    public function setLocalRoles(array $localRoles): void
    {
        $this->setRoles($localRoles);
    }

    /**
     * @param string[] $roles
     */
    public function setRoles(array $roles): void
    {
        $this->roles = array_values(array_unique($roles));
    }

    /**
     * @return string[]
     */
    public function getSsoRoles(): array
    {
        return $this->ssoRoles;
    }

    /**
     * @param string[] $ssoRoles
     */
    public function setSsoRoles(array $ssoRoles): void
    {
        $this->ssoRoles = array_values(array_unique($ssoRoles));
    }

    public function getFluxusSub(): ?string
    {
        return $this->fluxusSub;
    }

    public function setFluxusSub(?string $fluxusSub): void
    {
        $this->fluxusSub = $fluxusSub;
    }

    /**
     * @return list<string>
     */
    public function getStudyYears(): array
    {
        return $this->studyYears;
    }

    /**
     * @param list<string> $studyYears
     */
    public function setStudyYears(array $studyYears): void
    {
        $this->studyYears = array_values(array_unique($studyYears));
    }

    /**
     * @return list<string>
     */
    public function getStudyProgrammes(): array
    {
        return $this->studyProgrammes;
    }

    /**
     * @param list<string> $studyProgrammes
     */
    public function setStudyProgrammes(array $studyProgrammes): void
    {
        $this->studyProgrammes = array_values(array_unique($studyProgrammes));
    }

    public function getLastLoginAt(): ?DateTimeImmutable
    {
        return $this->lastLoginAt;
    }

    public function setLastLoginAt(?DateTimeImmutable $lastLoginAt): void
    {
        $this->lastLoginAt = $lastLoginAt;
    }

    /**
     * @return AccessToken|null
     */
    public function getAccesstoken(): ?AccessToken
    {
        return $this->accesstoken ? new AccessToken(json_decode($this->accesstoken, true)) : null;
    }

    /**
     * @param AccessToken|string $accesstoken
     */
    public function setAccesstoken(AccessToken|string $accesstoken): void
    {
        $this->accesstoken = json_encode($accesstoken);
    }

    /**
     * Returns the salt that was originally used to encode the password.
     *
     * {@inheritdoc}
     */
    public function getSalt(): ?string
    {
        // We're using bcrypt in security.yaml to encode the password, so
        // the salt value is built-in and you don't have to generate one
        // See https://en.wikipedia.org/wiki/Bcrypt

        return null;
    }

    /**
     * @return array{int|null, string|null, string|null}
     */
    public function __serialize(): array
    {
        // add $this->salt too if you don't use Bcrypt or Argon2i
        return [$this->id, $this->username, $this->password];
    }

    /**
     * @param array{int|null, string, string} $data
     */
    public function __unserialize(array $data): void
    {
        // add $this->salt too if you don't use Bcrypt or Argon2i
        [$this->id, $this->username, $this->password] = $data;
    }

    public function __toString(): string
    {
        return $this->getFullName();
    }

    /**
     * Returns the available roles for a user.
     */
    public static function getAvailableRoles(): array
    {
        return array(self::ROLE_USER, self::ROLE_ADMIN, self::ROLE_MODERATOR, self::ROLE_SUPER_ADMIN);
    }

    public function getFavoritePrograms(): Collection
    {
        return $this->favoritePrograms;
    }

    public function addFavoriteProgram(Program $program): self
    {
        if (!$this->favoritePrograms->contains($program)) {
            $this->favoritePrograms->add($program);
        }

        return $this;
    }

    public function removeFavoriteProgram(Program $program): self
    {
        $this->favoritePrograms->removeElement($program);

        return $this;
    }

    public function getFavoriteModules(): Collection
    {
        return $this->favoriteModules;
    }

    public function addFavoriteModule(Module $module): self
    {
        if (!$this->favoriteModules->contains($module)) {
            $this->favoriteModules->add($module);
        }

        return $this;
    }

    public function removeFavoriteModule(Module $module): self
    {
        $this->favoriteModules->removeElement($module);

        return $this;
    }

    public function getFavoriteCourses(): Collection
    {
        return $this->favoriteCourses;
    }

    public function addFavoriteCourse(Course $course): self
    {
        if (!$this->favoriteCourses->contains($course)) {
            $this->favoriteCourses->add($course);
        }

        return $this;
    }

    public function removeFavoriteCourse(Course $course): self
    {
        $this->favoriteCourses->removeElement($course);

        return $this;
    }

    public function getFavoriteDocuments(): Collection
    {
        return $this->favoriteDocuments;
    }

    public function addFavoriteDocument(Document $document): self
    {
        if (!$this->favoriteDocuments->contains($document)) {
            $this->favoriteDocuments->add($document);
        }

        return $this;
    }

    public function removeFavoriteDocument(Document $document): self
    {
        $this->favoriteDocuments->removeElement($document);

        return $this;
    }

    /**
     * @return Collection<int, Course>
     */
    public function getMutedCourses(): Collection
    {
        return $this->mutedCourses;
    }

    public function muteCourse(Course $course): self
    {
        if (!$this->mutedCourses->contains($course)) {
            $this->mutedCourses->add($course);
        }

        return $this;
    }

    public function unmuteCourse(Course $course): self
    {
        $this->mutedCourses->removeElement($course);

        return $this;
    }

    public function isDefaultAnonymous(): bool
    {
        return $this->defaultAnonymous;
    }

    public function setDefaultAnonymous(bool $defaultAnonymous): static
    {
        $this->defaultAnonymous = $defaultAnonymous;

        return $this;
    }

    /**
     * @return Collection<int, UserDocumentView>
     */
    public function getViewedDocuments(): Collection
    {
        return $this->viewedDocuments;
    }

    public function addViewedDocument(UserDocumentView $viewedDocument): static
    {
        if (!$this->viewedDocuments->contains($viewedDocument)) {
            $this->viewedDocuments->add($viewedDocument);
            $viewedDocument->setUser($this);
        }

        return $this;
    }

    public function removeViewedDocument(UserDocumentView $viewedDocument): static
    {
        if ($this->viewedDocuments->removeElement($viewedDocument)) {
            $this->viewedDocuments->removeElement($viewedDocument);
        }

        return $this;
    }

    public function getVotes(): Collection
    {
        $allVotes = new ArrayCollection();

        foreach ($this->getDocumentVotes() as $vote) {
            $allVotes->add($vote);
        }

        foreach ($this->getDocumentCommentVotes() as $vote) {
            $allVotes->add($vote);
        }

        foreach ($this->getCourseCommentVotes() as $vote) {
            $allVotes->add($vote);
        }

        return $allVotes;
    }

    public function addVote(AbstractVote $vote): self
    {
        switch (true) {
            case $vote instanceof DocumentVote:
                $this->addDocumentVote($vote);
                break;
            case $vote instanceof DocumentCommentVote:
                $this->addDocumentCommentVote($vote);
                break;
            case $vote instanceof CourseCommentVote:
                $this->addCourseCommentVote($vote);
                break;
        }

        return $this;
    }

    public function removeVote(AbstractVote $vote): self
    {
        switch (true) {
            case $vote instanceof DocumentVote:
                $this->removeDocumentVote($vote);
                break;
            case $vote instanceof DocumentCommentVote:
                $this->removeDocumentCommentVote($vote);
                break;
            case $vote instanceof CourseCommentVote:
                $this->removeCourseCommentVote($vote);
                break;
        }

        return $this;
    }

    public function getDocumentVotes(): Collection
    {
        return $this->documentVotes;
    }

    public function addDocumentVote(DocumentVote $documentVote): self
    {
        if (!$this->documentVotes->contains($documentVote)) {
            $this->documentVotes->add($documentVote);

            $documentVote->setCreator($this);
        }

        return $this;
    }

    public function removeDocumentVote(DocumentVote $documentVote): self
    {
        if ($this->documentVotes->contains($documentVote)) {
            $this->documentVotes->removeElement($documentVote);
        }

        return $this;
    }

    public function getDocumentCommentVotes(): Collection
    {
        return $this->documentCommentVotes;
    }

    public function addDocumentCommentVote(DocumentCommentVote $documentCommentVote): self
    {
        if (!$this->documentCommentVotes->contains($documentCommentVote)) {
            $this->documentCommentVotes->add($documentCommentVote);

            $documentCommentVote->setCreator($this);
        }

        return $this;
    }

    public function removeDocumentCommentVote(DocumentCommentVote $documentCommentVote): self
    {
        if ($this->documentCommentVotes->contains($documentCommentVote)) {
            $this->documentCommentVotes->removeElement($documentCommentVote);
        }

        return $this;
    }

    public function getCourseCommentVotes(): Collection
    {
        return $this->courseCommentVotes;
    }

    public function addCourseCommentVote(CourseCommentVote $courseCommentVote): self
    {
        if (!$this->courseCommentVotes->contains($courseCommentVote)) {
            $this->courseCommentVotes->add($courseCommentVote);

            $courseCommentVote->setCreator($this);
        }

        return $this;
    }

    public function removeCourseCommentVote(CourseCommentVote $courseCommentVote): self
    {
        if ($this->courseCommentVotes->contains($courseCommentVote)) {
            $this->courseCommentVotes->removeElement($courseCommentVote);
        }

        return $this;
    }
}
