<?php

namespace App\Tests\Service\DocumentAnalysis;

use App\Command\ScreenDocumentsForOerCommand;
use App\Constants\DocumentAnalysisDisposition;
use App\Constants\DocumentOerRiskLevel;
use App\Constants\DocumentOerStatus;
use App\Constants\Feature;
use App\Entity\Document;
use App\Entity\DocumentAnalysis;
use App\EventListener\DocumentAnalysisListener;
use App\Factory\DocumentFactory;
use App\Message\EmbedDocument;
use App\Message\GenerateDocumentPreview;
use App\Message\ScreenDocumentForOer;
use App\MessageHandler\GenerateDocumentPreviewHandler;
use App\MessageHandler\ScreenDocumentForOerHandler;
use App\Repository\DocumentAnalysisRepository;
use App\Repository\DocumentRepository;
use App\Service\DocumentAnalysis\DocumentAnalysisPrompts;
use App\Service\DocumentAnalysis\DocumentAnalyzer;
use App\Service\DocumentAnalysis\DocumentContentExtractor;
use App\Service\DocumentAnalysis\DocumentEmbeddingTextBuilder;
use App\Service\DocumentAnalysis\KennyClient;
use App\Service\DocumentAnalysis\KennyConfig;
use App\Service\DocumentAnalysis\KennyUnavailableException;
use App\Service\DocumentAnalysis\OerRubricLoader;
use App\Service\DocumentPreview\DocumentPreviewStore;
use App\Service\DocumentPreview\GotenbergConverter;
use App\Service\Feature\FeatureFlags;
use App\Tests\Api\ApiTestCase;
use Doctrine\ORM\EntityManagerInterface;
use League\Flysystem\FilesystemOperator;
use PHPUnit\Framework\Attributes\DataProvider;
use Psr\Log\NullLogger;
use Symfony\Bundle\FrameworkBundle\Console\Application;
use Symfony\Component\Console\Tester\CommandTester;
use Symfony\Component\HttpClient\MockHttpClient;
use Symfony\Component\HttpClient\Response\MockResponse;
use Symfony\Component\HttpFoundation\File\UploadedFile;
use Symfony\Component\Messenger\Envelope;
use Symfony\Component\Messenger\Event\WorkerMessageFailedEvent;
use Symfony\Component\Messenger\MessageBusInterface;
use Symfony\Component\Messenger\Stamp\RedeliveryStamp;
use Symfony\Component\Messenger\Transport\InMemory\InMemoryTransport;
use Symfony\Contracts\EventDispatcher\EventDispatcherInterface;

use function Zenstruck\Foundry\Persistence\refresh;
use function Zenstruck\Foundry\Persistence\save;

class DocumentAnalysisPipelineTest extends ApiTestCase
{
    /** @var string[] stored file names to clean up after each test */
    private array $storedFiles = [];

    protected function tearDown(): void
    {
        foreach ($this->storedFiles as $name) {
            @unlink($this->documentsDir() . '/' . $name);
            self::getContainer()->get(DocumentPreviewStore::class)->delete($name);
        }
        $this->storedFiles = [];
        parent::tearDown();
    }

    public function testSinglePassTextAnalysisProducesCleanVerdictDescriptionAndEmbedding(): void
    {
        $document = $this->uploadDocument(
            'samenvatting.txt',
            "Eigen samenvatting Thermodynamica Hoofdstuk 1 en 2.\n"
            . "Eerste hoofdwet: dU = delta Q - delta W. Tweede hoofdwet: entropie neemt toe in een geïsoleerd systeem.",
            'Samenvatting Thermodynamica H1-H2',
        );

        $calls = [];
        $analyzer = $this->buildAnalyzer(
            function (string $method, string $url, array $options) use (&$calls): MockResponse {
                $calls[] = $url;
                if (str_ends_with($url, '/embeddings')) {
                    return new MockResponse(
                        (string) json_encode(
                            [
                                'model' => 'bge-m3',
                                'data' => [['embedding' => [0.25, 0.5, -0.75]]],
                            ]
                        )
                    );
                }

                return $this->chatJsonResponse(
                    [
                        'compliance_summary' => 'Zelfgeschreven studentensamenvatting; geen OER- of auteursrechtproblemen.',
                        'findings' => [],
                        'description' => 'Studentensamenvatting van hoofdstuk 1 en 2 van Thermodynamica over de eerste en tweede hoofdwet.',
                        'detected_type' => 'summary',
                        'detected_language' => 'nl',
                        'topics' => ['Thermodynamica', 'Eerste hoofdwet', 'Entropie'],
                    ]
                );
            },
            new KennyConfig(
                apiUrl: 'https://llm.vtk.be/api',
                apiKey: 'sk-test',
                model: 'kenny-active',
                embeddingModel: 'bge-m3',
            ),
        );

        $analysis = $analyzer->analyze($document);

        $this->assertNotNull($analysis);
        $this->assertSame(DocumentOerStatus::CLEAN, $analysis->getStatus());
        $this->assertSame(DocumentOerRiskLevel::NONE, $analysis->getRiskLevel());
        $this->assertSame([], $analysis->getFindings());
        $this->assertSame('summary', $analysis->getDetectedType());
        $this->assertSame('nl', $analysis->getDetectedLanguage());
        $this->assertSame(['Thermodynamica', 'Eerste hoofdwet', 'Entropie'], $analysis->getTopics());
        $this->assertStringContainsString('Thermodynamica', (string) $analysis->getDescription());
        $this->assertSame(DocumentAnalysis::EMBEDDING_READY, $analysis->getEmbeddingStatus());
        $this->assertSame(3, $analysis->getEmbeddingDimensions());
        $this->assertSame([0.25, 0.5, -0.75], $analysis->getEmbedding());
        $this->assertSame(
            ['https://llm.vtk.be/api/chat/completions', 'https://llm.vtk.be/api/embeddings'],
            $calls,
        );

        refresh($document);
        $this->assertSame(DocumentOerStatus::CLEAN->value, $document->getOerStatus());
        $this->assertSame(DocumentOerRiskLevel::NONE->value, $document->getOerRiskLevel());
    }

