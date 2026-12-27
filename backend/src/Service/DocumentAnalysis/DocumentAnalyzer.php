<?php

namespace App\Service\DocumentAnalysis;

use App\Constants\DocumentOerRiskLevel;
use App\Constants\DocumentOerStatus;
use App\Entity\Document;
use App\Entity\DocumentAnalysis;
use App\Repository\DocumentAnalysisRepository;
use DateTimeImmutable;
use Doctrine\ORM\EntityManagerInterface;
use Psr\Log\LoggerInterface;

/**
 * Orchestrates full-document analysis on Kenny:
 *  1. Extracts text per page (text files or PDFs via pdftotext) and identifies scanned/image pages.
 *  2. Runs single-pass screening for compact text docs, or multi-page chunked map-reduce + batched
 *     vision analysis for long PDFs, scanned exams, and uploaded photos.
 *  3. Validates every finding against the loaded OER rubric (discarding hallucinated rule IDs and
 *     attaching authoritative rule titles & OER sources).
 *  4. Captures the AI document description, detected type, language, and topic tags.
 *  5. Optionally computes and stores a semantic embedding vector via Kenny's `/embeddings` endpoint
 *     (non-fatal if embeddings are unconfigured or unavailable).
 *  6. Persists a DocumentAnalysis row and updates Document::$oer_status / $oer_risk_level.
 *
 * Transient failures throw KennyUnavailableException so Messenger retries; permanent/model errors
 * are recorded cleanly as status=error so moderators see that screening did not complete.
 */
class DocumentAnalyzer
{
    private const VISION_BATCH_SIZE = 4;
    private const MAX_FINDINGS = 20;

    public function __construct(
        private readonly EntityManagerInterface $entityManager,
        private readonly DocumentAnalysisRepository $analysisRepository,
        private readonly DocumentContentExtractor $extractor,
        private readonly OerRubricLoader $rubricLoader,
        private readonly KennyClient $kennyClient,
        private readonly DocumentAnalysisPrompts $prompts,
        private readonly DocumentEmbeddingTextBuilder $embeddingTextBuilder,
        private readonly LoggerInterface $logger,
    ) {
    }

