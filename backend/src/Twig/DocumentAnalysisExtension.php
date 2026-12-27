<?php

namespace App\Twig;

use App\Entity\Document;
use App\Entity\DocumentAnalysis;
use App\Repository\DocumentAnalysisRepository;
use App\Service\DocumentAnalysis\KennyConfig;
use App\Service\DocumentAnalysis\OerRubricLoader;
use Twig\Extension\AbstractExtension;
use Twig\TwigFunction;

/**
 * Exposes Kenny OER analysis data to the EasyAdmin document templates.
 */
class DocumentAnalysisExtension extends AbstractExtension
{
    private const DETECTED_TYPE_LABELS = [
        'summary' => 'Summary',
        'notes' => 'Lecture notes',
        'exercises' => 'Exercises',
        'solutions' => 'Solutions',
        'exam_reconstruction' => 'Exam reconstruction',
        'official_exam' => 'Official exam',
        'slides' => 'Slides',
        'textbook' => 'Textbook',
        'formula_sheet' => 'Formula sheet',
        'lab_report' => 'Lab report',
        'code' => 'Code / Script',
        'other' => 'Other',
    ];

    private const SKIP_REASON_LABELS = [
        'no_file' => 'Document has no uploaded file.',
        'unsupported_type' => 'File format is not supported for automated text/vision screening (e.g. archive, spreadsheet, CAD, or binary).',
        'too_large' => 'File exceeds the automated screening size limit.',
        'preview_failed' => 'Office-to-PDF conversion failed, so no PDF copy was available to screen.',
        'preview_missing' => 'Generated PDF preview could not be opened from storage.',
        'file_unreadable' => 'Stored file could not be read from storage.',
        'image_unreadable' => 'Image file could not be decoded for vision screening.',
        'image_too_large' => 'Image has too many pixels to screen. Review it manually.',
        'empty_file' => 'File contains no readable text.',
        'kenny_not_configured' => 'Kenny (AI_API_URL) is not configured.',
    ];

    public function __construct(
        private readonly DocumentAnalysisRepository $analysisRepository,
        private readonly KennyConfig $kennyConfig,
        private readonly OerRubricLoader $rubricLoader,
    ) {
    }

    /**
     * @return TwigFunction[]
     */
    public function getFunctions(): array
    {
        return [
            new TwigFunction('latest_document_analysis', [$this, 'latestAnalysis']),
            new TwigFunction('kenny_configured', [$this, 'isKennyConfigured']),
            new TwigFunction('oer_current_rubric_version', [$this, 'currentRubricVersion']),
            new TwigFunction('oer_detected_type_label', [$this, 'detectedTypeLabel']),
            new TwigFunction('oer_skip_reason_label', [$this, 'skipReasonLabel']),
        ];
    }

    public function latestAnalysis(Document $document): ?DocumentAnalysis
    {
        return $this->analysisRepository->findLatestForDocument($document);
    }

    public function isKennyConfigured(): bool
    {
        return $this->kennyConfig->isConfigured();
    }

    public function currentRubricVersion(): string
    {
        try {
            return $this->rubricLoader->load()->version;
        } catch (\Throwable) {
            return '';
        }
    }

    public function detectedTypeLabel(?string $type): ?string
    {
        if (null === $type || '' === trim($type)) {
            return null;
        }

        return self::DETECTED_TYPE_LABELS[$type] ?? ucfirst(str_replace('_', ' ', $type));
    }

    public function skipReasonLabel(?string $reason): string
    {
        if (null === $reason || '' === trim($reason)) {
            return 'Skipped by automated screening.';
        }

        return self::SKIP_REASON_LABELS[$reason] ?? sprintf('Skipped (%s).', $reason);
    }
}
