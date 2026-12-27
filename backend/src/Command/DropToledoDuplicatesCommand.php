<?php

namespace App\Command;

use App\Service\Toledo\ToledoDuplicates;
use Symfony\Component\Console\Attribute\AsCommand;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Input\InputInterface;
use Symfony\Component\Console\Output\OutputInterface;
use Symfony\Component\Console\Style\SymfonyStyle;

/**
 * Drops the files a course has more than once on the Toledo tab. Runs with every deploy
 * (.docker/deploy.sh); the review page does the same whenever a moderator gets new items.
 *
 *     php bin/console app:toledo:drop-duplicates
 */
#[AsCommand(
    name: 'app:toledo:drop-duplicates',
    description: 'Keeps one of the Toledo files with the same course, name and size',
)]
final class DropToledoDuplicatesCommand extends Command
{
    public function __construct(
        private readonly ToledoDuplicates $duplicates,
    ) {
        parent::__construct();
    }

    protected function execute(InputInterface $input, OutputInterface $output): int
    {
        (new SymfonyStyle($input, $output))->success(sprintf('Dropped %d duplicate file(s).', $this->duplicates->drop()));

        return Command::SUCCESS;
    }
}