    /**
     * Runs analysis for one document and persists the result.
     *
     * Returns null when the document is waiting for its Office-to-PDF conversion to finish or
     * when its file changed before analysis completed.
     *
     * @throws KennyUnavailableException when Kenny is offline/busy/rate-limited (for Messenger retry)
     */
    public function analyze(Document $document, bool $force = false): ?DocumentAnalysis
    {
        $fileName = $document->getFileName();
        $rubric = $this->rubricLoader->load();

        if (null === $fileName || '' === trim($fileName)) {
            return $this->persistSkipped($document, '', $rubric->version, 'no_file');
        }

        // Reuse completed screening for migrated Seafile twins sharing the exact same stored file.
        if (!$force) {
            $reusable = $this->analysisRepository->findReusableByFileName($fileName, $rubric->version);
            if (null !== $reusable && $reusable->getDocument()->getId() !== $document->getId()) {
                $copy = (new DocumentAnalysis($document, $fileName, $rubric->version))
                    ->copyResultsFrom($reusable);
                $this->saveAndSyncDocument($document, $copy, $fileName);

                return $copy;
            }
        }

        $extracted = $this->extractor->extract($document);

        try {
            if ($extracted->waitingForPreview) {
                return null;
            }

            if (null !== $extracted->skipReason) {
                return $this->persistSkipped($document, $fileName, $rubric->version, $extracted->skipReason);
            }

            if (!$this->kennyClient->getConfig()->isConfigured()) {
                return $this->persistSkipped($document, $fileName, $rubric->version, 'kenny_not_configured');
            }

            $analysis = new DocumentAnalysis($document, $fileName, $rubric->version);
            $pageCount = max(1, $extracted->pageCount ?? 1);
            $analysis->setPageCount($pageCount);

            $config = $this->kennyClient->getConfig();
            $textChunks = DocumentContentExtractor::chunkTextPages($extracted->textPages, $config->chunkMaxChars);
            $selectedVisualPages = DocumentContentExtractor::selectPagesEvenly(
                $extracted->visualPageNumbers,
                $config->maxVisionPages,
            );
            $hasDirectImages = [] !== $extracted->directImages;
            $hasVisual = $hasDirectImages || [] !== $selectedVisualPages;
            $hasText = [] !== $textChunks;

            $modelsUsed = [];
            $chunksAnalyzed = 0;
            $pagesAnalyzed = count($extracted->textPages);
            $excerptParts = [];
            $visionSkippedNote = null;

            // Fast path: compact text-only document fits inside one single Kenny call.
            if ($hasText && !$hasVisual && 1 === count($textChunks)) {
                $chunk = $textChunks[0];
                $response = $this->kennyClient->chatJson(
                    $this->prompts->buildSinglePassMessages($document, $rubric, $chunk['text'], $pageCount),
                    vision: false,
                );
                $modelsUsed[] = $response['model'];
                $chunksAnalyzed = 1;
                $excerptParts[] = $chunk['text'];

                $finalPayload = $response['data'];
                $extractionMethod = 'text' === $extracted->sourceKind
                    ? DocumentAnalysis::EXTRACTION_TEXT
                    : DocumentAnalysis::EXTRACTION_PDFTOTEXT;
            } else {
                // Multi-page map-reduce: inspect every text chunk and every scanned/image batch.
                $sectionResults = [];
                $candidateFindings = [];
                $visualPagesSucceeded = 0;
                $visionUnsupportedEncountered = false;

                $totalTextChunks = count($textChunks);
                foreach ($textChunks as $idx => $chunk) {
                    $response = $this->kennyClient->chatJson(
                        $this->prompts->buildTextChunkMessages(
                            $document,
                            $rubric,
                            $chunk['text'],
                            $idx + 1,
                            $totalTextChunks,
                            $chunk['start_page'],
                            $chunk['end_page'],
                            $pageCount,
                        ),
                        vision: false,
                    );
                    $modelsUsed[] = $response['model'];
                    $chunksAnalyzed++;
                    if (count($excerptParts) < 2) {
                        $excerptParts[] = mb_substr($chunk['text'], 0, 1500);
                    }

                    $sectionResults[] = $this->extractSectionSummary(
                        sprintf('Text pages %d-%d', $chunk['start_page'], $chunk['end_page']),
                        $response['data'],
                    );
                    $candidateFindings = [
                        ...$candidateFindings,
                        ...$this->extractRawFindings($response['data'], $chunk['start_page']),
                    ];
                }

                $visionBatches = [];
                if ($hasDirectImages) {
                    $visionBatches[] = $extracted->directImages;
                } elseif ([] !== $selectedVisualPages && null !== $extracted->tempPdfPath) {
                    foreach (array_chunk($selectedVisualPages, self::VISION_BATCH_SIZE) as $batchPageNums) {
                        $rendered = $this->extractor->renderPdfPages($extracted->tempPdfPath, $batchPageNums);
                        if ([] !== $rendered) {
                            $visionBatches[] = $rendered;
                        }
                    }
                }

                $totalVisionBatches = count($visionBatches);
                foreach ($visionBatches as $idx => $batchImages) {
                    try {
                        $response = $this->kennyClient->chatJson(
                            $this->prompts->buildVisionBatchMessages(
                                $document,
                                $rubric,
                                $batchImages,
                                $idx + 1,
                                $totalVisionBatches,
                                $pageCount,
                            ),
                            vision: true,
                        );
                        $modelsUsed[] = $response['model'];
                        $chunksAnalyzed++;
                        $visualPagesSucceeded += count($batchImages);
                        $pagesAnalyzed += count($batchImages);

                        $visibleExcerpt = isset($response['data']['visible_excerpt'])
                            && is_string($response['data']['visible_excerpt'])
                            ? trim($response['data']['visible_excerpt'])
                            : '';
                        if ('' !== $visibleExcerpt && count($excerptParts) < 3) {
                            $excerptParts[] = $visibleExcerpt;
                        }

                        $batchPagesLabel = implode(
                            ', ',
                            array_map(static fn(array $img): int => $img['page'], $batchImages)
                        );
                        $sectionResults[] = $this->extractSectionSummary(
                            sprintf('Scanned/image pages %s', $batchPagesLabel),
                            $response['data'],
                        );
                        $candidateFindings = [
                            ...$candidateFindings,
                            ...$this->extractRawFindings($response['data'], $batchImages[0]['page']),
                        ];
                    } catch (KennyRequestException $e) {
                        if ($e->visionUnsupported) {
                            $visionUnsupportedEncountered = true;
                            $visionSkippedNote = 'Scanned/image pages could not be visually inspected because '
                                . 'the configured Kenny model does not support image inputs.';
                            break;
                        }
                        throw $e;
                    }
                }

                // Never mark an unreadable scanned PDF / image upload as clean!
                if ($visionUnsupportedEncountered && !$hasText) {
                    return $this->persistError(
                        $document,
                        $fileName,
                        $rubric->version,
                        'Vision analysis is required for this scanned PDF/image, but the configured Kenny '
                        . 'model does not accept image inputs. Configure a vision-capable AI_VISION_MODEL '
                        . 'or review the file manually.',
                        $pageCount,
                        DocumentAnalysis::EXTRACTION_VISION,
                    );
                }

                if ([] === $sectionResults) {
                    return $this->persistError(
                        $document,
                        $fileName,
                        $rubric->version,
                        'No readable text or renderable pages could be extracted from this file.',
                        $pageCount,
                        DocumentAnalysis::EXTRACTION_NONE,
                    );
                }

                // If only a single vision batch ran (e.g. a 1-4 page photo/scan), consolidate directly or via synthesis.
                if (1 === count($sectionResults) && !$hasText) {
                    $single = $sectionResults[0];
                    $finalPayload = [
                        'compliance_summary' => [] !== $candidateFindings
                            ? 'Mogelijke OER/auteursrecht-aandachtspunten gedetecteerd op gescande pagina(\'s).'
                            : 'Geen OER- of auteursrechtproblemen gedetecteerd op de geïnspecteerde pagina(\'s).',
                        'findings' => $candidateFindings,
                        'description' => $single['summary'],
                        'detected_type' => $single['detected_type_hint'],
                        'detected_language' => $single['detected_language'],
                        'topics' => $single['topics'],
                    ];
                } else {
                    $synthesis = $this->kennyClient->chatJson(
                        $this->prompts->buildSynthesisMessages(
                            $document,
                            $rubric,
                            $sectionResults,
                            $candidateFindings,
                            $pageCount,
                            $pagesAnalyzed,
                        ),
                        vision: false,
                    );
                    $modelsUsed[] = $synthesis['model'];
                    $finalPayload = $synthesis['data'];
                }

                if ($hasText && $visualPagesSucceeded > 0) {
                    $extractionMethod = DocumentAnalysis::EXTRACTION_MIXED;
                } elseif ($visualPagesSucceeded > 0) {
                    $extractionMethod = DocumentAnalysis::EXTRACTION_VISION;
                } else {
                    $extractionMethod = DocumentAnalysis::EXTRACTION_PDFTOTEXT;
                }
            }

            $validatedFindings = $this->validateFindings($finalPayload['findings'] ?? [], $rubric);
            $riskLevel = DocumentOerRiskLevel::NONE;
            foreach ($validatedFindings as $finding) {
                $riskLevel = DocumentOerRiskLevel::max(
                    $riskLevel,
                    DocumentOerRiskLevel::fromStringOrDefault($finding['severity'], DocumentOerRiskLevel::LOW),
                );
            }

            // Mixed PDF where text pages had no findings, yet a substantial share of pages were
            // unreadable scans due to a text-only model: mark error rather than falsely clean.
            $uninspectedVisualCount = count($extracted->visualPageNumbers) - ($pagesAnalyzed - count($extracted->textPages));
            $incompleteScanCoverage = null !== $visionSkippedNote
                && [] === $validatedFindings
                && ($uninspectedVisualCount / $pageCount) >= 0.3;

            $status = [] !== $validatedFindings
                ? DocumentOerStatus::FLAGGED
                : ($incompleteScanCoverage ? DocumentOerStatus::ERROR : DocumentOerStatus::CLEAN);

            $complianceSummary = $this->stringOrNull($finalPayload['compliance_summary'] ?? null, 1000);
            if (null !== $visionSkippedNote) {
                $complianceSummary = null !== $complianceSummary
                    ? $complianceSummary . ' ' . $visionSkippedNote
                    : $visionSkippedNote;
            }
            if (null === $complianceSummary) {
                $complianceSummary = DocumentOerStatus::FLAGGED === $status
                    ? 'Mogelijke OER- of auteursrechtinbreuk gedetecteerd; menselijke controle door Onderwijs vereist.'
                    : 'Geen duidelijke OER- of auteursrechtinbreuk gedetecteerd.';
            }

            $description = $this->stringOrNull($finalPayload['description'] ?? null, 2000);
            $detectedType = $this->normalizeDetectedType($finalPayload['detected_type'] ?? null);
            $detectedLanguage = $this->normalizeLanguage($finalPayload['detected_language'] ?? null);
            $topics = $this->normalizeTopics($finalPayload['topics'] ?? []);

            $analysis
                ->setStatus($status)
                ->setRiskLevel($riskLevel)
                ->setComplianceSummary($complianceSummary)
                ->setFindings($validatedFindings)
                ->setDescription($description)
                ->setDetectedType($detectedType)
                ->setDetectedLanguage($detectedLanguage)
                ->setTopics($topics)
                ->setModelUsed(implode(', ', array_values(array_unique($modelsUsed))))
                ->setExtractionMethod($extractionMethod)
                ->setPagesAnalyzed(min($pageCount, max(1, $pagesAnalyzed)))
                ->setChunksAnalyzed($chunksAnalyzed)
                ->setAnalyzedAt(new DateTimeImmutable('now'));

            if ($incompleteScanCoverage) {
                $analysis->setErrorMessage($visionSkippedNote);
            }

            $this->populateEmbedding(
                $analysis,
                $document,
                implode("\n\n", $excerptParts),
            );

            $this->saveAndSyncDocument($document, $analysis, $fileName);

            return $analysis;
        } catch (KennyRequestException $e) {
            $this->logger->warning(
                'Kenny request failed permanently for document {id}: {error}',
                [
                    'id' => $document->getId(),
                    'error' => $e->getMessage(),
                ]
            );

            return $this->persistError(
                $document,
                $fileName,
                $rubric->version,
                $e->getMessage(),
                $extracted->pageCount,
                DocumentAnalysis::EXTRACTION_NONE,
            );
        } finally {
            $extracted->cleanup();
        }
    }

