<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

/**
 * Auto-generated Migration: Please modify to your needs!
 */
final class Version20261204153411 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Convert course, document, and course_comment parts columns from JSON to JSONB';
    }

    public function up(Schema $schema): void
    {
        $this->addSql('ALTER TABLE course ALTER parts TYPE JSONB USING parts::jsonb');
        $this->addSql('ALTER TABLE course_comment ALTER parts TYPE JSONB USING parts::jsonb');
        $this->addSql('ALTER TABLE document ALTER parts TYPE JSONB USING parts::jsonb');
    }

    public function down(Schema $schema): void
    {
        $this->addSql('ALTER TABLE course ALTER parts TYPE JSON USING parts::json');
        $this->addSql('ALTER TABLE course_comment ALTER parts TYPE JSON USING parts::json');
        $this->addSql('ALTER TABLE document ALTER parts TYPE JSON USING parts::json');
    }
}