    public function testMultiPagePdfChunkedMapReduceValidatesFindingsAndSurvivesEmbeddingError(): void
    {
        $page1Lines = [
            'KU Leuven Faculteit Ingenieurswetenschappen',
            'Officiele examenbundel Numerieke Wiskunde',
            'Naam: ............... r-nummer: r0123456',
            'Niets op deze bladzijde schrijven.',
        ];
        $page2Lines = [
            'Verbetersleutel (intern) - Uitsluitend voor persoonlijk gebruik bij inzage.',
            'Puntenverdeling vraag 2: 8/20.',
        ];
        for ($i = 1; $i <= 40; $i++) {
            $page1Lines[] = sprintf('Opgave %d: bereken de eigenwaarden en eigenvectoren van matrix A_%d nauwkeurig.', $i, $i);
            $page2Lines[] = sprintf('Oplossing stap %d: pas QR-decompositie en iteratie toe voor matrix B_%d.', $i, $i);
        }

        $pdfBytes = $this->buildMultiPageTextPdf(
            [
                implode("\n", $page1Lines),
                implode("\n", $page2Lines),
            ]
        );
        $document = $this->uploadDocument('examen_numeriek.pdf', $pdfBytes, 'Examen Numerieke Wiskunde');

        $chatCallCount = 0;
        $analyzer = $this->buildAnalyzer(
            function (string $method, string $url) use (&$chatCallCount): MockResponse {
                if (str_ends_with($url, '/embeddings')) {
                    return new MockResponse('embeddings unavailable', ['http_code' => 500]);
                }

                $chatCallCount++;
                // First two calls are chunk map passes (chunkMaxChars = 4000 forces 2 chunks).
                if ($chatCallCount <= 2) {
                    return $this->chatJsonResponse(
                        [
                            'section_summary' => sprintf('Pagina %d bevat officieel examenmateriaal.', $chatCallCount),
                            'detected_type_hint' => 'official_exam',
                            'detected_language' => 'nl',
                            'topics' => ['Numerieke Wiskunde', 'Eigenwaarden'],
                            'findings' => [
                                [
                                    'rule_id' => 'OER-98-EXAM-COPY',
                                    'severity' => 'high',
                                    'page' => $chatCallCount,
                                    'quote' => 1 === $chatCallCount
                                        ? 'Officiële examenbundel Numerieke Wiskunde — Niets op deze bladzijde schrijven'
                                        : 'Verbetersleutel (intern) - Uitsluitend voor persoonlijk gebruik bij inzage',
                                    'rationale' => 'Officieel examenformulier / verbetersleutel onder OER Art. 98.',
                                ],
                                [
                                    'rule_id' => 'HALLUCINATED-RULE-999',
                                    'severity' => 'high',
                                    'page' => $chatCallCount,
                                    'quote' => 'fake',
                                    'rationale' => 'Must be dropped by server-side rubric validation.',
                                ],
                            ],
                        ]
                    );
                }

                // Third call is the synthesis / reduce pass.
                return $this->chatJsonResponse(
                    [
                        'compliance_summary' => 'Officieel examenblad en interne verbetersleutel gedetecteerd (OER Art. 98).',
                        'findings' => [
                            [
                                'rule_id' => 'OER-98-EXAM-COPY',
                                'severity' => 'high',
                                'page' => 2,
                                'quote' => 'Verbetersleutel (intern) - Uitsluitend voor persoonlijk gebruik bij inzage',
                                'rationale' => 'Interne verbetersleutel valt onder OER Art. 98 kopierecht.',
                            ],
                            [
                                'rule_id' => 'NOT-IN-RUBRIC',
                                'severity' => 'medium',
                                'page' => 1,
                                'quote' => 'ignored',
                                'rationale' => 'Should be stripped.',
                            ],
                        ],
                        'description' => 'Examenbundel en verbetersleutel van Numerieke Wiskunde over eigenwaarden en matrixdecompositie.',
                        'detected_type' => 'official_exam',
                        'detected_language' => 'nl',
                        'topics' => ['Numerieke Wiskunde', 'Eigenwaarden', 'Matrixdecompositie'],
                    ]
                );
            },
            new KennyConfig(
                apiUrl: 'http://kenny:8000/v1',
                model: 'kenny-active',
                embeddingModel: 'bge-m3',
                chunkMaxChars: 4000,
            ),
        );

        $analysis = $analyzer->analyze($document);

        $this->assertNotNull($analysis);
        $this->assertSame(3, $chatCallCount, 'Expected 2 chunk map calls + 1 synthesis call.');
        $this->assertSame(DocumentOerStatus::FLAGGED, $analysis->getStatus());
        $this->assertSame(DocumentOerRiskLevel::HIGH, $analysis->getRiskLevel());
        $this->assertSame(2, $analysis->getPageCount());
        $this->assertSame(2, $analysis->getPagesAnalyzed());
        $this->assertSame(DocumentAnalysis::EXTRACTION_PDFTOTEXT, $analysis->getExtractionMethod());
        $this->assertCount(1, $analysis->getFindings(), 'Unknown rule IDs must be stripped.');
        $this->assertSame('OER-98-EXAM-COPY', $analysis->getFindings()[0]['rule_id']);
        $this->assertSame(2, $analysis->getFindings()[0]['page']);
        $this->assertStringContainsString('OER Art. 98', $analysis->getFindings()[0]['source']);
        $this->assertSame(DocumentAnalysis::EMBEDDING_FAILED, $analysis->getEmbeddingStatus());
        $this->assertStringContainsString('Numerieke Wiskunde', (string) $analysis->getDescription());

        refresh($document);
        $this->assertSame(DocumentOerStatus::FLAGGED->value, $document->getOerStatus());
        $this->assertSame(DocumentOerRiskLevel::HIGH->value, $document->getOerRiskLevel());
    }

