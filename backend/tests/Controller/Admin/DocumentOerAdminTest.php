<?php

namespace App\Tests\Controller\Admin;

use App\Constants\DocumentAnalysisDisposition;
use App\Constants\DocumentOerRiskLevel;
use App\Constants\DocumentOerStatus;
use App\Entity\Document;
use App\Entity\DocumentAnalysis;
use App\Entity\User;
use App\Factory\DocumentFactory;
use App\Factory\UserFactory;
use App\Repository\DocumentRepository;
use DateTimeImmutable;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Bundle\FrameworkBundle\KernelBrowser;
use Symfony\Bundle\FrameworkBundle\Test\WebTestCase;
use Zenstruck\Foundry\Test\ResetDatabase;

/**
 * The "Flagged files" tab: what is on it and in which order, "Allow", "Take offline", and what a
 * file's page says about Kenny's findings.
 */
class DocumentOerAdminTest extends WebTestCase
{
    use ResetDatabase;

    private function moderatorClient(): KernelBrowser
    {
        $client = static::createClient();
        $client->loginUser(UserFactory::createOne(['roles' => [User::ROLE_MODERATOR]]));

        return $client;
    }

    public function testEditPageRendersEvidencePanelSafelyWithNoInlineStyles(): void
    {
        $client = $this->moderatorClient();
        $flagged = DocumentFactory::createOne(
            [
                'name' => 'Verdacht Examen',
                'file_name' => 'suspect.pdf',
                'under_review' => true,
                'oer_status' => DocumentOerStatus::FLAGGED->value,
                'oer_risk_level' => DocumentOerRiskLevel::HIGH->value,
            ]
        );
        $this->persistFlaggedAnalysis($flagged);

        $crawler = $client->request('GET', sprintf('https://localhost/admin/document-flagged/%d/edit', $flagged->getId()));
        self::assertResponseIsSuccessful();

        $html = (string) $client->getResponse()->getContent();
        self::assertStringContainsString('Kenny OER &amp; AI Analysis', $html);
        self::assertStringContainsString('OER-98-EXAM-COPY', $html);
        self::assertStringContainsString('data-bc-jump-page="3"', $html);
        self::assertStringContainsString('Quote not found in the document', $html);
        self::assertStringContainsString('Samenvatting van examenopgaven', $html);
        self::assertStringContainsString('Embedding (1024d', $html);

        // Untrusted quote must be HTML-escaped (never rendered raw).
        self::assertStringNotContainsString('<script>alert(1)</script>', $html);
        self::assertStringContainsString('&lt;script&gt;alert(1)&lt;/script&gt;', $html);

        // EasyAdmin CSP forbids inline style="" attributes.
        self::assertDoesNotMatchRegularExpression('/\sstyle\s*=\s*"/', $html);
    }

    public function testFlaggedOnlineListShowsTheWorstFirstAndOnlyWhatIsOnline(): void
    {
        $client = $this->moderatorClient();
        $connection = static::getContainer()->get(EntityManagerInterface::class)->getConnection();
        $create = static function (
            string $name,
            bool $underReview,
            DocumentOerStatus $status,
            string $risk,
            int $downloads,
        ) use ($connection): Document {
            $document = DocumentFactory::createOne(
                [
                    'name' => $name,
                    'file_name' => $name . '.pdf',
                    'under_review' => $underReview,
                    'oer_status' => $status->value,
                    'oer_risk_level' => $risk,
                ]
            );
            $connection->update('document', ['download_count' => $downloads], ['id' => $document->getId()]);

            return $document;
        };
        $create('low-popular', false, DocumentOerStatus::FLAGGED, 'low', 900);
        $textbook = $create('high-popular', false, DocumentOerStatus::FLAGGED, 'high', 50);
        $create('high-rare', false, DocumentOerStatus::FLAGGED, 'high', 1);
        $create('medium-one', false, DocumentOerStatus::FLAGGED, 'medium', 5);
        $create('still-pending', true, DocumentOerStatus::FLAGGED, 'high', 0);
        $create('dismissed-one', false, DocumentOerStatus::DISMISSED, 'none', 0);
        $create('clean-one', false, DocumentOerStatus::CLEAN, 'none', 0);
        $this->persistFlaggedAnalysis($textbook);
        static::getContainer()->get(EntityManagerInterface::class)->clear();

        $crawler = $client->request('GET', 'https://localhost/admin/document-flagged');
        self::assertResponseIsSuccessful();
        $table = $crawler->filter('table.datagrid')->text();
        preg_match_all('/(high-popular|high-rare|medium-one|low-popular|still-pending|dismissed-one|clean-one)(?!\.pdf)/', $table, $found);
        self::assertSame(
            ['high-popular', 'high-rare', 'medium-one', 'low-popular'],
            array_values(array_unique($found[1])),
        );
        self::assertStringContainsString('Officiële examenkopij', $table);
        self::assertSame(4, static::getContainer()->get(DocumentRepository::class)->countFlaggedOnline());

        // Clicking a column takes over the order.
        $sorted = $client->request('GET', 'https://localhost/admin/document-flagged?sort[download_count]=DESC');
        self::assertResponseIsSuccessful();
        self::assertStringContainsString('low-popular', $sorted->filter('table.datagrid tbody tr')->first()->text());
    }

