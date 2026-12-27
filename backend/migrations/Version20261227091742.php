<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

/**
 * Reviewing what students shared on the Toledo tab: who approved an item and when, who holds it on
 * the review page, and the PDF copy of an office file. All nullable, so the release before this one
 * keeps adding items while the deploy rolls. What is there already counts as not reviewed.
 */
final class Version20261227091742 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Add the review state to toledo_item';
    }

    public function up(Schema $schema): void
    {
        $this->addSql('ALTER TABLE toledo_item ADD reviewed_at TIMESTAMP(0) WITHOUT TIME ZONE DEFAULT NULL');
        $this->addSql('ALTER TABLE toledo_item ADD claimed_until TIMESTAMP(0) WITHOUT TIME ZONE DEFAULT NULL');
        $this->addSql('ALTER TABLE toledo_item ADD preview_status VARCHAR(10) DEFAULT NULL');
        $this->addSql('ALTER TABLE toledo_item ADD preview_queued_at TIMESTAMP(0) WITHOUT TIME ZONE DEFAULT NULL');
        $this->addSql('ALTER TABLE toledo_item ADD reviewer_id INT DEFAULT NULL');
        $this->addSql('ALTER TABLE toledo_item ADD CONSTRAINT FK_258B646E70574616 FOREIGN KEY (reviewer_id) REFERENCES burgieclan_user (id) ON DELETE SET NULL NOT DEFERRABLE');
        $this->addSql('CREATE INDEX IDX_258B646E70574616 ON toledo_item (reviewer_id)');
    }

    public function down(Schema $schema): void
    {
        $this->addSql('ALTER TABLE toledo_item DROP CONSTRAINT FK_258B646E70574616');
        $this->addSql('DROP INDEX IDX_258B646E70574616');
        $this->addSql('ALTER TABLE toledo_item DROP reviewed_at');
        $this->addSql('ALTER TABLE toledo_item DROP claimed_until');
        $this->addSql('ALTER TABLE toledo_item DROP preview_status');
        $this->addSql('ALTER TABLE toledo_item DROP preview_queued_at');
        $this->addSql('ALTER TABLE toledo_item DROP reviewer_id');
    }
}