    private function populateEmbedding(
        DocumentAnalysis $analysis,
        Document $document,
        string $representativeExcerpt,
    ): void {
        if (!$this->kennyClient->getConfig()->isEmbeddingConfigured()) {
            $analysis->setEmbeddingStatus(DocumentAnalysis::EMBEDDING_SKIPPED);

            return;
        }

        $input = $this->embeddingTextBuilder->build(
            $document,
            $analysis->getDescription(),
            $analysis->getDetectedType(),
            $analysis->getTopics(),
            $representativeExcerpt,
        );

        try {
            $result = $this->kennyClient->embed($input);
            $analysis
                ->setEmbedding($result['vector'])
                ->setEmbeddingModel($result['model'])
                ->setEmbeddingDimensions($result['dimensions'])
                ->setEmbeddingStatus(DocumentAnalysis::EMBEDDING_READY);
        } catch (\Throwable $e) {
            // Embeddings must never cause OER screening or description persistence to fail.
            $this->logger->warning(
                'Kenny embedding generation failed for document {id} (screening preserved): {error}',
                [
                    'id' => $document->getId(),
                    'error' => $e->getMessage(),
                ]
            );
            $analysis->setEmbeddingStatus(DocumentAnalysis::EMBEDDING_FAILED);
        }
    }