    public function testTakeOfflineFromTheListTakesEveryDocumentWithThatFile(): void
    {
        $client = $this->moderatorClient();
        $online = ['file_name' => 'griffiths.pdf', 'under_review' => false, 'oer_status' => 'flagged', 'oer_risk_level' => 'high'];
        $document = DocumentFactory::createOne($online);
        $twin = DocumentFactory::createOne($online);
        $other = DocumentFactory::createOne(['file_name' => 'other.pdf', 'under_review' => false]);
        $analysis = $this->persistFlaggedAnalysis($document);

        $crawler = $client->request('GET', 'https://localhost/admin/document-flagged');
        $form = $crawler->filter(sprintf('tr[data-id="%d"] form[action*="/oer/take-offline"]', $document->getId()));
        self::assertCount(1, $form);
        $client->submit($form->form());
        self::assertResponseRedirects('/admin/document-flagged');
        self::assertStringContainsString('together with 1 other document(s)', $client->followRedirect()->text());

        $em = static::getContainer()->get(EntityManagerInterface::class);
        $em->clear();
        self::assertTrue($em->find(Document::class, $document->getId())?->isUnderReview());
        self::assertTrue($em->find(Document::class, $twin->getId())?->isUnderReview());
        self::assertFalse($em->find(Document::class, $other->getId())?->isUnderReview());
        $reviewed = $em->find(DocumentAnalysis::class, $analysis->getId());
        self::assertSame(DocumentAnalysisDisposition::CONFIRMED, $reviewed?->getModeratorDisposition());
        self::assertSame(0, static::getContainer()->get(DocumentRepository::class)->countFlaggedOnline());
    }

    public function testTextbookTitlesAreListedWithoutKennyUntilAllowed(): void
    {
        $client = $this->moderatorClient();
        $textbooks = [
            'Handboek - Introduction to Electrodynamics (David J. Griffiths)',
            'Engineering Economy 8e Solutions Manual',
            'Lehninger Principles of Biochemistry, Fourth Edition',
        ];
        $others = ['Samenvatting - Computer Networks 5th edition', 'Oefenzitting 5 - Soil Mechanics'];
        foreach ([...$textbooks, ...$others] as $index => $name) {
            DocumentFactory::createOne(['name' => $name, 'file_name' => $index . '.pdf', 'under_review' => false]);
        }
        DocumentFactory::createOne(['name' => 'Handboek offline', 'file_name' => 'x.pdf', 'under_review' => true]);
        DocumentFactory::createOne(
            ['name' => 'Handboek clean', 'file_name' => 'y.pdf', 'under_review' => false, 'oer_status' => 'clean']
        );

        $crawler = $client->request('GET', 'https://localhost/admin/document-flagged');
        self::assertResponseIsSuccessful();
        self::assertCount(3, $crawler->filter('table.datagrid tbody tr[data-id]'));
        foreach ($textbooks as $name) {
            self::assertStringContainsString($name, $crawler->filter('table.datagrid')->text());
        }

        // Works from the file's own page too, and goes back to the list.
        $id = $crawler->filter('table.datagrid tbody tr[data-id]')->first()->attr('data-id');
        $edit = $client->request('GET', sprintf('https://localhost/admin/document-flagged/%d/edit', $id));
        self::assertCount(1, $edit->filter('form[action*="/oer/take-offline"]'));
        $client->submit($edit->filter('form[action*="/oer/allow"]')->form());
        self::assertResponseRedirects();
        $list = $client->followRedirect();
        self::assertStringContainsString('Allowed.', $list->text());
        self::assertCount(2, $list->filter('table.datagrid tbody tr[data-id]'));

        $em = static::getContainer()->get(EntityManagerInterface::class);
        $em->clear();
        $allowed = $em->find(Document::class, $id);
        self::assertFalse($allowed?->isUnderReview());
        self::assertSame(DocumentOerStatus::DISMISSED->value, $allowed->getOerStatus());
    }

    public function testAllowDismissesWhatKennyFlagged(): void
    {
        $client = $this->moderatorClient();
        $document = DocumentFactory::createOne(
            ['file_name' => 'exam.pdf', 'under_review' => false, 'oer_status' => 'flagged', 'oer_risk_level' => 'high']
        );
        $analysis = $this->persistFlaggedAnalysis($document);

        $crawler = $client->request('GET', 'https://localhost/admin/document-flagged');
        $client->submit($crawler->filter('form[action*="/oer/allow"]')->form());

        $em = static::getContainer()->get(EntityManagerInterface::class);
        $em->clear();
        $reviewed = $em->find(DocumentAnalysis::class, $analysis->getId());
        self::assertSame(DocumentAnalysisDisposition::DISMISSED, $reviewed?->getModeratorDisposition());
        self::assertNotNull($reviewed->getReviewedBy());
        self::assertSame(0, static::getContainer()->get(DocumentRepository::class)->countFlaggedOnline());
    }

