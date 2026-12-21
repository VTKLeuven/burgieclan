<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

/**
 * Zips are built by the zip-worker from now on; this table tells a request what it is doing.
 */
final class Version20261221133414 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Add zip_export_job: zips queued, being built or scheduled for the zip-worker';
    }

    public function up(Schema $schema): void
    {
        $this->addSql('CREATE TABLE zip_export_job (job_key VARCHAR(64) NOT NULL, status VARCHAR(16) NOT NULL, done INT DEFAULT 0 NOT NULL, total INT DEFAULT 0 NOT NULL, updated_at TIMESTAMP(0) WITHOUT TIME ZONE NOT NULL, PRIMARY KEY (job_key))');
    }

    public function down(Schema $schema): void
    {
        $this->addSql('DROP TABLE zip_export_job');
    }
}