    /**
     * @param mixed $rawFindings
     *
     * @return list<array{
     *     rule_id: string,
     *     rule_title: string,
     *     source: string,
     *     source_url: ?string,
     *     severity: string,
     *     page: ?int,
     *     quote: string,
     *     rationale: string
     * }>
     */
    private function validateFindings(mixed $rawFindings, OerRubric $rubric): array
    {
        if (!is_array($rawFindings)) {
            return [];
        }

        $validated = [];
        $seen = [];

        foreach ($rawFindings as $item) {
            if (!is_array($item)) {
                continue;
            }
            $ruleId = trim((string) ($item['rule_id'] ?? ''));
            $rule = $rubric->getRule($ruleId);
            if (null === $rule) {
                continue;
            }

            $severity = DocumentOerRiskLevel::fromStringOrDefault(
                isset($item['severity']) ? (string) $item['severity'] : null,
                $rule->defaultSeverity,
            );
            if (DocumentOerRiskLevel::NONE === $severity) {
                $severity = $rule->defaultSeverity;
            }

            $page = null;
            if (isset($item['page']) && is_numeric($item['page'])) {
                $pageInt = (int) $item['page'];
                if ($pageInt > 0) {
                    $page = $pageInt;
                }
            }

            $quote = mb_substr(trim((string) ($item['quote'] ?? '')), 0, 400);
            $rationale = mb_substr(trim((string) ($item['rationale'] ?? '')), 0, 600);
            if ('' === $rationale) {
                $rationale = $rule->whatIsForbidden;
            }

            $dedupeKey = sprintf(
                '%s|%s|%s',
                $rule->id,
                (string) ($page ?? 0),
                mb_strtolower(mb_substr(preg_replace('/\s+/u', ' ', $quote) ?? '', 0, 80)),
            );
            if (isset($seen[$dedupeKey])) {
                continue;
            }
            $seen[$dedupeKey] = true;

            $validated[] = [
                'rule_id' => $rule->id,
                'rule_title' => $rule->title,
                'source' => $rule->source,
                'source_url' => $rule->sourceUrl,
                'severity' => $severity->value,
                'page' => $page,
                'quote' => $quote,
                'rationale' => $rationale,
            ];

            if (count($validated) >= self::MAX_FINDINGS) {
                break;
            }
        }

        usort(
            $validated,
            static fn(array $a, array $b): int => DocumentOerRiskLevel::fromStringOrDefault($b['severity'])->rank()
                <=> DocumentOerRiskLevel::fromStringOrDefault($a['severity'])->rank()
        );

        return $validated;
    }

