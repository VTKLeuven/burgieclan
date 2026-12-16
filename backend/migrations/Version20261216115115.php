<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261216115115 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'How long an exam of the Blok calendar takes, in minutes (null: three hours).';
    }

    public function up(Schema $schema): void
    {
        $this->addSql('ALTER TABLE study_planner_exam ADD duration SMALLINT DEFAULT NULL');
    }

    public function down(Schema $schema): void
    {
        $this->addSql('ALTER TABLE study_planner_exam DROP duration');
    }
}
