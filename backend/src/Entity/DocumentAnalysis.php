<?php

namespace App\Entity;

use App\Constants\DocumentAnalysisDisposition;
use App\Constants\DocumentOerRiskLevel;
use App\Constants\DocumentOerStatus;
use App\Repository\DocumentAnalysisRepository;
use DateTimeImmutable;
use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;

/**
 * Result of a Kenny document analysis run for one uploaded file on a Document:
 *  1. OER / copyright / GDPR / Onderwijs policy compliance screening (findings with rule citations & quotes)
 *  2. Structured AI description, detected document type, language, and topics
 *  3. Optional semantic embedding vector (JSONB float list) for search / similarity
 *
 * Kept as a separate history table (linked ManyToOne -> Document with ON DELETE CASCADE) so
 * re-screens, file replacements, and yearly rubric upgrades preserve provenance without cluttering
 * `document` or introducing circular foreign keys.
 *
 * Strictly advisory and moderator-only: never exposed to students through DocumentApi and never
 * deletes documents or blocks manual approval.
 */
#[ORM\Entity(repositoryClass: DocumentAnalysisRepository::class)]
#[ORM\Index(name: 'idx_document_analysis_doc_id', columns: ['document_id', 'id'])]
#[ORM\Index(name: 'idx_document_analysis_file_rubric', columns: ['file_name', 'rubric_version'])]
class DocumentAnalysis extends BaseEntity
{
    public const EMBEDDING_NONE = 'none';
    public const EMBEDDING_READY = 'ready';
    public const EMBEDDING_SKIPPED = 'skipped';
    public const EMBEDDING_FAILED = 'failed';

    public const EXTRACTION_NONE = 'none';
    public const EXTRACTION_TEXT = 'text';
    public const EXTRACTION_PDFTOTEXT = 'pdftotext';
    public const EXTRACTION_VISION = 'vision';
    public const EXTRACTION_MIXED = 'mixed';

    #[ORM\ManyToOne(targetEntity: Document::class)]
    #[ORM\JoinColumn(nullable: false, onDelete: 'CASCADE')]
    private Document $document;

    /** Stored file_name snapshot analyzed by this run (invalidated automatically when replaced). */
    #[ORM\Column(length: 255)]
    private string $file_name;

    /** Version string from `backend/resources/oer/rubric.json`. */
    #[ORM\Column(length: 32)]
    private string $rubric_version;

    #[ORM\Column(length: 16, enumType: DocumentOerStatus::class)]
    private DocumentOerStatus $status = DocumentOerStatus::PENDING;

    #[ORM\Column(length: 16, enumType: DocumentOerRiskLevel::class)]
    private DocumentOerRiskLevel $risk_level = DocumentOerRiskLevel::NONE;

    #[ORM\Column(type: Types::TEXT, nullable: true)]
    private ?string $compliance_summary = null;

    /**
     * Validated rule findings citing exact rubric IDs, pages, and verbatim quotes.
     *
     * @var list<array{
     *     rule_id: string,
     *     rule_title: string,
     *     source: string,
     *     source_url: ?string,
     *     severity: string,
     *     page: ?int,
     *     quote: string,
     *     quote_verified?: ?bool,
     *     rationale: string
     * }>
     */
    #[ORM\Column(type: Types::JSONB, options: ['default' => '[]'])]
    private array $findings = [];

    /** Concise AI-generated content description of the document (topics, scope, structure). */
    #[ORM\Column(type: Types::TEXT, nullable: true)]
    private ?string $description = null;

    /** Detected category/form: summary, notes, exercises, solutions, exam_reconstruction, official_exam, slides, ... */
    #[ORM\Column(length: 32, nullable: true)]
    private ?string $detected_type = null;

    #[ORM\Column(length: 16, nullable: true)]
    private ?string $detected_language = null;

    /** @var list<string> */
    #[ORM\Column(type: Types::JSONB, options: ['default' => '[]'])]
    private array $topics = [];

    /**
     * Optional semantic embedding vector from Kenny's `/embeddings` endpoint.
     * Stored as JSONB float[] so standard PostgreSQL 18 works without requiring pgvector.
     *
     * @var list<float>|null
     */
    #[ORM\Column(type: Types::JSONB, nullable: true)]
    private ?array $embedding = null;

    #[ORM\Column(length: 16, options: ['default' => self::EMBEDDING_NONE])]
    private string $embedding_status = self::EMBEDDING_NONE;

    #[ORM\Column(length: 128, nullable: true)]
    private ?string $embedding_model = null;

    #[ORM\Column(nullable: true)]
    private ?int $embedding_dimensions = null;

    #[ORM\Column(length: 128, nullable: true)]
    private ?string $model_used = null;

    #[ORM\Column(length: 32, nullable: true)]
    private ?string $extraction_method = null;

