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
use App\Repository\DocumentAnalysisRepository;
use DateTimeImmutable;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Bundle\FrameworkBundle\KernelBrowser;
use Symfony\Bundle\FrameworkBundle\Test\WebTestCase;
use Zenstruck\Foundry\Test\ResetDatabase;

/**
 * EasyAdmin OER compliance badges, filters, evidence + AI description panel, moderator review
 * actions, and human-in-the-loop guarantee (flagged documents can still be approved manually).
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

    public function testPendingIndexShowsOerBadgesFiltersAndSidebarCount(): void
    {
        $client = $this->moderatorClient();
        $flagged = DocumentFactory::createOne(
            [
                'name' => 'Gescand Examen 2026',
                'file_name' => 'exam-scan.pdf',
                'under_review' => true,
                'oer_status' => DocumentOerStatus::FLAGGED->value,
                'oer_risk_level' => DocumentOerRiskLevel::HIGH->value,
            ]
        );
        DocumentFactory::createOne(
            [
                'name' => 'Eigen Samenvatting',
                'file_name' => 'summary.pdf',
                'under_review' => true,
                'oer_status' => DocumentOerStatus::CLEAN->value,
                'oer_risk_level' => DocumentOerRiskLevel::NONE->value,
            ]
        );

        $this->persistFlaggedAnalysis($flagged);

        $crawler = $client->request('GET', 'https://localhost/admin/document-pending');
        self::assertResponseIsSuccessful();
        self::assertStringContainsString('Gescand Examen 2026', $crawler->filter('table')->text());
        self::assertStringContainsString('High', $crawler->filter('table')->text());
        self::assertStringContainsString('Clean', $crawler->filter('table')->text());
        self::assertStringContainsString('OER Flagged', $crawler->text());

        // Filter to flagged only.
        $filtered = $client->request(
            'GET',
            'https://localhost/admin/document-pending?filters[oer_status][comparison]==&filters[oer_status][value]=flagged'
        );
        self::assertResponseIsSuccessful();
        self::assertStringContainsString('Gescand Examen 2026', $filtered->filter('table')->text());
        self::assertStringNotContainsString('Eigen Samenvatting', $filtered->filter('table')->text());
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

        $crawler = $client->request('GET', sprintf('https://localhost/admin/document-pending/%d/edit', $flagged->getId()));
        self::assertResponseIsSuccessful();

        $html = (string) $client->getResponse()->getContent();
        self::assertStringContainsString('Kenny OER &amp; AI Analysis', $html);
        self::assertStringContainsString('OER-98-EXAM-COPY', $html);
        self::assertStringContainsString('data-bc-jump-page="3"', $html);
        self::assertStringContainsString('Samenvatting van examenopgaven', $html);
        self::assertStringContainsString('Embedding (1024d', $html);

        // Untrusted quote must be HTML-escaped (never rendered raw).
        self::assertStringNotContainsString('<script>alert(1)</script>', $html);
        self::assertStringContainsString('&lt;script&gt;alert(1)&lt;/script&gt;', $html);

        // EasyAdmin CSP forbids inline style="" attributes.
        self::assertDoesNotMatchRegularExpression('/\sstyle\s*=\s*"/', $html);
    }

    public function testModeratorCanDismissFlagAndApproveFlaggedDocumentManually(): void
    {
        $client = $this->moderatorClient();
        $flagged = DocumentFactory::createOne(
            [
                'name' => 'Vrijgegeven Oefenexamen',
                'file_name' => 'practice.pdf',
                'under_review' => true,
                'oer_status' => DocumentOerStatus::FLAGGED->value,
                'oer_risk_level' => DocumentOerRiskLevel::HIGH->value,
            ]
        );
        $analysis = $this->persistFlaggedAnalysis($flagged);

        $repo = static::getContainer()->get(DocumentAnalysisRepository::class);
        self::assertSame(1, $repo->countPendingFlagged());

        // Dismiss the flag via the edit page form.
        $crawler = $client->request('GET', sprintf('https://localhost/admin/document-pending/%d/edit', $flagged->getId()));
        self::assertResponseIsSuccessful();

        $form = $crawler->filter('form[action*="/oer/review"]')->selectButton('Dismiss flag (allowed)')->form(
            ['moderator_note' => 'Prof confirmed public sample exam']
        );
        $client->submit($form);
        self::assertResponseRedirects();

        $em = static::getContainer()->get(EntityManagerInterface::class);
        $em->clear();
        $reloadedAnalysis = $em->find(DocumentAnalysis::class, $analysis->getId());
        self::assertNotNull($reloadedAnalysis);
        self::assertSame(DocumentAnalysisDisposition::DISMISSED, $reloadedAnalysis->getModeratorDisposition());
        self::assertSame('Prof confirmed public sample exam', $reloadedAnalysis->getModeratorNote());
        self::assertNotNull($reloadedAnalysis->getReviewedBy());
        self::assertSame(0, $repo->countPendingFlagged());

        // Strictly human-in-the-loop: a high-risk flagged document can STILL be approved manually.
        $pendingCrawler = $client->request('GET', 'https://localhost/admin/document-pending');
        self::assertResponseIsSuccessful();
        $approveForm = $pendingCrawler->filter('form[action*="/admin/document-pending/approve"]')
            ->filter('button[title="Approve"]')
            ->form();
        $client->submit($approveForm);
        self::assertResponseRedirects();

        $em->clear();
        $reloadedDoc = $em->find(Document::class, $flagged->getId());
        self::assertNotNull($reloadedDoc);
        self::assertFalse($reloadedDoc->isUnderReview());
    }

    public function testReviewActionRejectsInvalidCsrfToken(): void
    {
        $client = $this->moderatorClient();
        $flagged = DocumentFactory::createOne(
            [
                'file_name' => 'suspect2.pdf',
                'under_review' => true,
                'oer_status' => DocumentOerStatus::FLAGGED->value,
                'oer_risk_level' => DocumentOerRiskLevel::MEDIUM->value,
            ]
        );
        $analysis = $this->persistFlaggedAnalysis($flagged);

        $client->request(
            'POST',
            'https://localhost/admin/document-pending/oer/review?entityId=' . $flagged->getId(),
            [
                '_token' => 'forged',
                'analysis_id' => (string) $analysis->getId(),
                'disposition' => 'dismissed',
            ]
        );
        self::assertResponseRedirects();

        $em = static::getContainer()->get(EntityManagerInterface::class);
        $em->clear();
        $reloaded = $em->find(DocumentAnalysis::class, $analysis->getId());
        self::assertNull($reloaded?->getModeratorDisposition());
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
