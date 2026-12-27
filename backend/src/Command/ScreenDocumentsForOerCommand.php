<?php

namespace App\Command;

use App\Constants\DocumentOerRiskLevel;
use App\Constants\DocumentOerStatus;
use App\Constants\PreviewableFile;
use App\Entity\Document;
use App\Entity\DocumentAnalysis;
use App\Message\EmbedDocument;
use App\Message\ScreenDocumentForOer;
use App\Repository\DocumentRepository;
use App\Service\DocumentAnalysis\DocumentAnalyzer;
use App\Service\DocumentAnalysis\DocumentContentExtractor;
use App\Service\DocumentAnalysis\KennyConfig;
use App\Service\DocumentAnalysis\KennyUnavailableException;
use App\Service\DocumentAnalysis\OerRubricLoader;
use Doctrine\DBAL\ArrayParameterType;
use Doctrine\DBAL\Connection;
use Symfony\Component\Console\Attribute\AsCommand;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Input\InputInterface;
use Symfony\Component\Console\Input\InputOption;
use Symfony\Component\Console\Output\OutputInterface;
use Symfony\Component\Console\Style\SymfonyStyle;
use Symfony\Component\Messenger\MessageBusInterface;
use Symfony\Component\Messenger\Stamp\TransportNamesStamp;

/**
 * Queues (or synchronously runs) Kenny OER compliance screening, AI descriptions, and optional
 * embeddings for uploaded Documents.
 *
 * Examples:
 *     php bin/console app:documents:screen-oer --pending-only --dry-run
 *     php bin/console app:documents:screen-oer --pending-only
 *     php bin/console app:documents:screen-oer --failed --limit=50
 *     php bin/console app:documents:screen-oer --outdated-rubric
 *     php bin/console app:documents:screen-oer --missing-embedding --limit=100
 *     php bin/console app:documents:screen-oer --document=42 --sync --force
 */
#[AsCommand(
    name: 'app:documents:screen-oer',
    description: 'Queues or runs Kenny OER compliance screening, AI descriptions, and embeddings for documents',
)]
final class ScreenDocumentsForOerCommand extends Command
{
    public function __construct(
        private readonly Connection $connection,
        private readonly DocumentRepository $documentRepository,
        private readonly DocumentAnalyzer $analyzer,
        private readonly KennyConfig $kennyConfig,
        private readonly OerRubricLoader $rubricLoader,
        private readonly MessageBusInterface $bus,
    ) {
        parent::__construct();
    }

    protected function configure(): void
    {
        $this
            ->addOption('pending-only', null, InputOption::VALUE_NONE, 'Only documents currently under review')
            ->addOption('failed', null, InputOption::VALUE_NONE, 'Documents whose previous screening errored, instead of unscreened ones')
            ->addOption('pending', null, InputOption::VALUE_NONE, 'Documents stuck in pending, instead of unscreened ones')
            ->addOption('outdated-rubric', null, InputOption::VALUE_NONE, 'Documents checked under an older rubric version, instead of unscreened ones')
            ->addOption('missing-embedding', null, InputOption::VALUE_NONE, 'Only make the embedding of screened documents that have none; does not screen them again')
            ->addOption('document', null, InputOption::VALUE_REQUIRED, 'Screen a single document by ID')
            ->addOption('limit', null, InputOption::VALUE_REQUIRED, 'Queue or screen at most this many documents')
            ->addOption('force', null, InputOption::VALUE_NONE, 'Screen every document again (or every one the other options select), also when another document with the same file was screened')
            ->addOption('sync', null, InputOption::VALUE_NONE, 'Run screening synchronously in this process instead of queueing')
            ->addOption('dry-run', null, InputOption::VALUE_NONE, 'Only count and list what would be processed');
    }