    public function testImageUploadUsesVisionPayloadAndNeverMarksUnsupportedVisionAsClean(): void
    {
        $png = $this->createTinyPng();
        $document = $this->uploadDocument('exam_photo.png', $png, 'Foto examen');

        $sawImageUrl = false;
        $visionAnalyzer = $this->buildAnalyzer(
            function (string $method, string $url, array $options) use (&$sawImageUrl): MockResponse {
                $body = json_decode((string) ($options['body'] ?? ''), true);
                $userContent = $body['messages'][1]['content'] ?? [];
                foreach ((array) $userContent as $part) {
                    if (is_array($part) && 'image_url' === ($part['type'] ?? null)) {
                        $sawImageUrl = true;
                    }
                }

                return $this->chatJsonResponse(
                    [
                        'section_summary' => 'Foto van een computerscherm in een examenlokaal.',
                        'visible_excerpt' => 'Ans examenplatform vraag 3',
                        'detected_type_hint' => 'official_exam',
                        'detected_language' => 'nl',
                        'topics' => ['Examenfoto'],
                        'findings' => [
                            [
                                'rule_id' => 'OER-99-RECORDING-PHOTO',
                                'severity' => 'high',
                                'page' => 1,
                                'quote' => 'Foto van examenscherm tijdens toets',
                                'rationale' => 'Opnames en foto\'s van examenactiviteiten zijn verboden onder OER Art. 99.',
                            ],
                        ],
                    ]
                );
            },
            new KennyConfig(apiUrl: 'http://kenny:8000/v1'),
        );

        $analysis = $visionAnalyzer->analyze($document);
        $this->assertNotNull($analysis);
        $this->assertTrue($sawImageUrl);
        $this->assertSame(DocumentOerStatus::FLAGGED, $analysis->getStatus());
        $this->assertSame(DocumentAnalysis::EXTRACTION_VISION, $analysis->getExtractionMethod());

        // Now verify text-only Kenny rejecting image_url marks ERROR rather than CLEAN.
        $textOnlyAnalyzer = $this->buildAnalyzer(
            fn() => new MockResponse('{"error":"This model does not support image_url inputs"}', ['http_code' => 400]),
            new KennyConfig(apiUrl: 'http://kenny:8000/v1'),
        );

        $errorAnalysis = $textOnlyAnalyzer->analyze($document, force: true);
        $this->assertNotNull($errorAnalysis);
        $this->assertSame(DocumentOerStatus::ERROR, $errorAnalysis->getStatus());
        $this->assertStringContainsString('AI_VISION_MODEL', (string) $errorAnalysis->getErrorMessage());
    }

    public function testScannedPdfRendersPagesWithPdftoppmForVisionScreening(): void
    {
        // A 2-page PDF with empty text streams simulates a scanned exam PDF.
        $scannedPdf = $this->buildMultiPageTextPdf(['', '']);
        $document = $this->uploadDocument('scanned_exam.pdf', $scannedPdf, 'Gescande examenbundel');

        $renderedImagesCount = 0;
        $analyzer = $this->buildAnalyzer(
            function (string $method, string $url, array $options) use (&$renderedImagesCount): MockResponse {
                $body = json_decode((string) ($options['body'] ?? ''), true);
                foreach ((array) ($body['messages'][1]['content'] ?? []) as $part) {
                    if (is_array($part) && 'image_url' === ($part['type'] ?? null)) {
                        $renderedImagesCount++;
                    }
                }

                return $this->chatJsonResponse(
                    [
                        'section_summary' => 'Twee gescande pagina\'s met handgeschreven eigen samenvatting.',
                        'visible_excerpt' => 'Hoofdstuk 3 - Elektromagnetisme',
                        'detected_type_hint' => 'notes',
                        'detected_language' => 'nl',
                        'topics' => ['Elektromagnetisme'],
                        'findings' => [],
                    ]
                );
            },
            new KennyConfig(apiUrl: 'http://kenny:8000/v1'),
        );

        $analysis = $analyzer->analyze($document);
        $this->assertNotNull($analysis);
        $this->assertSame(2, $renderedImagesCount, 'Expected both scanned PDF pages to be rendered via pdftoppm.');
        $this->assertSame(DocumentOerStatus::CLEAN, $analysis->getStatus());
        $this->assertSame(DocumentAnalysis::EXTRACTION_VISION, $analysis->getExtractionMethod());
        $this->assertSame(2, $analysis->getPageCount());
        $this->assertSame(2, $analysis->getPagesAnalyzed());
    }

    public function testSharedFileReusesCompletedAnalysisWithoutCallingKennyAgain(): void
    {
        $first = $this->uploadDocument('shared_notes.txt', 'Zelfgeschreven samenvatting Analyse 1 over reeksen en integralen.');
        $fileName = (string) $first->getFileName();

        $analyzer = $this->buildAnalyzer(
            fn() => $this->chatJsonResponse(
                [
                    'compliance_summary' => 'Eigen samenvatting.',
                    'findings' => [],
                    'description' => 'Samenvatting Analyse 1.',
                    'detected_type' => 'summary',
                    'detected_language' => 'nl',
                    'topics' => ['Analyse'],
                ]
            ),
            new KennyConfig(apiUrl: 'http://kenny:8000/v1'),
        );
        $analyzer->analyze($first);

        $twin = DocumentFactory::createOne(
            [
                'file_name' => $fileName,
                'under_review' => true,
            ]
        );

        $strictAnalyzer = $this->buildAnalyzer(
            function (): MockResponse {
                $this->fail('Shared file twin must reuse the existing analysis without calling Kenny.');
            },
            new KennyConfig(apiUrl: 'http://kenny:8000/v1'),
        );

        $reused = $strictAnalyzer->analyze($twin);
        $this->assertNotNull($reused);
        $this->assertSame(DocumentOerStatus::CLEAN, $reused->getStatus());
        $this->assertSame('Samenvatting Analyse 1.', $reused->getDescription());
    }

    public function testOfficePreviewCompletionQueuesOerScreeningWhenEnabled(): void
    {
        self::enableFeature(Feature::DOCUMENT_OER_SCREENING);
        $document = $this->uploadDocument('lecture_summary.docx', 'PK office bytes');
        $document->setOerStatus(DocumentOerStatus::PENDING->value);
        $document->setPreviewStatus(Document::PREVIEW_PENDING);
        save($document);

        $container = self::getContainer();
        $handler = new GenerateDocumentPreviewHandler(
            $container->get(DocumentRepository::class),
            $container->get(EntityManagerInterface::class),
            new GotenbergConverter(
                new MockHttpClient([new MockResponse("%PDF-1.7\n%%EOF", ['http_code' => 200])]),
                'http://gotenberg.test',
            ),
            $container->get(DocumentPreviewStore::class),
            $container->get('default.storage'),
            new NullLogger(),
            $container->get(MessageBusInterface::class),
            new KennyConfig(apiUrl: 'http://kenny:8000/v1'),
            $container->get(FeatureFlags::class),
        );

        $handler(new GenerateDocumentPreview((int) $document->getId(), (string) $document->getFileName()));

        $sent = $this->oerTransport()->getSent();
        $this->assertCount(1, $sent);
        $msg = $sent[0]->getMessage();
        $this->assertInstanceOf(ScreenDocumentForOer::class, $msg);
        $this->assertSame($document->getId(), $msg->documentId);
        $this->assertSame($document->getFileName(), $msg->fileName);
    }

