<?php

namespace App\Tests\Service\DocumentAnalysis;

use App\Constants\DocumentOerRiskLevel;
use App\Constants\DocumentOerStatus;
use App\Constants\Feature;
use App\Entity\Document;
use App\Entity\DocumentAnalysis;
use App\EventListener\DocumentAnalysisListener;
use App\Factory\DocumentFactory;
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

    /**
     * @param callable(string, string, array<string, mixed>): MockResponse $respond
     */
    private function buildAnalyzer(callable $respond, KennyConfig $config): DocumentAnalyzer
    {
        $container = self::getContainer();

        return new DocumentAnalyzer(
            $container->get(EntityManagerInterface::class),
            $container->get(DocumentAnalysisRepository::class),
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