    protected function execute(InputInterface $input, OutputInterface $output): int
    {
        $io = new SymfonyStyle($input, $output);
        $rubric = $this->rubricLoader->load();

        $dryRun = (bool) $input->getOption('dry-run');
        $sync = (bool) $input->getOption('sync');
        $force = (bool) $input->getOption('force');

        if (!$dryRun && !$this->kennyConfig->isConfigured()) {
            $io->error('Kenny is not configured (AI_API_URL is empty). Set AI_API_URL or use --dry-run.');

            return Command::FAILURE;
        }

        $documentIdOption = $input->getOption('document');
        if (null !== $documentIdOption) {
            return $this->runForSingleDocument($io, (int) $documentIdOption, $dryRun, $sync, $force);
        }

        $embedOnly = (bool) $input->getOption('missing-embedding');
        $selections = array_filter(
            ['failed', 'pending', 'outdated-rubric'],
            static fn(string $option): bool => (bool) $input->getOption($option),
        );
        if ($embedOnly && ([] !== $selections || $force)) {
            $io->error('--missing-embedding screens nothing, so it does not go with --failed, --pending, --outdated-rubric or --force.');

            return Command::INVALID;
        }
        if ($embedOnly && !$dryRun && !$this->kennyConfig->isEmbeddingConfigured()) {
            $io->error('Embeddings are not configured (AI_EMBEDDING_MODEL is empty).');

            return Command::FAILURE;
        }

        // Every selection stands for exactly what it says; several together add up.
        $screened = 'd.oer_status IN (:screenedStatuses)';
        $latest = '(SELECT a.%s FROM document_analysis a WHERE a.document_id = d.id AND a.file_name = d.file_name'
            . ' ORDER BY a.id DESC LIMIT 1)';
        $orClauses = [];
        $params = [];
        $types = [];
        if ($embedOnly) {
            $orClauses[] = $screened . ' AND ' . sprintf($latest, 'embedding_status') . ' <> :embeddingReady';
            $params['embeddingReady'] = DocumentAnalysis::EMBEDDING_READY;
        }
        if (in_array('failed', $selections, true)) {
            $orClauses[] = 'd.oer_status = :errStatus';
            $params['errStatus'] = DocumentOerStatus::ERROR->value;
        }
        if (in_array('pending', $selections, true)) {
            $orClauses[] = 'd.oer_status = :pendingStatus';
            $params['pendingStatus'] = DocumentOerStatus::PENDING->value;
        }
        if (in_array('outdated-rubric', $selections, true)) {
            $orClauses[] = $screened . ' AND ' . sprintf($latest, 'rubric_version') . ' <> :rubricVersion';
            $params['rubricVersion'] = $rubric->version;
        }
        if ($embedOnly || in_array('outdated-rubric', $selections, true)) {
            $params['screenedStatuses'] = [
                DocumentOerStatus::CLEAN->value,
                DocumentOerStatus::PARTIAL->value,
                DocumentOerStatus::FLAGGED->value,
                DocumentOerStatus::DISMISSED->value,
            ];
            $types['screenedStatuses'] = ArrayParameterType::STRING;
        }
        if ([] === $orClauses) {
            $orClauses[] = $force ? 'TRUE' : 'd.oer_status IS NULL';
        }

        $where = ['d.file_name IS NOT NULL', '((' . implode(') OR (', $orClauses) . '))'];
        if ($input->getOption('pending-only')) {
            $where[] = 'd.under_review = TRUE';
        }

        /** @var list<array{id: int|string, file_name: string, preview_status: ?string}> $rows */
        $rows = $this->connection->fetchAllAssociative(
            sprintf(
                'SELECT d.id, d.file_name, d.preview_status
                 FROM document d
                 WHERE %s
                 ORDER BY d.under_review DESC, d.id DESC',
                implode(' AND ', $where),
            ),
            $params,
            $types,
        );

        $skippedUnsupported = 0;
        $skippedNoPreview = 0;
        $candidates = [];

        foreach ($rows as $row) {
            $fileName = $row['file_name'];
            if (!DocumentContentExtractor::isSupportedFileName($fileName)) {
                $skippedUnsupported++;
                continue;
            }
            if (PreviewableFile::convertsToPdf($fileName) && Document::PREVIEW_READY !== $row['preview_status']) {
                $skippedNoPreview++;
                continue;
            }
            $candidates[] = $row;
        }

        $limit = $input->getOption('limit');
        if (null !== $limit) {
            $candidates = array_slice($candidates, 0, max(0, (int) $limit));
        }

        if ($dryRun) {
            $io->success(
                sprintf(
                    '%d document(s) would be %s%s (rubric %s). Skipped %d unsupported and %d office file(s) without PDF preview.',
                    count($candidates),
                    $sync ? 'processed synchronously' : 'queued',
                    $embedOnly ? ' for an embedding only' : '',
                    $rubric->version,
                    $skippedUnsupported,
                    $skippedNoPreview,
                )
            );

            return Command::SUCCESS;
        }

        if ($skippedNoPreview > 0) {
            $io->note(
                sprintf(
                    'Skipped %d office document(s) whose PDF preview is not ready yet; run app:documents:generate-previews first.',
                    $skippedNoPreview,
                )
            );
        }

        if ($sync) {
            return $embedOnly ? $this->embedSynchronously($io, $candidates) : $this->runSynchronously($io, $candidates, $force);
        }

        if ($embedOnly) {
            foreach ($candidates as $row) {
                $this->bus->dispatch(new EmbedDocument((int) $row['id']));
            }
            $io->success(sprintf('%d document(s) queued for an embedding on oer_backfill.', count($candidates)));

            return Command::SUCCESS;
        }

        foreach ($candidates as $row) {
            $this->connection->executeStatement(
                'UPDATE document SET oer_status = :pending, oer_risk_level = :none WHERE id = :id',
                [
                    'pending' => DocumentOerStatus::PENDING->value,
                    'none' => DocumentOerRiskLevel::NONE->value,
                    'id' => $row['id'],
                ],
            );
            // Not the queue of new uploads: those go first.
            $this->bus->dispatch(
                new ScreenDocumentForOer((int) $row['id'], $row['file_name'], $force),
                [new TransportNamesStamp(['oer_backfill'])],
            );
        }

        $io->success(
            sprintf(
                '%d document(s) queued on oer_backfill (rubric %s). Follow progress with `docker compose logs -f oer-worker`.',
                count($candidates),
                $rubric->version,
            )
        );

        return Command::SUCCESS;
    }

