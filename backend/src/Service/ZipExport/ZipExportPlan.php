<?php

namespace App\Service\ZipExport;

use App\Entity\Course;
use App\Entity\Document;
use App\Entity\DocumentCategory;
use App\Entity\Module;
use App\Entity\Program;

/**
 * One selection's zip, as ZipExportBuilder::plan() works it out.
 */
final class ZipExportPlan
{
    /**
     * @param Program[] $programs
     * @param Module[] $modules
     * @param Course[] $courses
     * @param Document[] $documents
     * @param int[] $documentIds every document in the zip, each once
     * @param DocumentCategory[] $categories the only folders of the courses in it, or empty for all
     */
    public function __construct(
        /** The key the zip is cached under: a hash of everything it holds. */
        public readonly string $hash,
        public readonly array $programs,
        public readonly array $modules,
        public readonly array $courses,
        public readonly array $documents,
        public readonly array $documentIds,
        /** How many files building it copies, for the progress shown while it is built. */
        public readonly int $fileCount,
        public readonly array $categories = [],
    ) {
    }

    public function exportName(): string
    {
        return $this->hash . '.zip';
    }
}