    public function testTransientKennyFailureBubblesAndTerminalFailureListenerMarksError(): void
    {
        $document = $this->uploadDocument('notes.txt', 'Korte notities voor Werktuigkunde.');
        $document->setOerStatus(DocumentOerStatus::PENDING->value);
        save($document);

        $analyzer = $this->buildAnalyzer(
            fn() => new MockResponse('GPU busy', ['http_code' => 503]),
            new KennyConfig(apiUrl: 'http://kenny:8000/v1'),
        );
        $handler = new ScreenDocumentForOerHandler(
            self::getContainer()->get(DocumentRepository::class),
            $analyzer,
            self::getContainer()->get(MessageBusInterface::class),
        );
        $message = new ScreenDocumentForOer((int) $document->getId(), (string) $document->getFileName());

        try {
            $handler($message);
            $this->fail('503 must bubble KennyUnavailableException so Messenger retries.');
        } catch (KennyUnavailableException $e) {
            $this->assertStringContainsString('503', $e->getMessage());
        }

        refresh($document);
        $this->assertSame(DocumentOerStatus::PENDING->value, $document->getOerStatus());

        // Simulate retries exhausted.
        self::getContainer()->get(EventDispatcherInterface::class)->dispatch(
            new WorkerMessageFailedEvent(new Envelope($message, [new RedeliveryStamp(3)]), 'oer_screening', $e)
        );

        refresh($document);
        $this->assertSame(DocumentOerStatus::ERROR->value, $document->getOerStatus());
        $latest = self::getContainer()->get(DocumentAnalysisRepository::class)->findLatestForDocument($document);
        $this->assertNotNull($latest);
        $this->assertSame(DocumentOerStatus::ERROR, $latest->getStatus());
        $this->assertStringContainsString('503', (string) $latest->getErrorMessage());
    }

    public function testUnsupportedFileIsSkippedCleanly(): void
    {
        $document = $this->uploadDocument('cad_model.zip', 'PK zip archive');
        $analyzer = $this->buildAnalyzer(
            function (): MockResponse {
                $this->fail('Unsupported archive must not call Kenny.');
            },
            new KennyConfig(apiUrl: 'http://kenny:8000/v1'),
        );

        $analysis = $analyzer->analyze($document);
        $this->assertNotNull($analysis);
        $this->assertSame(DocumentOerStatus::SKIPPED, $analysis->getStatus());
        $this->assertSame('unsupported_type', $analysis->getSkipReason());
    }

    public function testBackfillCommandCountsPendingAndOutdatedRubric(): void
    {
        DocumentFactory::createOne(['file_name' => 'pending-1.pdf', 'under_review' => true]);
        DocumentFactory::createOne(['file_name' => 'approved-1.pdf', 'under_review' => false]);
        DocumentFactory::createOne(['file_name' => 'archive-1.zip', 'under_review' => true]);
        DocumentFactory::createOne(
            [
                'file_name' => 'office-pending.docx',
                'under_review' => true,
                'preview_status' => Document::PREVIEW_PENDING,
            ]
        );

        $tester = new CommandTester((new Application(self::$kernel))->find('app:documents:screen-oer'));

        $tester->execute(['--pending-only' => true, '--dry-run' => true]);
        $this->assertSame(0, $tester->getStatusCode());
        $display = preg_replace('/\s+/', ' ', $tester->getDisplay()) ?? '';
        $this->assertStringContainsString('1 document(s) would be queued', $display);
        $this->assertStringContainsString('Skipped 1 unsupported and 1 office file(s)', $display);

        $tester->execute(['--dry-run' => true]);
        $this->assertSame(0, $tester->getStatusCode());
        $displayAll = preg_replace('/\s+/', ' ', $tester->getDisplay()) ?? '';
        $this->assertStringContainsString('2 document(s) would be queued', $displayAll);
    }

    public function testCommandSelectsWhatItSaysAndLeavesTheUploadQueueAlone(): void
    {
        $create = static fn(string $file, ?DocumentOerStatus $status) => DocumentFactory::createOne(
            ['file_name' => $file, 'under_review' => false, 'oer_status' => $status?->value]
        );
        $failed = $create('failed.pdf', DocumentOerStatus::ERROR);
        $create('unscreened-1.pdf', null);
        $create('unscreened-2.pdf', null);
        $clean = $create('clean.pdf', DocumentOerStatus::CLEAN);
        $em = self::getContainer()->get(EntityManagerInterface::class);
        $em->persist((new DocumentAnalysis($clean, 'clean.pdf', 'old'))->setStatus(DocumentOerStatus::CLEAN));
        $em->flush();

        $container = self::getContainer();
        $config = new KennyConfig(apiUrl: 'http://kenny:8000/v1', embeddingModel: 'bge-m3');
        $tester = new CommandTester(
            new ScreenDocumentsForOerCommand(
                $em->getConnection(),
                $container->get(DocumentRepository::class),
                $this->buildAnalyzer(fn() => new MockResponse(''), $config),
                $config,
                $container->get(OerRubricLoader::class),
                $container->get(MessageBusInterface::class),
            )
        );
        $backfill = self::getContainer()->get('messenger.transport.oer_backfill');

        $this->assertSame(0, $tester->execute(['--failed' => true, '--limit' => 1]));
        $this->assertCount(1, $backfill->getSent());
        $message = $backfill->getSent()[0]->getMessage();
        $this->assertInstanceOf(ScreenDocumentForOer::class, $message);
        $this->assertSame($failed->getId(), $message->documentId);

        $this->assertSame(0, $tester->execute(['--missing-embedding' => true]));
        $this->assertCount(2, $backfill->getSent());
        $message = $backfill->getSent()[1]->getMessage();
        $this->assertInstanceOf(EmbedDocument::class, $message);
        $this->assertSame($clean->getId(), $message->documentId);
        refresh($clean);
        $this->assertSame(DocumentOerStatus::CLEAN->value, $clean->getOerStatus());

        $this->assertSame(0, $tester->execute(['--outdated-rubric' => true]));
        $this->assertCount(3, $backfill->getSent());

        $this->assertSame(2, $tester->execute(['--missing-embedding' => true, '--failed' => true]));
        $this->assertCount(3, $backfill->getSent());
        $this->assertCount(0, $this->oerTransport()->getSent());
    }