    #[ORM\Column(nullable: true)]
    private ?int $page_count = null;

    #[ORM\Column(nullable: true)]
    private ?int $pages_analyzed = null;

    #[ORM\Column(nullable: true)]
    private ?int $chunks_analyzed = null;

    #[ORM\Column(length: 64, nullable: true)]
    private ?string $skip_reason = null;

    #[ORM\Column(type: Types::TEXT, nullable: true)]
    private ?string $error_message = null;

    #[ORM\Column(type: Types::DATETIME_IMMUTABLE, nullable: true)]
    private ?DateTimeImmutable $analyzed_at = null;

    #[ORM\Column(length: 16, nullable: true, enumType: DocumentAnalysisDisposition::class)]
    private ?DocumentAnalysisDisposition $moderator_disposition = null;

    #[ORM\ManyToOne(targetEntity: User::class)]
    #[ORM\JoinColumn(nullable: true, onDelete: 'SET NULL')]
    private ?User $reviewed_by = null;

    #[ORM\Column(type: Types::DATETIME_IMMUTABLE, nullable: true)]
    private ?DateTimeImmutable $reviewed_at = null;

    #[ORM\Column(length: 500, nullable: true)]
    private ?string $moderator_note = null;

    public function __construct(Document $document, string $fileName, string $rubricVersion)
    {
        $this->document = $document;
        $this->file_name = $fileName;
        $this->rubric_version = $rubricVersion;
    }

    public function getDocument(): Document
    {
        return $this->document;
    }

    public function getFileName(): string
    {
        return $this->file_name;
    }

    public function getRubricVersion(): string
    {
        return $this->rubric_version;
    }

    public function getStatus(): DocumentOerStatus
    {
        return $this->status;
    }

    public function setStatus(DocumentOerStatus $status): static
    {
        $this->status = $status;

        return $this;
    }

    public function getRiskLevel(): DocumentOerRiskLevel
    {
        return $this->risk_level;
    }

    public function setRiskLevel(DocumentOerRiskLevel $riskLevel): static
    {
        $this->risk_level = $riskLevel;

        return $this;
    }

    public function getComplianceSummary(): ?string
    {
        return $this->compliance_summary;
    }

    public function setComplianceSummary(?string $complianceSummary): static
    {
        $this->compliance_summary = $complianceSummary;

        return $this;
    }

    /**
     * @return list<array{
     *     rule_id: string,
     *     rule_title: string,
     *     source: string,
     *     source_url: ?string,
     *     severity: string,
     *     page: ?int,
     *     quote: string,
     *     quote_verified?: ?bool,
     *     rationale: string
     * }>
     */
    public function getFindings(): array
    {
        return $this->findings;
    }

    /**
     * @param list<array{
     *     rule_id: string,
     *     rule_title: string,
     *     source: string,
     *     source_url: ?string,
     *     severity: string,
     *     page: ?int,
     *     quote: string,
     *     quote_verified?: ?bool,
     *     rationale: string
     * }> $findings
     */
    public function setFindings(array $findings): static
    {
        $this->findings = $findings;

        return $this;
    }

    public function getDescription(): ?string
    {
        return $this->description;
    }

    public function setDescription(?string $description): static
    {
        $this->description = $description;

        return $this;
    }

    public function getDetectedType(): ?string
    {
        return $this->detected_type;
    }

    public function setDetectedType(?string $detectedType): static
    {
        $this->detected_type = $detectedType;

        return $this;
    }

    public function getDetectedLanguage(): ?string
    {
        return $this->detected_language;
    }

    public function setDetectedLanguage(?string $detectedLanguage): static
    {
        $this->detected_language = $detectedLanguage;

        return $this;
    }

    /**
     * @return list<string>
     */
    public function getTopics(): array
    {
        return $this->topics;
    }

    /**
     * @param list<string> $topics
     */
    public function setTopics(array $topics): static
    {
        $this->topics = array_values(
            array_unique(
                array_filter(
                    array_map(static fn(string $t): string => trim($t), $topics),
                    static fn(string $t): bool => '' !== $t
                )
            )
        );

        return $this;
    }

    /**
     * @return list<float>|null
     */
    public function getEmbedding(): ?array
    {
        return $this->embedding;
    }

    /**
     * @param list<float>|null $embedding
     */
    public function setEmbedding(?array $embedding): static
    {
        $this->embedding = $embedding;

        return $this;
    }

    public function getEmbeddingStatus(): string
    {
        return $this->embedding_status;
    }

    public function setEmbeddingStatus(string $embeddingStatus): static
    {
        $this->embedding_status = $embeddingStatus;

        return $this;
    }

    public function getEmbeddingModel(): ?string
    {
        return $this->embedding_model;
    }