    /**
     * @param array<string, mixed> $data
     *
     * @return array{
     *     label: string,
     *     summary: string,
     *     detected_type_hint: ?string,
     *     detected_language: ?string,
     *     topics: list<string>
     * }
     */
    private function extractSectionSummary(string $label, array $data): array
    {
        return [
            'label' => $label,
            'summary' => $this->stringOrNull($data['section_summary'] ?? null, 600) ?? '',
            'detected_type_hint' => $this->normalizeDetectedType($data['detected_type_hint'] ?? null),
            'detected_language' => $this->normalizeLanguage($data['detected_language'] ?? null),
            'topics' => $this->normalizeTopics($data['topics'] ?? []),
        ];
    }

    /**
     * @param array<string, mixed> $data
     *
     * @return list<array{
     *     rule_id: string,
     *     severity: string,
     *     page: ?int,
     *     quote: string,
     *     rationale: string
     * }>
     */
    private function extractRawFindings(array $data, int $fallbackPage): array
    {
        $raw = $data['findings'] ?? [];
        if (!is_array($raw)) {
            return [];
        }

        $out = [];
        foreach ($raw as $item) {
            if (!is_array($item)) {
                continue;
            }
            $ruleId = trim((string) ($item['rule_id'] ?? ''));
            if ('' === $ruleId) {
                continue;
            }
            $page = isset($item['page']) && is_numeric($item['page']) && (int) $item['page'] > 0
                ? (int) $item['page']
                : $fallbackPage;

            $out[] = [
                'rule_id' => $ruleId,
                'severity' => strtolower(trim((string) ($item['severity'] ?? 'medium'))),
                'page' => $page,
                'quote' => mb_substr(trim((string) ($item['quote'] ?? '')), 0, 400),
                'rationale' => mb_substr(trim((string) ($item['rationale'] ?? '')), 0, 600),
            ];
        }

        return $out;
    }