    public function testDocumentAnalysisListenerClearsStaleStatusWhenFileReplaced(): void
    {
        $document = $this->uploadDocument('v1.txt', 'First version');
        $document->setOerStatus(DocumentOerStatus::FLAGGED->value);
        $document->setOerRiskLevel(DocumentOerRiskLevel::HIGH->value);
        save($document);

        $document->setFile($this->uploadedFile('v2.txt', 'Clean second version'));
        save($document);
        $this->storedFiles[] = (string) $document->getFileName();

        refresh($document);
        $this->assertNull($document->getOerStatus());
        $this->assertNull($document->getOerRiskLevel());
    }

    public function testScreeningDoesNotTouchTheUpdatedDate(): void
    {
        $document = $this->uploadDocument('notes.txt', 'Eigen samenvatting met genoeg tekst.');
        $connection = self::getContainer()->get(EntityManagerInterface::class)->getConnection();
        $connection->executeStatement(
            "UPDATE document SET updated_at = '2020-01-01 00:00:00' WHERE id = :id",
            ['id' => $document->getId()],
        );
        refresh($document);

        $analysis = $this->buildAnalyzer(
            fn() => $this->chatJsonResponse(['findings' => []]),
            new KennyConfig(apiUrl: 'http://kenny:8000/v1'),
        )->analyze($document);

        $this->assertSame(DocumentOerStatus::CLEAN, $analysis?->getStatus());
        refresh($document);
        $this->assertSame(DocumentOerStatus::CLEAN->value, $document->getOerStatus());
        $this->assertSame('2020-01-01', $document->getUpdatedAt()->format('Y-m-d'));
    }

    public function testResultForAFileReplacedMeanwhileIsDropped(): void
    {
        $document = $this->uploadDocument('notes.txt', 'Eigen samenvatting met genoeg tekst.');
        $connection = self::getContainer()->get(EntityManagerInterface::class)->getConnection();

        $this->buildAnalyzer(
            function () use ($connection, $document): MockResponse {
                $connection->executeStatement(
                    "UPDATE document SET file_name = 'replaced.txt' WHERE id = :id",
                    ['id' => $document->getId()],
                );

                return $this->chatJsonResponse(['findings' => []]);
            },
            new KennyConfig(apiUrl: 'http://kenny:8000/v1'),
        )->analyze($document);

        refresh($document);
        $this->assertNull($document->getOerStatus());
        $this->assertSame(0, self::getContainer()->get(DocumentAnalysisRepository::class)->count(['document' => $document->getId()]));
    }

    /**
     * @param array<string, mixed> $answer
     */
    #[DataProvider('answersThatAreNotClean')]
    public function testAnUnusableAnswerIsNeverClean(array $answer, DocumentOerStatus $expected): void
    {
        $document = $this->uploadDocument('exam.txt', 'Officieel examen, vraag 1: bereken de eigenwaarden.');
        $analysis = $this->buildAnalyzer(
            fn() => $this->chatJsonResponse($answer),
            new KennyConfig(apiUrl: 'http://kenny:8000/v1'),
        )->analyze($document);

        $this->assertSame($expected, $analysis?->getStatus());
        if (DocumentOerStatus::FLAGGED === $expected) {
            $this->assertSame('OER-98-EXAM-COPY', $analysis->getFindings()[0]['rule_id']);
        } else {
            $this->assertNotNull($analysis->getErrorMessage());
        }
    }

    /** @return iterable<string, array{array<string, mixed>, DocumentOerStatus}> */
    public static function answersThatAreNotClean(): iterable
    {
        $finding = static fn(string $ruleId): array => [
            'findings' => [['rule_id' => $ruleId, 'severity' => 'high', 'page' => 1, 'quote' => 'q', 'rationale' => 'r']],
        ];

        yield 'shortened rule id' => [$finding('OER-98'), DocumentOerStatus::FLAGGED];
        yield 'lowercase rule id' => [$finding('oer-98-exam-copy'), DocumentOerStatus::FLAGGED];
        yield 'rule id in brackets' => [$finding('[OER-98-EXAM-COPY]'), DocumentOerStatus::FLAGGED];
        yield 'ambiguous rule id' => [$finding('OER-99'), DocumentOerStatus::ERROR];
        yield 'invented rule id' => [$finding('OER-1'), DocumentOerStatus::ERROR];
        yield 'finding as text' => [['findings' => ['Officieel examen']], DocumentOerStatus::ERROR];
        yield 'one finding instead of a list' => [['findings' => $finding('OER-98')['findings'][0]], DocumentOerStatus::ERROR];
        yield 'no findings key' => [['description' => 'Een examen.'], DocumentOerStatus::ERROR];
    }

    public function testAMalformedAnswerIsAskedForOnceMore(): void
    {
        $document = $this->uploadDocument('notes.txt', 'Eigen samenvatting met genoeg tekst.');
        $malformed = new MockResponse((string) json_encode(['choices' => [['message' => ['content' => '{"findings": [']]]]));
        $calls = 0;
        $analysis = $this->buildAnalyzer(
            function () use (&$calls, $malformed): MockResponse {
                return 1 === ++$calls ? $malformed : $this->chatJsonResponse(['findings' => []]);
            },
            new KennyConfig(apiUrl: 'http://kenny:8000/v1'),
        )->analyze($document);

        $this->assertSame(2, $calls);
        $this->assertSame(DocumentOerStatus::CLEAN, $analysis?->getStatus());
    }

