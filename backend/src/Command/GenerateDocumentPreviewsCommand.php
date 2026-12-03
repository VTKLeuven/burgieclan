<?php

namespace App\Command;

use App\Constants\PreviewableFile;
use App\Entity\Document;
use App\Message\GenerateDocumentPreview;
use Doctrine\DBAL\ArrayParameterType;
use Doctrine\DBAL\Connection;
use Symfony\Component\Console\Attribute\AsCommand;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Input\InputInterface;
use Symfony\Component\Console\Input\InputOption;
use Symfony\Component\Console\Output\OutputInterface;
use Symfony\Component\Console\Style\SymfonyStyle;
use Symfony\Component\Messenger\MessageBusInterface;

/**
 * Queues the PDF copy for office documents that do not have one: those uploaded before
 * previews existed, and with --failed or --pending also those that failed or were left waiting.
 *
 *     php bin/console app:documents:generate-previews --dry-run
 *     php bin/console app:documents:generate-previews
 *     php bin/console app:documents:generate-previews --failed --limit=50
 *
 * Only queues: the `worker` container does the converting, one file at a time, so a big run
 * simply takes a while and never competes with page requests. Safe to run again: a document
 * that got its copy meanwhile is skipped by the worker.
 */
#[AsCommand(
    name: 'app:documents:generate-previews',
    description: 'Queues the PDF preview of office documents that have none yet',
)]
final class GenerateDocumentPreviewsCommand extends Command
{
    public function __construct(
        private readonly Connection $connection,
        private readonly MessageBusInterface $bus,
    ) {
        parent::__construct();
    }

    protected function configure(): void
    {
        $this
            ->addOption('failed', null, InputOption::VALUE_NONE, 'Also try documents whose conversion failed')
            ->addOption('pending', null, InputOption::VALUE_NONE, 'Also queue documents already marked pending again')
            ->addOption('limit', null, InputOption::VALUE_REQUIRED, 'Queue at most this many')
            ->addOption('dry-run', null, InputOption::VALUE_NONE, 'Only count what would be queued');
    }

    protected function execute(InputInterface $input, OutputInterface $output): int
    {
        $io = new SymfonyStyle($input, $output);

        $statuses = [];
        if ($input->getOption('failed')) {
            $statuses[] = Document::PREVIEW_FAILED;
        }
        if ($input->getOption('pending')) {
            $statuses[] = Document::PREVIEW_PENDING;
        }

        /** @var list<array{id: int|string, file_name: string}> $rows */
        $rows = $this->connection->fetchAllAssociative(
            'SELECT id, file_name FROM document
             WHERE file_name IS NOT NULL AND (preview_status IS NULL OR preview_status IN (:statuses))
             ORDER BY id DESC',
            ['statuses' => $statuses ?: ['-']],
            ['statuses' => ArrayParameterType::STRING],
        );
        // Newest first: those are the ones being looked at.
        $rows = array_values(
            array_filter(
                $rows,
                static fn(array $row): bool => PreviewableFile::convertsToPdf($row['file_name']),
            )
        );

        $limit = $input->getOption('limit');
        if (null !== $limit) {
            $rows = array_slice($rows, 0, max(0, (int) $limit));
        }

        if ($input->getOption('dry-run')) {
            $io->success(sprintf('%d document(s) would be queued.', count($rows)));

            return Command::SUCCESS;
        }

        foreach ($rows as $row) {
            $this->connection->executeStatement(
                'UPDATE document SET preview_status = :pending WHERE id = :id',
                ['pending' => Document::PREVIEW_PENDING, 'id' => $row['id']],
            );
            $this->bus->dispatch(new GenerateDocumentPreview((int) $row['id'], $row['file_name']));
        }

        $io->success(
            sprintf(
                '%d document(s) queued. The worker converts them one at a time; '
                . 'follow it with `docker compose logs -f worker`.',
                count($rows),
            )
        );

        return Command::SUCCESS;
    }
}
