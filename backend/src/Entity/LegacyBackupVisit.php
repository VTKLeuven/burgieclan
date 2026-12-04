<?php

namespace App\Entity;

use App\Repository\LegacyBackupVisitRepository;
use DateTimeImmutable;
use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;

/**
 * Synced visitor activity from the legacy Seafile backup (`burgieclan-backup.vtk.be`).
 *
 * One row per Seafile user identifier (normalised lowercase email or username), pushed
 * periodically from the backup VM. Kept even when the identifier has no matching account
 * on the new Burgieclan (`$user === null`), so the analytics dashboard can distinguish
 * direct-only visitors from people who also use the new site.
 */
#[ORM\Entity(repositoryClass: LegacyBackupVisitRepository::class)]
#[ORM\Index(columns: ['last_seen_at'])]
#[ORM\Index(columns: ['user_id'])]
#[ORM\UniqueConstraint(name: 'uniq_legacy_backup_visit_identifier', columns: ['identifier'])]
class LegacyBackupVisit extends BaseEntity
{
    #[ORM\Column(type: Types::STRING, length: 255)]
    private string $identifier;

    #[ORM\ManyToOne]
    #[ORM\JoinColumn(nullable: true, onDelete: 'SET NULL')]
    private ?User $user = null;

    #[ORM\Column(options: ['default' => 1])]
    private int $loginCount = 1;

    #[ORM\Column(type: Types::DATETIME_IMMUTABLE)]
    private DateTimeImmutable $firstSeenAt;

    #[ORM\Column(type: Types::DATETIME_IMMUTABLE)]
    private DateTimeImmutable $lastSeenAt;

    #[ORM\Column(type: Types::DATETIME_IMMUTABLE)]
    private DateTimeImmutable $syncedAt;

    public function __construct(
        string $identifier,
        DateTimeImmutable $firstSeenAt,
        DateTimeImmutable $lastSeenAt,
        DateTimeImmutable $syncedAt,
        int $loginCount = 1,
        ?User $user = null,
    ) {
        $this->identifier = strtolower(trim($identifier));
        $this->firstSeenAt = $firstSeenAt;
        $this->lastSeenAt = $lastSeenAt;
        $this->syncedAt = $syncedAt;
        $this->loginCount = max(1, $loginCount);
        $this->user = $user;
    }

    public function getIdentifier(): string
    {
        return $this->identifier;
    }

    public function getUser(): ?User
    {
        return $this->user;
    }

    public function setUser(?User $user): void
    {
        $this->user = $user;
    }

    public function getLoginCount(): int
    {
        return $this->loginCount;
    }

    public function getFirstSeenAt(): DateTimeImmutable
    {
        return $this->firstSeenAt;
    }

    public function getLastSeenAt(): DateTimeImmutable
    {
        return $this->lastSeenAt;
    }

    public function getSyncedAt(): DateTimeImmutable
    {
        return $this->syncedAt;
    }

    public function __toString(): string
    {
        return sprintf('%s (%d logins)', $this->identifier, $this->loginCount);
    }
}