    public function testARejectedKeyIsNotAskedAgain(): void
    {
        $document = $this->uploadDocument('notes.txt', 'Eigen samenvatting met genoeg tekst.');
        $calls = 0;
        $analysis = $this->buildAnalyzer(
            function () use (&$calls): MockResponse {
                ++$calls;

                return new MockResponse('no', ['http_code' => 401]);
            },
            new KennyConfig(apiUrl: 'http://kenny:8000/v1'),
        )->analyze($document);

        $this->assertSame(1, $calls);
        $this->assertSame(DocumentOerStatus::ERROR, $analysis?->getStatus());
    }

    public function testADamagedPdfIsAnErrorRightAway(): void
    {
        $document = $this->uploadDocument('broken.pdf', '%PDF-1.4 garbage');
        $analysis = $this->buildAnalyzer(
            function (): MockResponse {
                $this->fail('There is nothing to send to Kenny.');
            },
            new KennyConfig(apiUrl: 'http://kenny:8000/v1'),
        )->analyze($document);

        $this->assertSame(DocumentOerStatus::ERROR, $analysis?->getStatus());
        $this->assertStringContainsString('pdftotext', (string) $analysis->getErrorMessage());
    }

    #[DataProvider('quotes')]
    public function testQuotesAreLookedUpInTheDocument(string $quote, int $citedPage, ?int $expectedPage, bool $verified): void
    {
        $document = $this->uploadDocument(
            'exam.pdf',
            $this->buildMultiPageTextPdf(
                [
                    'Voorblad van het vak Numerieke Wiskunde, eerste zittijd, academiejaar 2025-2026.',
                    "Niets op deze bladzijde schrijven.\nVraag 1: bereken de eigenwaarden van de matrix en toon elke stap.",
                ]
            ),
        );
        $analysis = $this->buildAnalyzer(
            fn() => $this->chatJsonResponse(
                ['findings' => [['rule_id' => 'OER-98-EXAM-COPY', 'page' => $citedPage, 'quote' => $quote, 'rationale' => 'r']]]
            ),
            new KennyConfig(apiUrl: 'http://kenny:8000/v1'),
        )->analyze($document);

        $this->assertSame(DocumentOerStatus::FLAGGED, $analysis?->getStatus(), 'A doubtful quote is marked, not dropped.');
        $this->assertSame($expectedPage, $analysis->getFindings()[0]['page']);
        $this->assertSame($verified, $analysis->getFindings()[0]['quote_verified'] ?? null);
    }

    /** @return iterable<string, array{string, int, ?int, bool}> */
    public static function quotes(): iterable
    {
        yield 'literal' => ['Niets op deze bladzijde schrijven', 2, 2, true];
        yield 'over a line break, other punctuation' => ['"niets op deze bladzijde schrijven - Vraag 1', 2, 2, true];
        yield 'with a part left out' => ['Niets op deze bladzijde ... toon elke stap', 2, 2, true];
        yield 'on another page than cited' => ['Vraag 1: bereken de eigenwaarden', 1, 2, true];
        yield 'page that does not exist' => ['Vraag 1: bereken de eigenwaarden', 99, 2, true];
        yield 'invented' => ['Verbetersleutel, niet verspreiden', 1, 1, false];
        yield 'invented on an invented page' => ['Verbetersleutel, niet verspreiden', 99, null, false];
    }

    public function testAQuoteFromAnImageCannotBeCheckedInTheText(): void
    {
        $document = $this->uploadDocument('photo.png', $this->createTinyPng());
        $analysis = $this->buildAnalyzer(
            fn() => $this->chatJsonResponse(
                ['findings' => [['rule_id' => 'OER-98-EXAM-COPY', 'page' => 1, 'quote' => 'Examen', 'rationale' => 'r']]]
            ),
            new KennyConfig(apiUrl: 'http://kenny:8000/v1'),
        )->analyze($document);

        $finding = $analysis?->getFindings()[0] ?? [];
        $this->assertArrayHasKey('quote_verified', $finding);
        $this->assertNull($finding['quote_verified']);
    }

    public function testOfficeFileWithoutItsPdfCopyIsConvertedAgain(): void
    {
        $document = $this->uploadDocument('slides.docx', 'PK office bytes');
        $document->setPreviewStatus(Document::PREVIEW_READY);
        $document->setOerStatus(DocumentOerStatus::PENDING->value);
        save($document);
        $container = self::getContainer();
        $container->get('messenger.transport.async')->reset();

        $handler = new ScreenDocumentForOerHandler(
            $container->get(DocumentRepository::class),
            $this->buildAnalyzer(fn() => new MockResponse(''), new KennyConfig(apiUrl: 'http://kenny:8000/v1')),
            $container->get(MessageBusInterface::class),
        );
        $handler(new ScreenDocumentForOer((int) $document->getId(), (string) $document->getFileName()));

        refresh($document);
        $this->assertSame(Document::PREVIEW_PENDING, $document->getPreviewStatus());
        $sent = $container->get('messenger.transport.async')->getSent();
        $this->assertCount(1, $sent);
        $this->assertInstanceOf(GenerateDocumentPreview::class, $sent[0]->getMessage());
    }

    /** A moderator may ask for a screening while the automatic one is switched off. */
    #[DataProvider('statusesAfterConversion')]
    public function testConversionQueuesTheScreeningThatWaitsForIt(?DocumentOerStatus $status, bool $featureOn, int $expected): void
    {
        if ($featureOn) {
            self::enableFeature(Feature::DOCUMENT_OER_SCREENING);
        }
        $document = $this->uploadDocument('slides.docx', 'PK office bytes');
        $document->setPreviewStatus(Document::PREVIEW_PENDING);
        $document->setOerStatus($status?->value);
        save($document);

        $container = self::getContainer();
        $handler = new GenerateDocumentPreviewHandler(
            $container->get(DocumentRepository::class),
            $container->get(EntityManagerInterface::class),
            new GotenbergConverter(new MockHttpClient([new MockResponse("%PDF-1.7\n%%EOF")]), 'http://gotenberg.test'),
            $container->get(DocumentPreviewStore::class),
            $container->get('default.storage'),
            new NullLogger(),
            $container->get(MessageBusInterface::class),
            new KennyConfig(apiUrl: 'http://kenny:8000/v1'),
            $container->get(FeatureFlags::class),
        );
        $handler(new GenerateDocumentPreview((int) $document->getId(), (string) $document->getFileName()));

        $this->assertCount($expected, $this->oerTransport()->getSent());
    }

