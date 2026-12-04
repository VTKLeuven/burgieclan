<?php

namespace App\Controller\Api;

use App\Repository\LegacyBackupVisitRepository;
use App\Service\Analytics\LegacyBackupSyncSignature;
use DateTimeImmutable;
use Exception;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Routing\Attribute\Route;

/**
 * Receives periodic Seafile usage snapshots pushed from the legacy backup VM
 * (`burgieclan-backup.vtk.be`, see scripts/legacy-backup-sync/).
 *
 * Authenticated by HMAC-SHA256 (LegacyBackupSyncSignature) rather than a user JWT.
 */
final class LegacyBackupSyncController extends AbstractController
{
    public const MAX_VISITORS_PER_BATCH = 20000;
    public const MAX_PAYLOAD_BYTES = 10 * 1024 * 1024;

    public function __construct(
        private readonly LegacyBackupSyncSignature $signature,
        private readonly LegacyBackupVisitRepository $repository,
    ) {}

    #[Route('/api/analytics/legacy-backup-sync', name: 'api_legacy_backup_sync', methods: ['POST'])]
    public function __invoke(Request $request): JsonResponse
    {
        if (!$this->signature->isConfigured()) {
            return new JsonResponse(
                ['detail' => 'Legacy backup sync is not configured.'],
                Response::HTTP_SERVICE_UNAVAILABLE
            );
        }

        if (!$this->signature->isValid($request)) {
            return new JsonResponse(['detail' => 'Invalid signature.'], Response::HTTP_UNAUTHORIZED);
        }

        $raw = $request->getContent();
        if (strlen($raw) > self::MAX_PAYLOAD_BYTES) {
            return new JsonResponse(['detail' => 'Payload too large.'], Response::HTTP_REQUEST_ENTITY_TOO_LARGE);
        }

        $payload = json_decode($raw, true);
        if (!is_array($payload) || !is_array($payload['visitors'] ?? null)) {
            return new JsonResponse(
                ['detail' => 'Expected JSON body with a "visitors" array.'],
                Response::HTTP_BAD_REQUEST
            );
        }

        if (count($payload['visitors']) > self::MAX_VISITORS_PER_BATCH) {
            return new JsonResponse(
                ['detail' => sprintf('At most %d visitors per batch.', self::MAX_VISITORS_PER_BATCH)],
                Response::HTTP_BAD_REQUEST
            );
        }

        $deduped = [];
        $skipped = 0;

        foreach ($payload['visitors'] as $entry) {
            if (!is_array($entry)) {
                ++$skipped;
                continue;
            }

            $identifierRaw = $entry['identifier'] ?? null;
            $lastSeenRaw = $entry['last_seen_at'] ?? null;
            if (!is_string($identifierRaw) || !is_string($lastSeenRaw)) {
                ++$skipped;
                continue;
            }

            $identifier = strtolower(trim($identifierRaw));
            if ($identifier === '' || strlen($identifier) > 255) {
                ++$skipped;
                continue;
            }

            $lastSeenAt = $this->parseTimestamp($lastSeenRaw);
            if ($lastSeenAt === null) {
                ++$skipped;
                continue;
            }

            $firstSeenAt = $lastSeenAt;
            if (isset($entry['first_seen_at']) && is_string($entry['first_seen_at'])) {
                $parsedFirst = $this->parseTimestamp($entry['first_seen_at']);
                if ($parsedFirst !== null && $parsedFirst < $lastSeenAt) {
                    $firstSeenAt = $parsedFirst;
                }
            }

            $loginCount = null;
            if (isset($entry['login_count']) && is_int($entry['login_count']) && $entry['login_count'] > 0) {
                $loginCount = $entry['login_count'];
            }

            if (isset($deduped[$identifier])) {
                $existing = $deduped[$identifier];
                $deduped[$identifier] = [
                    'identifier' => $identifier,
                    'firstSeenAt' => $firstSeenAt < $existing['firstSeenAt'] ? $firstSeenAt : $existing['firstSeenAt'],
                    'lastSeenAt' => $lastSeenAt > $existing['lastSeenAt'] ? $lastSeenAt : $existing['lastSeenAt'],
                    'loginCount' => $loginCount !== null && $existing['loginCount'] !== null
                        ? max($loginCount, $existing['loginCount'])
                        : ($loginCount ?? $existing['loginCount']),
                ];
            } else {
                $deduped[$identifier] = [
                    'identifier' => $identifier,
                    'firstSeenAt' => $firstSeenAt,
                    'lastSeenAt' => $lastSeenAt,
                    'loginCount' => $loginCount,
                ];
            }
        }

        $syncedAt = new DateTimeImmutable();
        $result = $this->repository->upsertBatch(array_values($deduped), $syncedAt);

        return new JsonResponse(
            [
                'upserted' => $result['upserted'],
                'linked' => $result['linked'],
                'skipped' => $skipped,
                'synced_at' => $syncedAt->format(DATE_ATOM),
            ],
            Response::HTTP_OK
        );
    }

    private function parseTimestamp(string $value): ?DateTimeImmutable
    {
        $trimmed = trim($value);
        if ($trimmed === '') {
            return null;
        }

        try {
            return new DateTimeImmutable($trimmed);
        } catch (Exception) {
            return null;
        }
    }
}