    private function runForSingleDocument(
        SymfonyStyle $io,
        int $documentId,
        bool $dryRun,
        bool $sync,
        bool $force,
    ): int {
        $document = $this->documentRepository->find($documentId);
        if (null === $document) {
            $io->error(sprintf('Document #%d was not found.', $documentId));

            return Command::FAILURE;
        }

        $fileName = $document->getFileName();
        if (null === $fileName || '' === trim($fileName)) {
            $io->warning(sprintf('Document #%d has no uploaded file.', $documentId));

            return Command::SUCCESS;
        }

        if ($dryRun) {
            $io->success(sprintf('Document #%d (%s) would be processed.', $documentId, $fileName));

            return Command::SUCCESS;
        }

        if ($sync) {
            try {
                $analysis = $this->analyzer->analyze($document, true);
            } catch (KennyUnavailableException $e) {
                $io->error(sprintf('Kenny unavailable: %s', $e->getMessage()));

                return Command::FAILURE;
            }

            if (null === $analysis) {
                $io->warning(sprintf('Document #%d is waiting for its Office PDF preview.', $documentId));

                return Command::SUCCESS;
            }

            $io->success(
                sprintf(
                    'Document #%d analyzed: status=%s, risk=%s, findings=%d, embedding=%s',
                    $documentId,
                    $analysis->getStatus()->value,
                    $analysis->getRiskLevel()->value,
                    count($analysis->getFindings()),
                    $analysis->getEmbeddingStatus(),
                )
            );
            if (null !== $analysis->getDescription()) {
                $io->writeln('Description: ' . $analysis->getDescription());
            }

            return Command::SUCCESS;
        }

        $this->connection->executeStatement(
            'UPDATE document SET oer_status = :pending, oer_risk_level = :none WHERE id = :id',
            [
                'pending' => DocumentOerStatus::PENDING->value,
                'none' => DocumentOerRiskLevel::NONE->value,
                'id' => $documentId,
            ],
        );
        $this->bus->dispatch(new ScreenDocumentForOer($documentId, $fileName, true));
        $io->success(sprintf('Document #%d queued on oer_screening.', $documentId));

        return Command::SUCCESS;
    }

    /**
     * @param list<array{id: int|string, file_name: string, preview_status: ?string}> $candidates
     */
    private function embedSynchronously(SymfonyStyle $io, array $candidates): int
    {
        $ready = 0;
        foreach ($candidates as $row) {
            $document = $this->documentRepository->find((int) $row['id']);
            try {
                $analysis = null !== $document ? $this->analyzer->embed($document) : null;
            } catch (KennyUnavailableException $e) {
                $io->warning(sprintf('Document #%d failed (Kenny unavailable): %s', (int) $row['id'], $e->getMessage()));
                continue;
            }
            if (DocumentAnalysis::EMBEDDING_READY === $analysis?->getEmbeddingStatus()) {
                $ready++;
            }
        }

        $io->success(sprintf('Made the embedding of %d of %d document(s).', $ready, count($candidates)));

        return $ready < count($candidates) ? Command::FAILURE : Command::SUCCESS;
    }

    /**
     * @param list<array{id: int|string, file_name: string, preview_status: ?string}> $candidates
     */
    private function runSynchronously(SymfonyStyle $io, array $candidates, bool $force): int
    {
        $clean = 0;
        $partial = 0;
        $flagged = 0;
        $errors = 0;
        $skipped = 0;

        foreach ($candidates as $row) {
            $document = $this->documentRepository->find((int) $row['id']);
            if (null === $document) {
                continue;
            }

            try {
                $analysis = $this->analyzer->analyze($document, $force);
            } catch (KennyUnavailableException $e) {
                $io->warning(sprintf('Document #%d failed (Kenny unavailable): %s', (int) $row['id'], $e->getMessage()));
                $errors++;
                continue;
            }

            if (null === $analysis) {
                $skipped++;
                continue;
            }

            match ($analysis->getStatus()) {
                DocumentOerStatus::CLEAN => $clean++,
                DocumentOerStatus::PARTIAL => $partial++,
                DocumentOerStatus::FLAGGED => $flagged++,
                DocumentOerStatus::ERROR => $errors++,
                default => $skipped++,
            };
        }

        $io->success(
            sprintf(
                'Screened %d document(s): %d clean, %d partly inspected, %d flagged, %d skipped, %d error(s).',
                count($candidates),
                $clean,
                $partial,
                $flagged,
                $skipped,
                $errors,
            )
        );

        return $errors > 0 ? Command::FAILURE : Command::SUCCESS;
    }
}