    /** @return iterable<string, array{?DocumentOerStatus, bool, int}> */
    public static function statusesAfterConversion(): iterable
    {
        yield 'asked for by hand, switch off' => [DocumentOerStatus::PENDING, false, 1];
        yield 'never screened, switch off' => [null, false, 0];
        yield 'skipped because the conversion failed before' => [DocumentOerStatus::SKIPPED, true, 1];
        yield 'already screened' => [DocumentOerStatus::CLEAN, true, 0];
    }

    public function testMissingEmbeddingIsMadeWithoutScreeningAgain(): void
    {
        $document = $this->uploadDocument('notes.txt', 'Eigen samenvatting met genoeg tekst.');
        $flagged = ['findings' => [['rule_id' => 'OER-98-EXAM-COPY', 'page' => 1, 'quote' => 'Eigen samenvatting', 'rationale' => 'r']]];
        $analysis = $this->buildAnalyzer(
            fn() => $this->chatJsonResponse($flagged),
            new KennyConfig(apiUrl: 'http://kenny:8000/v1'),
        )->analyze($document);
        $this->assertNotNull($analysis);
        $analysis->setModeratorDisposition(DocumentAnalysisDisposition::DISMISSED);

        $urls = [];
        $embedded = $this->buildAnalyzer(
            function (string $method, string $url) use (&$urls): MockResponse {
                $urls[] = $url;

                return new MockResponse((string) json_encode(['model' => 'bge-m3', 'data' => [['embedding' => [0.5, 0.25]]]]));
            },
            new KennyConfig(apiUrl: 'http://kenny:8000/v1', embeddingModel: 'bge-m3'),
        )->embed($document);

        $this->assertSame(['http://kenny:8000/v1/embeddings'], $urls);
        $this->assertSame($analysis, $embedded);
        $this->assertSame(DocumentAnalysis::EMBEDDING_READY, $embedded->getEmbeddingStatus());
        $this->assertSame(DocumentAnalysisDisposition::DISMISSED, $embedded->getModeratorDisposition());
        $this->assertSame(1, self::getContainer()->get(DocumentAnalysisRepository::class)->count(['document' => $document->getId()]));
    }

    public function testSampledScanIsPartialRatherThanClean(): void
    {
        $document = $this->uploadDocument('scan.pdf', $this->buildMultiPageTextPdf(array_fill(0, 12, '')));
        $analysis = $this->buildAnalyzer(
            fn() => $this->chatJsonResponse(['section_summary' => 's', 'findings' => []]),
            new KennyConfig(apiUrl: 'http://kenny:8000/v1', maxVisionPages: 4),
        )->analyze($document);

        $this->assertSame(DocumentOerStatus::PARTIAL, $analysis?->getStatus());
        $this->assertSame(4, $analysis->getPagesAnalyzed());
        $this->assertSame(12, $analysis->getPageCount());
    }

    public function testPagesWithAnUnusableAnswerMakeALongDocumentPartial(): void
    {
        $page = static fn(int $n): string => implode("\n", array_fill(0, 45, "Pagina $n: eigen uitleg over reeksen, integralen en limieten in detail."));
        $document = $this->uploadDocument('long.pdf', $this->buildMultiPageTextPdf([$page(1), $page(2)]));
        $calls = 0;
        $analysis = $this->buildAnalyzer(
            function () use (&$calls): MockResponse {
                // The second chunk, and the second attempt at it.
                return $this->chatJsonResponse(in_array(++$calls, [2, 3], true) ? ['section_summary' => 's'] : ['findings' => []]);
            },
            new KennyConfig(apiUrl: 'http://kenny:8000/v1', chunkMaxChars: 4000),
        )->analyze($document);

        $this->assertSame(4, $calls);
        $this->assertSame(DocumentOerStatus::PARTIAL, $analysis?->getStatus());
        $this->assertSame(1, $analysis->getPagesAnalyzed());
    }

    #[DataProvider('imageSizesOnAPage')]
    public function testScanWithAWatermarkIsLookedAt(int $width, int $height, int $expectedImages): void
    {
        $document = $this->uploadDocument(
            'watermark.pdf',
            $this->buildImagePdf($width, $height, 'Downloaded by a student from a sharing platform on 1 January 2026'),
        );
        $images = 0;
        $analysis = $this->buildAnalyzer(
            function (string $method, string $url, array $options) use (&$images): MockResponse {
                $images += substr_count((string) $options['body'], '"type":"image_url"');

                return $this->chatJsonResponse(['findings' => []]);
            },
            new KennyConfig(apiUrl: 'http://kenny:8000/v1'),
        )->analyze($document);

        $this->assertSame($expectedImages, $images);
        $this->assertSame(DocumentOerStatus::CLEAN, $analysis?->getStatus());
        $this->assertSame(1, $analysis->getPagesAnalyzed());
    }

    /** @return iterable<string, array{int, int, int}> points on a page of 595 x 842 */
    public static function imageSizesOnAPage(): iterable
    {
        yield 'full page scan' => [595, 842, 1];
        yield 'small logo' => [100, 80, 0];
    }

    public function testPhotoTooLargeToDecodeIsSkipped(): void
    {
        // Only the header matters: the size is read before anything is decoded.
        $header = pack('NNCCCCC', 30000, 30000, 8, 2, 0, 0, 0);
        $png = "\x89PNG\r\n\x1a\n" . pack('N', 13) . 'IHDR' . $header . pack('N', crc32('IHDR' . $header));
        $document = $this->uploadDocument('huge.png', $png);

        $previous = (string) ini_get('memory_limit');
        ini_set('memory_limit', '512M');
        try {
            $analysis = $this->buildAnalyzer(
                function (): MockResponse {
                    $this->fail('A photo that cannot be decoded must not reach Kenny.');
                },
                new KennyConfig(apiUrl: 'http://kenny:8000/v1'),
            )->analyze($document);
        } finally {
            ini_set('memory_limit', $previous);
        }

        $this->assertSame(DocumentOerStatus::SKIPPED, $analysis?->getStatus());
        $this->assertSame('image_too_large', $analysis->getSkipReason());
    }

