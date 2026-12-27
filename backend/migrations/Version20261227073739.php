<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

/**
 * Auto-generated Migration: Please modify to your needs!
 */
final class Version20261227073739 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Documents: made with AI or not, and names sorted the way people count.';
    }

    public function up(Schema $schema): void
    {
        // Digits compare as numbers: "Oefenzitting 2" comes before "Oefenzitting 10".
        $this->addSql("CREATE COLLATION IF NOT EXISTS natural_sort (provider = icu, locale = 'nl-u-kn-true')");
        $this->addSql('ALTER TABLE document ADD ai_generated BOOLEAN DEFAULT false NOT NULL');
        $this->addSql('ALTER TABLE document ALTER name TYPE VARCHAR(255) COLLATE "natural_sort"');
        // Only what says so in as many words; a tag or name that merely has "AI" in it may as well be
        // about the course on artificial intelligence. Moderators set the rest in the admin.
        $this->addSql(
            <<<'SQL'
                UPDATE document d SET ai_generated = true
                WHERE d.name ~* '(\mai[ -]?(generated|gegenereerd|gemaakt)|(gemaakt|gegenereerd|generated|made) (met|door|with|by) (ai|chatgpt|claude|gemini)\M|chatgpt|notebooklm)'
                   OR EXISTS (
                       SELECT 1 FROM tag_document td JOIN tag t ON t.id = td.tag_id
                       WHERE td.document_id = d.id
                         AND t.name ~* '^(ai|\mai[ -]?(generated|gegenereerd)|chatgpt|(gemaakt|gegenereerd|generated|made) (met|door|with|by) ai)$'
                         AND d.name !~* 'artifici'
                   )
                SQL
        );
    }

    public function down(Schema $schema): void
    {
        $this->addSql('ALTER TABLE document DROP ai_generated');
        $this->addSql('ALTER TABLE document ALTER name TYPE VARCHAR(255) COLLATE "default"');
        $this->addSql('DROP COLLATION IF EXISTS natural_sort');
    }
}