    public function setEmbeddingModel(?string $embeddingModel): static
    {
        $this->embedding_model = $embeddingModel;

        return $this;
    }

    public function getEmbeddingDimensions(): ?int
    {
        return $this->embedding_dimensions;
    }

    public function setEmbeddingDimensions(?int $embeddingDimensions): static
    {
        $this->embedding_dimensions = $embeddingDimensions;

        return $this;
    }

    public function getModelUsed(): ?string
    {
        return $this->model_used;
    }

    public function setModelUsed(?string $modelUsed): static
    {
        $this->model_used = $modelUsed;

        return $this;
    }

    public function getExtractionMethod(): ?string
    {
        return $this->extraction_method;
    }

    public function setExtractionMethod(?string $extractionMethod): static
    {
        $this->extraction_method = $extractionMethod;

        return $this;
    }

    public function getPageCount(): ?int
    {
        return $this->page_count;
    }

    public function setPageCount(?int $pageCount): static
    {
        $this->page_count = $pageCount;

        return $this;
    }

    public function getPagesAnalyzed(): ?int
    {
        return $this->pages_analyzed;
    }

    public function setPagesAnalyzed(?int $pagesAnalyzed): static
    {
        $this->pages_analyzed = $pagesAnalyzed;

        return $this;
    }

    public function getChunksAnalyzed(): ?int
    {
        return $this->chunks_analyzed;
    }

    public function setChunksAnalyzed(?int $chunksAnalyzed): static
    {
        $this->chunks_analyzed = $chunksAnalyzed;

        return $this;
    }

    public function getSkipReason(): ?string
    {
        return $this->skip_reason;
    }

    public function setSkipReason(?string $skipReason): static
    {
        $this->skip_reason = $skipReason;

        return $this;
    }

    public function getErrorMessage(): ?string
    {
        return $this->error_message;
    }

    public function setErrorMessage(?string $errorMessage): static
    {
        $this->error_message = $errorMessage;

        return $this;
    }

    public function getAnalyzedAt(): ?DateTimeImmutable
    {
        return $this->analyzed_at;
    }

    public function setAnalyzedAt(?DateTimeImmutable $analyzedAt): static
    {
        $this->analyzed_at = $analyzedAt;

        return $this;
    }

    public function getModeratorDisposition(): ?DocumentAnalysisDisposition
    {
        return $this->moderator_disposition;
    }

    public function setModeratorDisposition(?DocumentAnalysisDisposition $disposition): static
    {
        $this->moderator_disposition = $disposition;

        return $this;
    }

    public function getReviewedBy(): ?User
    {
        return $this->reviewed_by;
    }

    public function setReviewedBy(?User $reviewedBy): static
    {
        $this->reviewed_by = $reviewedBy;

        return $this;
    }

    public function getReviewedAt(): ?DateTimeImmutable
    {
        return $this->reviewed_at;
    }

    public function setReviewedAt(?DateTimeImmutable $reviewedAt): static
    {
        $this->reviewed_at = $reviewedAt;

        return $this;
    }

    public function getModeratorNote(): ?string
    {
        return $this->moderator_note;
    }

    public function setModeratorNote(?string $moderatorNote): static
    {
        $clean = null !== $moderatorNote ? trim($moderatorNote) : null;
        $this->moderator_note = (null !== $clean && '' !== $clean) ? mb_substr($clean, 0, 500) : null;

        return $this;
    }

    /**
     * Copies completed screening, description, and embedding fields from a twin analysis of the
     * exact same stored file (migrated Seafile documents shared across identical courses).
     */
    public function copyResultsFrom(self $source): static
    {
        $this->status = $source->status;
        $this->risk_level = $source->risk_level;
        $this->compliance_summary = $source->compliance_summary;
        $this->findings = $source->findings;
        $this->description = $source->description;
        $this->detected_type = $source->detected_type;
        $this->detected_language = $source->detected_language;
        $this->topics = $source->topics;
        $this->embedding = $source->embedding;
        $this->embedding_status = $source->embedding_status;
        $this->embedding_model = $source->embedding_model;
        $this->embedding_dimensions = $source->embedding_dimensions;
        $this->model_used = $source->model_used;
        $this->extraction_method = $source->extraction_method;
        $this->page_count = $source->page_count;
        $this->pages_analyzed = $source->pages_analyzed;
        $this->chunks_analyzed = $source->chunks_analyzed;
        $this->skip_reason = $source->skip_reason;
        $this->error_message = $source->error_message;
        $this->analyzed_at = $source->analyzed_at ?? new DateTimeImmutable('now');

        return $this;
    }

    public function __toString(): string
    {
        return sprintf(
            '%s (%s / %s)',
            $this->document->getName(),
            $this->status->value,
            $this->risk_level->value,
        );
    }
}