    /**
     * @param callable(string, string, array<string, mixed>): MockResponse $respond
     */
    private function buildAnalyzer(callable $respond, KennyConfig $config): DocumentAnalyzer
    {
        $container = self::getContainer();

        return new DocumentAnalyzer(
            $container->get(EntityManagerInterface::class),
            $container->get(DocumentAnalysisRepository::class),
            $container->get(DocumentRepository::class),
            $container->get(DocumentContentExtractor::class),
            $container->get(OerRubricLoader::class),
            new KennyClient(new MockHttpClient($respond), $config),
            $container->get(DocumentAnalysisPrompts::class),
            $container->get(DocumentEmbeddingTextBuilder::class),
            new NullLogger(),
        );
    }

    /**
     * @param array<string, mixed> $payload
     */
    private function chatJsonResponse(array $payload, string $model = 'gemma-4-26b-a4b'): MockResponse
    {
        return new MockResponse(
            (string) json_encode(
                [
                    'model' => $model,
                    'choices' => [
                        [
                            'message' => [
                                'content' => (string) json_encode($payload, JSON_UNESCAPED_UNICODE),
                            ],
                        ],
                    ],
                ]
            ),
            ['http_code' => 200]
        );
    }

    private function uploadDocument(
        string $originalName,
        string $contents,
        string $name = 'Test document',
    ): Document {
        $document = DocumentFactory::new()->withoutPersisting()->create(['name' => $name, 'under_review' => true]);
        $document->setFile($this->uploadedFile($originalName, $contents));
        save($document);
        $this->storedFiles[] = (string) $document->getFileName();

        return $document;
    }

    private function uploadedFile(string $originalName, string $contents): UploadedFile
    {
        $path = tempnam(sys_get_temp_dir(), 'oer_test_');
        file_put_contents($path, $contents);

        return new UploadedFile($path, $originalName, null, null, true);
    }

    /**
     * Builds a minimal valid multi-page PDF with real text streams readable by `pdftotext`.
     *
     * @param list<string> $pageTexts
     */
    private function buildMultiPageTextPdf(array $pageTexts): string
    {
        $objects = [];
        $objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
        $pageObjectIds = [];
        $nextId = 4;

        foreach ($pageTexts as $text) {
            $contentId = $nextId++;
            $pageId = $nextId++;
            $pageObjectIds[] = $pageId;

            $escapedLines = [];
            foreach (explode("\n", $text) as $idx => $line) {
                if ('' === trim($line)) {
                    continue;
                }
                $ascii = preg_replace('/[^\x20-\x7E]/', ' ', $line) ?? '';
                $escaped = str_replace(['\\', '(', ')'], ['\\\\', '\\(', '\\)'], $ascii);
                $y = 810 - ($idx * 15);
                $escapedLines[] = sprintf('BT /F1 10 Tf 36 %d Td (%s) Tj ET', $y, $escaped);
            }
            $stream = implode("\n", $escapedLines);
            $objects[$contentId] = sprintf("<< /Length %d >>\nstream\n%s\nendstream", strlen($stream), $stream);
            $objects[$pageId] = sprintf(
                '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents %d 0 R >>',
                $contentId
            );
        }

        $kids = implode(' ', array_map(static fn(int $id): string => $id . ' 0 R', $pageObjectIds));
        $objects[2] = sprintf('<< /Type /Pages /Kids [%s] /Count %d >>', $kids, count($pageObjectIds));
        $objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
        ksort($objects);

        $pdf = "%PDF-1.4\n";
        $offsets = [0 => 0];
        foreach ($objects as $id => $body) {
            $offsets[$id] = strlen($pdf);
            $pdf .= sprintf("%d 0 obj\n%s\nendobj\n", $id, $body);
        }

        $xrefOffset = strlen($pdf);
        $count = count($objects) + 1;
        $pdf .= sprintf("xref\n0 %d\n0000000000 65535 f \n", $count);
        for ($i = 1; $i < $count; $i++) {
            $pdf .= sprintf("%010d 00000 n \n", $offsets[$i]);
        }
        $pdf .= sprintf("trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n", $count, $xrefOffset);

        return $pdf;
    }

    /** A one-page PDF with a grey image of this size (in points) and one line of text. */
    private function buildImagePdf(int $width, int $height, string $text): string
    {
        $pixels = (string) gzcompress(str_repeat("\x80", 100 * 140));
        $content = sprintf("q %d 0 0 %d 0 0 cm /Im1 Do Q\nBT /F1 10 Tf 36 810 Td (%s) Tj ET", $width, $height, $text);
        $objects = [
            '<< /Type /Catalog /Pages 2 0 R >>',
            '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
            '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R'
                . ' /Resources << /Font << /F1 5 0 R >> /XObject << /Im1 6 0 R >> >> >>',
            sprintf("<< /Length %d >>\nstream\n%s\nendstream", strlen($content), $content),
            '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
            sprintf(
                "<< /Type /XObject /Subtype /Image /Width 100 /Height 140 /ColorSpace /DeviceGray"
                . " /BitsPerComponent 8 /Filter /FlateDecode /Length %d >>\nstream\n%s\nendstream",
                strlen($pixels),
                $pixels,
            ),
        ];

        $pdf = "%PDF-1.4\n";
        $xref = "0000000000 65535 f \n";
        foreach ($objects as $index => $body) {
            $xref .= sprintf("%010d 00000 n \n", strlen($pdf));
            $pdf .= sprintf("%d 0 obj\n%s\nendobj\n", $index + 1, $body);
        }

        return $pdf . sprintf("xref\n0 7\n%strailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n", $xref, strlen($pdf));
    }

    private function createTinyPng(): string
    {
        $img = imagecreatetruecolor(64, 64);
        $white = imagecolorallocate($img, 255, 255, 255);
        imagefilledrectangle($img, 0, 0, 64, 64, $white);
        ob_start();
        imagepng($img);
        $bytes = (string) ob_get_clean();
        imagedestroy($img);

        return $bytes;
    }

    private function oerTransport(): InMemoryTransport
    {
        return self::getContainer()->get('messenger.transport.oer_screening');
    }

    private function documentsDir(): string
    {
        return \dirname(__DIR__, 3) . '/data/documents';
    }
}
