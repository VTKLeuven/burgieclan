<?php

namespace App\Tests\Service\DocumentAnalysis;

use App\Constants\DocumentOerRiskLevel;
use App\Service\DocumentAnalysis\DocumentContentExtractor;
use App\Service\DocumentAnalysis\KennyClient;
use App\Service\DocumentAnalysis\KennyConfig;
use App\Service\DocumentAnalysis\KennyRequestException;
use App\Service\DocumentAnalysis\KennyUnavailableException;
use App\Service\DocumentAnalysis\OerRubricLoader;
use PHPUnit\Framework\TestCase;
use Symfony\Component\HttpClient\MockHttpClient;
use Symfony\Component\HttpClient\Response\MockResponse;

class KennyClientAndRubricTest extends TestCase
{
    public function testRubricLoadsVersionedRulesAndAllowedExceptions(): void
    {
        $loader = new OerRubricLoader(\dirname(__DIR__, 3) . '/resources/oer/rubric.json');
        $rubric = $loader->load();

        $this->assertNotSame('', $rubric->version);
        $this->assertNotEmpty($rubric->allowedExceptions);
        $examRule = $rubric->getRule('OER-98-EXAM-COPY');
        $this->assertNotNull($examRule);
        $this->assertNotNull($rubric->getRule('OER-99-COMMERCIAL'));
        $this->assertNotNull($rubric->getRule('OER-99-TRANSCRIPT'));
        $this->assertNotNull($rubric->getRule('COPYRIGHT-TEXTBOOK'));
        $this->assertNotNull($rubric->getRule('COPYRIGHT-COURSE-MATERIAL'));
        $this->assertNotNull($rubric->getRule('PRIVACY-GDPR'));
        $this->assertSame(DocumentOerRiskLevel::HIGH, $examRule->defaultSeverity);

        $prompt = $rubric->formatForPrompt();
        $this->assertStringContainsString('EXPLICITLY ALLOWED ON BURGIECLAN', $prompt);
        $this->assertStringContainsString('ALLOW-STUDENT-SUMMARY', $prompt);
        $this->assertStringContainsString('OER-98-EXAM-COPY', $prompt);
    }

    public function testChatJsonSendsOpenAiPayloadAndStripsThinkAndFences(): void
    {
        $captured = [];
        $http = new MockHttpClient(
            function (string $method, string $url, array $options) use (&$captured): MockResponse {
                $captured = [
                    'method' => $method,
                    'url' => $url,
                    'headers' => $options['normalized_headers'] ?? [],
                    'body' => json_decode((string) ($options['body'] ?? ''), true),
                ];

                return new MockResponse(
                    (string) json_encode(
                        [
                            'model' => 'gemma-4-26b-a4b',
                            'choices' => [
                                [
                                    'message' => [
                                        'content' => "<think>checking rubric</think>\n```json\n{\"findings\":[],\"description\":\"Ok\"}\n```",
                                    ],
                                ],
                            ],
                        ]
                    ),
                    ['http_code' => 200]
                );
            }
        );

        $client = new KennyClient(
            $http,
            new KennyConfig(
                apiUrl: 'https://llm.vtk.be/api/',
                apiKey: 'sk-test-token',
                model: 'kenny-active',
            ),
        );

        $result = $client->chatJson([['role' => 'user', 'content' => 'hello']]);

        $this->assertSame('POST', $captured['method']);
        $this->assertSame('https://llm.vtk.be/api/chat/completions', $captured['url']);
        $this->assertSame(['Authorization: Bearer sk-test-token'], $captured['headers']['authorization'] ?? []);
        $this->assertSame('kenny-active', $captured['body']['model']);
        $this->assertSame(['type' => 'json_object'], $captured['body']['response_format']);
        $this->assertSame(['enable_thinking' => false], $captured['body']['chat_template_kwargs']);
        $this->assertSame('gemma-4-26b-a4b', $result['model']);
        $this->assertSame(['findings' => [], 'description' => 'Ok'], $result['data']);
    }

    public function testChatJsonClassifiesTransientAndVisionErrors(): void
    {
        $unavailableClient = new KennyClient(
            new MockHttpClient([new MockResponse('loading model', ['http_code' => 503])]),
            new KennyConfig(apiUrl: 'http://kenny:8000/v1'),
        );

        try {
            $unavailableClient->chatJson([['role' => 'user', 'content' => 'ping']]);
            $this->fail('HTTP 503 must throw KennyUnavailableException for Messenger retry.');
        } catch (KennyUnavailableException $e) {
            $this->assertStringContainsString('503', $e->getMessage());
        }

        $visionRejectedClient = new KennyClient(
            new MockHttpClient([new MockResponse('{"error":"Model does not support image_url multimodal input"}', ['http_code' => 400])]),
            new KennyConfig(apiUrl: 'http://kenny:8000/v1'),
        );

        try {
            $visionRejectedClient->chatJson([['role' => 'user', 'content' => 'img']], vision: true);
            $this->fail('Unsupported vision model must throw KennyRequestException.');
        } catch (KennyRequestException $e) {
            $this->assertTrue($e->visionUnsupported);
            $this->assertSame(400, $e->statusCode);
        }
    }

    public function testEmbedReturnsFloatVectorAndMetadata(): void
    {
        $capturedUrl = '';
        $http = new MockHttpClient(
            function (string $method, string $url) use (&$capturedUrl): MockResponse {
                $capturedUrl = $url;

                return new MockResponse(
                    (string) json_encode(
                        [
                            'model' => 'bge-m3',
                            'data' => [
                                ['embedding' => [0.1, -0.25, 0.9]],
                            ],
                        ]
                    ),
                    ['http_code' => 200]
                );
            }
        );

        $client = new KennyClient(
            $http,
            new KennyConfig(
                apiUrl: 'https://llm.vtk.be/api',
                embeddingModel: 'bge-m3',
            ),
        );

        $res = $client->embed('Thermodynamica samenvatting');
        $this->assertSame('https://llm.vtk.be/api/embeddings', $capturedUrl);
        $this->assertSame('bge-m3', $res['model']);
        $this->assertSame(3, $res['dimensions']);
        $this->assertSame([0.1, -0.25, 0.9], $res['vector']);
    }

    public function testChunkTextPagesAndEvenPageSelectionCoverWholeDocument(): void
    {
        $pages = [
            1 => str_repeat('Alpha ', 200),
            2 => str_repeat('Beta ', 200),
            3 => str_repeat('Gamma ', 200),
            4 => str_repeat('Delta ', 200),
        ];

        $chunks = DocumentContentExtractor::chunkTextPages($pages, 1800);
        $this->assertGreaterThanOrEqual(2, count($chunks));
        $this->assertSame(1, $chunks[0]['start_page']);
        $this->assertSame(4, $chunks[count($chunks) - 1]['end_page']);

        $allPages = range(1, 100);
        $sampled = DocumentContentExtractor::selectPagesEvenly($allPages, 10);
        $this->assertCount(10, $sampled);
        $this->assertSame(1, $sampled[0]);
        $this->assertSame(100, $sampled[9]);
    }
}