    public function testTheRestOfTheAdminSaysNothingAboutIt(): void
    {
        $client = $this->moderatorClient();
        $flagged = ['oer_status' => 'flagged', 'oer_risk_level' => 'high'];
        $online = DocumentFactory::createOne(['file_name' => 'a.pdf', 'under_review' => false] + $flagged);
        $pending = DocumentFactory::createOne(['file_name' => 'b.pdf', 'under_review' => true] + $flagged);
        $this->persistFlaggedAnalysis($online);
        $this->persistFlaggedAnalysis($pending);

        foreach (['document' => $online, 'document-pending' => $pending] as $path => $document) {
            foreach (['', sprintf('/%d/edit', $document->getId())] as $page) {
                $client->request('GET', sprintf('https://localhost/admin/%s%s', $path, $page));
                self::assertResponseIsSuccessful();
                $html = (string) $client->getResponse()->getContent();
                self::assertStringContainsString('Flagged files', $html);
                self::assertStringNotContainsString('OER', $html);
                self::assertStringNotContainsString('Kenny', $html);
            }
        }
    }

    public function testDecisionsNeedTheTokenAndAModerator(): void
    {
        $client = $this->moderatorClient();
        $document = DocumentFactory::createOne(['file_name' => 'book.pdf', 'under_review' => false]);
        $before = $document->getOerStatus();
        $urls = [];
        foreach (['allow', 'take-offline'] as $action) {
            $urls[] = sprintf('https://localhost/admin/document-flagged/oer/%s?entityId=%d', $action, $document->getId());
        }

        foreach ($urls as $url) {
            $client->request('POST', $url, ['_token' => 'wrong']);
            self::assertResponseRedirects();
        }
        $client->loginUser(UserFactory::createOne(['roles' => []]));
        foreach ($urls as $url) {
            $client->request('POST', $url);
            self::assertResponseStatusCodeSame(403);
        }
        $client->request('GET', 'https://localhost/admin/document-flagged');
        self::assertResponseStatusCodeSame(403);

        $em = static::getContainer()->get(EntityManagerInterface::class);
        $em->clear();
        $document = $em->find(Document::class, $document->getId());
        self::assertFalse($document?->isUnderReview());
        self::assertSame($before, $document->getOerStatus());
    }

    public function testPartlyInspectedDocumentSaysSo(): void
    {
        $client = $this->moderatorClient();
        $document = DocumentFactory::createOne(
            [
                'name' => 'Lange scan',
                'file_name' => 'long-scan.pdf',
                'under_review' => true,
                'oer_status' => DocumentOerStatus::PARTIAL->value,
                'oer_risk_level' => DocumentOerRiskLevel::NONE->value,
            ]
        );
        $em = static::getContainer()->get(EntityManagerInterface::class);
        $em->persist(
            (new DocumentAnalysis($document, 'long-scan.pdf', '2026-2027.1'))
                ->setStatus(DocumentOerStatus::PARTIAL)
                ->setPageCount(120)
                ->setPagesAnalyzed(40)
        );
        $em->flush();

        $edit = $client->request('GET', sprintf('https://localhost/admin/document-flagged/%d/edit', $document->getId()));
        self::assertResponseIsSuccessful();
        self::assertStringContainsString('Kenny inspected only 40 of 120 pages', $edit->filter('.bc-oer-card')->text());
    }

    private function persistFlaggedAnalysis(Document $document): DocumentAnalysis
    {
        $em = static::getContainer()->get(EntityManagerInterface::class);
        $analysis = (new DocumentAnalysis($document, (string) $document->getFileName(), '2026-2027.1'))
            ->setStatus(DocumentOerStatus::FLAGGED)
            ->setRiskLevel(DocumentOerRiskLevel::HIGH)
            ->setComplianceSummary('Officieel examenblad gedetecteerd.')
            ->setFindings(
                [
                    [
                        'rule_id' => 'OER-98-EXAM-COPY',
                        'rule_title' => 'Officiële examenkopij',
                        'source' => 'KU Leuven OER Art. 98',
                        'source_url' => 'https://www.kuleuven.be/onderwijs/oer/',
                        'severity' => 'high',
                        'page' => 3,
                        'quote' => 'Niets op deze bladzijde schrijven <script>alert(1)</script>',
                        'quote_verified' => false,
                        'rationale' => 'Gescande officiële examenkopij.',
                    ],
                ]
            )
            ->setDescription('Samenvatting van examenopgaven over thermodynamica.')
            ->setDetectedType('official_exam')
            ->setDetectedLanguage('nl')
            ->setTopics(['Thermodynamica', 'Examen'])
            ->setEmbeddingStatus(DocumentAnalysis::EMBEDDING_READY)
            ->setEmbeddingModel('bge-m3')
            ->setEmbeddingDimensions(1024)
            ->setModelUsed('gemma-4-26b-a4b')
            ->setExtractionMethod(DocumentAnalysis::EXTRACTION_PDFTOTEXT)
            ->setPageCount(5)
            ->setPagesAnalyzed(5)
            ->setChunksAnalyzed(1)
            ->setAnalyzedAt(new DateTimeImmutable('now'));

        $em->persist($analysis);
        $em->flush();

        return $analysis;
    }
}