    private function persistSkipped(
        Document $document,
        string $fileName,
        string $rubricVersion,
        string $reason,
    ): DocumentAnalysis {
        $analysis = (new DocumentAnalysis($document, $fileName, $rubricVersion))
            ->setStatus(DocumentOerStatus::SKIPPED)
            ->setRiskLevel(DocumentOerRiskLevel::NONE)
            ->setSkipReason($reason)
            ->setExtractionMethod(DocumentAnalysis::EXTRACTION_NONE)
            ->setEmbeddingStatus(DocumentAnalysis::EMBEDDING_SKIPPED)
            ->setAnalyzedAt(new DateTimeImmutable('now'));

        $this->saveAndSyncDocument($document, $analysis, $fileName);

        return $analysis;
    }

    private function persistError(
        Document $document,
        string $fileName,
        string $rubricVersion,
        string $errorMessage,
        ?int $pageCount,
        string $extractionMethod,
    ): DocumentAnalysis {
        $analysis = (new DocumentAnalysis($document, $fileName, $rubricVersion))
            ->setStatus(DocumentOerStatus::ERROR)
            ->setRiskLevel(DocumentOerRiskLevel::NONE)
            ->setErrorMessage(mb_substr($errorMessage, 0, 2000))
            ->setPageCount($pageCount)
            ->setExtractionMethod($extractionMethod)
            ->setEmbeddingStatus(DocumentAnalysis::EMBEDDING_SKIPPED)
            ->setAnalyzedAt(new DateTimeImmutable('now'));

        $this->saveAndSyncDocument($document, $analysis, $fileName);

        return $analysis;
    }

    private function saveAndSyncDocument(Document $document, DocumentAnalysis $analysis, string $expectedFileName): void
    {
        // Guard against the file being replaced while Kenny was running.
        if (null !== $document->getId()) {
            $this->entityManager->refresh($document);
            if (($document->getFileName() ?? '') !== $expectedFileName) {
                return;
            }
        }

        $this->entityManager->persist($analysis);
        $document->setOerStatus($analysis->getStatus()->value);
        $document->setOerRiskLevel($analysis->getRiskLevel()->value);
        $this->entityManager->flush();
    }

    private function stringOrNull(mixed $value, int $maxLength): ?string
    {
        if (!is_string($value)) {
            return null;
        }
        $clean = trim($value);

        return '' !== $clean ? mb_substr($clean, 0, $maxLength) : null;
    }

    private function normalizeDetectedType(mixed $value): ?string
    {
        if (!is_string($value)) {
            return null;
        }
        $clean = strtolower(trim($value));

        return in_array($clean, DocumentAnalysisPrompts::ALLOWED_DETECTED_TYPES, true) ? $clean : 'other';
    }

    private function normalizeLanguage(mixed $value): ?string
    {
        if (!is_string($value)) {
            return null;
        }
        $clean = strtolower(trim($value));
        if ('' === $clean) {
            return null;
        }

        return mb_substr($clean, 0, 16);
    }

    /**
     * @return list<string>
     */
    private function normalizeTopics(mixed $value): array
    {
        if (!is_array($value)) {
            return [];
        }

        $topics = [];
        foreach ($value as $item) {
            if (!is_string($item)) {
                continue;
            }
            $clean = mb_substr(trim($item), 0, 60);
            if ('' !== $clean) {
                $topics[] = $clean;
            }
            if (count($topics) >= 8) {
                break;
            }
        }

        return array_values(array_unique($topics));
    }
}
