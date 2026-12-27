<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

/**
 * Room for "course:{id}:{hash}" beside the zip hashes themselves (ZipExportJobs). Widening a
 * varchar rewrites nothing, and the previous release does not notice.
 */
final class Version20261227101443 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Longer keys in zip_export_job, for course zips made ahead of time';
    }

    public function up(Schema $schema): void
    {
        $this->addSql('ALTER TABLE zip_export_job ALTER job_key TYPE VARCHAR(128)');
    }

    public function down(Schema $schema): void
    {
        $this->addSql("DELETE FROM zip_export_job WHERE job_key LIKE 'course:%'");
        $this->addSql('ALTER TABLE zip_export_job ALTER job_key TYPE VARCHAR(64)');
    }
}
