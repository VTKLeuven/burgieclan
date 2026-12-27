<?php

namespace App\Service\DocumentAnalysis;

use App\Constants\DocumentOerRiskLevel;
use App\Constants\DocumentOerStatus;
use App\Entity\Document;
use App\Entity\DocumentAnalysis;
use App\Repository\DocumentAnalysisRepository;
use App\Repository\DocumentRepository;
use DateTimeImmutable;
use Doctrine\ORM\EntityManagerInterface;
use Psr\Log\LoggerInterface;

/**
 * Orchestrates full-document analysis on Kenny:
 *  1. Extracts text per page (text files or PDFs via pdftotext) and identifies scanned/image pages.
 *  2. Runs single-pass screening for compact text docs, or multi-page chunked map-reduce + batched
 *     vision analysis for long PDFs, scanned exams, and uploaded photos.
 *  3. Validates every finding against the loaded OER rubric (attaching authoritative rule titles &
 *     OER sources). "Clean" means Kenny gave a usable answer about every page: pages it did not
 *     inspect make the result partial, and a finding under a rule that does not exist an error.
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
        private readonly DocumentRepository $documentRepository,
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

        try {
            $extracted = $this->extractor->extract($document);
        } catch (KennyRequestException $e) {
            // A damaged or password-protected PDF stays that way, so no retries.
            return $this->persistError(
                $document,
                $fileName,
                $rubric->version,
                $e->getMessage(),
                null,
                DocumentAnalysis::EXTRACTION_NONE,
            );
        }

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
            // page => true; a page whose image matters as well only counts once that was looked at.
            $inspectedPages = [];
            $failedPages = [];
            $excerptParts = [];
            $visionSkippedNote = null;

            // Fast path: compact text-only document fits inside one single Kenny call.
            if ($hasText && !$hasVisual && 1 === count($textChunks)) {
                $chunk = $textChunks[0];
                $response = $this->ask(
                    $this->prompts->buildSinglePassMessages($document, $rubric, $chunk['text'], $pageCount),
                    vision: false,
                );
                $modelsUsed[] = $response['model'];
                $chunksAnalyzed = 1;
                $excerptParts[] = $chunk['text'];

                $finalPayload = $response['data'];
                if (!self::hasUsableFindings($finalPayload)) {
                    throw new KennyRequestException('Kenny did not give a usable answer, also not when asked a second time.');
                }
                $inspectedPages = array_fill_keys($chunk['pages'], true);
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
                    $response = $this->ask(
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

                    $textOnlyPages = array_diff($chunk['pages'], $extracted->visualPageNumbers);
                    if (self::hasUsableFindings($response['data'])) {
                        $inspectedPages += array_fill_keys($textOnlyPages, true);
                    } else {
                        $failedPages += array_fill_keys($chunk['pages'], true);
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
                        $response = $this->ask(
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
                        $batchPages = array_column($batchImages, 'page');
                        if (self::hasUsableFindings($response['data'])) {
                            $inspectedPages += array_fill_keys($batchPages, true);
                        } else {
                            $failedPages += array_fill_keys($batchPages, true);
                        }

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

                $inspectedPages = array_diff_key($inspectedPages, $failedPages);
                if ([] === $inspectedPages && [] === $candidateFindings) {
                    return $this->persistError(
                        $document,
                        $fileName,
                        $rubric->version,
                        $visionSkippedNote ?? 'Kenny did not give a usable answer about any page of this file.',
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
                    $synthesis = $this->ask(
                        $this->prompts->buildSynthesisMessages(
                            $document,
                            $rubric,
                            $sectionResults,
                            $candidateFindings,
                            $pageCount,
                            count($inspectedPages),
                        ),
                        vision: false,
                    );
                    $modelsUsed[] = $synthesis['model'];
                    $finalPayload = $synthesis['data'];
                    if (!self::hasUsableFindings($finalPayload)) {
                        $finalPayload['findings'] = $candidateFindings;
                    }
                }

                if ($hasText && $visualPagesSucceeded > 0) {
                    $extractionMethod = DocumentAnalysis::EXTRACTION_MIXED;
                } elseif ($visualPagesSucceeded > 0) {
                    $extractionMethod = DocumentAnalysis::EXTRACTION_VISION;
                } else {
                    $extractionMethod = DocumentAnalysis::EXTRACTION_PDFTOTEXT;
                }
            }

            ['findings' => $validatedFindings, 'unresolved' => $unresolvedFindings] = $this->validateFindings(
                $finalPayload['findings'],
                $rubric,
                $extracted,
            );
            $riskLevel = DocumentOerRiskLevel::NONE;
            foreach ($validatedFindings as $finding) {
                $riskLevel = DocumentOerRiskLevel::max(
                    $riskLevel,
                    DocumentOerRiskLevel::fromStringOrDefault($finding['severity'], DocumentOerRiskLevel::LOW),
                );
            }

            // Without findings, "clean" needs an answer about every page. A text-only model on a file
            // that is largely scans is a setup problem rather than a partial result.
            $uninspectedCount = $pageCount - count($inspectedPages);
            $errorMessage = null;
            if ([] !== $validatedFindings) {
                $status = DocumentOerStatus::FLAGGED;
            } elseif ([] !== $unresolvedFindings) {
                $status = DocumentOerStatus::ERROR;
                $errorMessage = 'Kenny reported a concern, but not under a rule of the rubric: '
                    . implode('; ', array_slice($unresolvedFindings, 0, 3));
            } elseif (null !== $visionSkippedNote && ($uninspectedCount / $pageCount) >= 0.3) {
                $status = DocumentOerStatus::ERROR;
                $errorMessage = $visionSkippedNote;
            } elseif ($uninspectedCount > 0) {
                $status = DocumentOerStatus::PARTIAL;
            } else {
                $status = DocumentOerStatus::CLEAN;
            }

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
                ->setModelUsed(implode(', ', array_values(array_unique(array_filter($modelsUsed)))))
                ->setExtractionMethod($extractionMethod)
                ->setPagesAnalyzed(count($inspectedPages))
                ->setChunksAnalyzed($chunksAnalyzed)
                ->setErrorMessage($errorMessage)
                ->setAnalyzedAt(new DateTimeImmutable('now'));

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

    /**
     * Asks Kenny, and once more when its answer is not usable: a model that writes broken JSON or
     * leaves out the findings usually gets it right the second time, a little less deterministic.
     * After that the data comes back without findings, and the caller decides what it is worth.
     *
     * @param list<array<string, mixed>> $messages
     *
     * @return array{data: array<string, mixed>, model: ?string}
     */
    private function ask(array $messages, bool $vision): array
    {
        $last = ['data' => [], 'model' => null];
        foreach ([0.1, 0.4] as $temperature) {
            try {
                $last = $this->kennyClient->chatJson($messages, $vision, $temperature);
            } catch (KennyRequestException $e) {
                if (!$e->malformedAnswer) {
                    throw $e;
                }
                continue;
            }
            if (self::hasUsableFindings($last['data'])) {
                break;
            }
        }

        return $last;
    }

    /**
     * Only the embedding of a document that was screened before, without screening it again: the
     * verdict and what a moderator decided about it stay as they are.
     *
     * @return DocumentAnalysis|null null when there is no finished screening of the current file
     *
     * @throws KennyUnavailableException when Kenny is offline/busy/rate-limited (for Messenger retry)
     */
    public function embed(Document $document): ?DocumentAnalysis
    {
        $analysis = $this->analysisRepository->findLatestForDocument($document);
        $finished = [DocumentOerStatus::CLEAN, DocumentOerStatus::PARTIAL, DocumentOerStatus::FLAGGED];
        if (null === $analysis || !in_array($analysis->getStatus(), $finished, true)) {
            return null;
        }

        $excerpt = '';
        try {
            $extracted = $this->extractor->extract($document);
            $excerpt = mb_substr(implode("\n\n", $extracted->textPages), 0, 3000);
            $extracted->cleanup();
        } catch (KennyRequestException) {
            // The description and topics are enough to go on.
        }

        try {
            $this->storeEmbedding($analysis, $document, $excerpt);
        } catch (KennyRequestException $e) {
            $this->logger->warning(
                'Kenny refused to embed document {id}: {error}',
                ['id' => $document->getId(), 'error' => $e->getMessage()],
            );
            $analysis->setEmbeddingStatus(DocumentAnalysis::EMBEDDING_FAILED);
        }
        $this->entityManager->flush();

        return $analysis;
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

        try {
            $this->storeEmbedding($analysis, $document, $representativeExcerpt);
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

    private function storeEmbedding(DocumentAnalysis $analysis, Document $document, string $excerpt): void
    {
        $result = $this->kennyClient->embed(
            $this->embeddingTextBuilder->build(
                $document,
                $analysis->getDescription(),
                $analysis->getDetectedType(),
                $analysis->getTopics(),
                $excerpt,
            )
        );
        $analysis
            ->setEmbedding($result['vector'])
            ->setEmbeddingModel($result['model'])
            ->setEmbeddingDimensions($result['dimensions'])
            ->setEmbeddingStatus(DocumentAnalysis::EMBEDDING_READY);
    }

    /**
     * Looks a quote up in the text of the document, on the page Kenny named first.
     *
     * @return array{page: ?int, verified: ?bool} the page it is really on; verified is null when it
     *                                            may be on a page that is an image
     */
    private static function locateQuote(string $quote, ?int $page, ExtractedDocument $extracted): array
    {
        $pageCount = max(1, $extracted->pageCount ?? 1);
        if (null !== $page && $page > $pageCount) {
            $page = null;
        }

        // Letters and digits only: line breaks, hyphens and quotation marks never match exactly.
        // A quote may skip a part ("..."); then every piece has to be there.
        $reduce = static fn(string $text): string => preg_replace('/[^\p{L}\p{N}]+/u', '', mb_strtolower($text)) ?? '';
        $pieces = array_filter(array_map($reduce, preg_split('/\.{3,}|…/u', $quote) ?: []), static fn(string $piece): bool => '' !== $piece);

        if ([] !== $pieces) {
            $pages = $extracted->textPages;
            if (null !== $page && isset($pages[$page])) {
                $pages = [$page => $pages[$page]] + $pages;
            }
            foreach ($pages as $number => $text) {
                $reduced = $reduce($text);
                foreach ($pieces as $piece) {
                    if (!str_contains($reduced, $piece)) {
                        continue 2;
                    }
                }

                return ['page' => $number, 'verified' => true];
            }
        }

        $maybeOnImage = [] !== $extracted->directImages
            || (null === $page ? [] !== $extracted->visualPageNumbers : in_array($page, $extracted->visualPageNumbers, true));

        return ['page' => $page, 'verified' => $maybeOnImage && [] !== $pieces ? null : false];
    }

    /**
     * An answer without a list of findings says nothing about the pages, so it is not "no findings".
     *
     * @param array<string, mixed> $data
     */
    private static function hasUsableFindings(array $data): bool
    {
        return is_array($data['findings'] ?? null) && array_is_list($data['findings']);
    }

    /**
     * Splits findings into those under a rule of the rubric and a description of each of the others.
     *
     * @param list<mixed> $rawFindings
     *
     * @return array{findings: list<array{
     *     rule_id: string,
     *     rule_title: string,
     *     source: string,
     *     source_url: ?string,
     *     severity: string,
     *     page: ?int,
     *     quote: string,
     *     quote_verified: ?bool,
     *     rationale: string
     * }>, unresolved: list<string>}
     */
    private function validateFindings(array $rawFindings, OerRubric $rubric, ExtractedDocument $extracted): array
    {
        $validated = [];
        $unresolved = [];
        $seen = [];

        foreach ($rawFindings as $item) {
            if (!is_array($item)) {
                $unresolved[] = mb_substr(is_string($item) ? trim($item) : 'unreadable finding', 0, 300);
                continue;
            }
            $ruleId = trim((string) ($item['rule_id'] ?? ''));
            $rule = $rubric->resolveRule($ruleId);
            if (null === $rule) {
                $unresolved[] = mb_substr(
                    sprintf('%s (%s)', trim((string) ($item['rationale'] ?? '')), '' !== $ruleId ? $ruleId : 'no rule'),
                    0,
                    300,
                );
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
            ['page' => $page, 'verified' => $quoteVerified] = self::locateQuote($quote, $page, $extracted);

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
                'quote_verified' => $quoteVerified,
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

        return ['findings' => $validated, 'unresolved' => $unresolved];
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
        if (!self::hasUsableFindings($data)) {
            return [];
        }

        $out = [];
        foreach ($data['findings'] as $item) {
            // Kept even without a rule: validateFindings() decides, and must not lose a concern.
            if (!is_array($item)) {
                $item = ['rationale' => is_string($item) ? $item : 'unreadable finding'];
            }
            $ruleId = trim((string) ($item['rule_id'] ?? ''));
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
        $this->entityManager->wrapInTransaction(
            function () use ($document, $analysis, $expectedFileName): void {
                // Matches nothing when the file was replaced while Kenny was running.
                $isCurrent = $this->documentRepository->updateOerState(
                    (int) $document->getId(),
                    $expectedFileName,
                    $analysis->getStatus(),
                    $analysis->getRiskLevel(),
                );
                if ($isCurrent) {
                    $this->entityManager->persist($analysis);
                }
            }
        );
        $this->entityManager->refresh($document);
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
