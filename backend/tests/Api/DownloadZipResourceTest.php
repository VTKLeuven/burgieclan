<?php

namespace App\Tests\Api;

use App\Constants\ZipExport;
use App\Factory\CourseFactory;
use App\Factory\DocumentCategoryFactory;
use App\Factory\DocumentFactory;
use App\Factory\ModuleFactory;
use App\Factory\ProgramFactory;
use App\Factory\UserFactory;
use App\Message\RebuildCourseZip;
use App\Message\RebuildProgramZip;
use App\MessageHandler\BuildZipExportHandler;
use App\Repository\DocumentRepository;
use App\Service\ZipExport\ZipExportBuilder;
use App\Service\ZipExport\ZipExportJobs;
use Symfony\Component\Messenger\Envelope;
use Symfony\Component\Messenger\Stamp\DelayStamp;
use Symfony\Component\Messenger\Transport\InMemory\InMemoryTransport;
use ZipArchive;

use function Zenstruck\Foundry\Persistence\save;

class DownloadZipResourceTest extends ApiTestCase
{
    /** @var string[] */
    private array $createdFiles = [];

    protected function tearDown(): void
    {
        foreach ($this->createdFiles as $path) {
            if (is_file($path)) {
                unlink($path);
            }
        }
        $this->createdFiles = [];
        parent::tearDown();
    }

    private function storeFile(string $name, string $contents): string
    {
        $path = \dirname(__DIR__, 2) . '/data/documents/' . $name;
        if (!is_dir(\dirname($path))) {
            mkdir(\dirname($path), 0775, true);
        }
        file_put_contents($path, $contents);
        $this->createdFiles[] = $path;

        return $name;
    }

    /**
     * Requests a zip, follows the returned link without credentials and opens the result.
     */
    /**
     * Requests a zip and returns the name it is stored under in data/exports.
     */
    private function requestExport(array $payload): string
    {
        $url = $this->browser()
            ->post(
                '/api/zip',
                [
                    'headers' => [
                        'Content-Type' => 'application/ld+json',
                        'Authorization' => 'Bearer ' . $this->token
                    ],
                    'json' => $payload + ['programs' => [], 'modules' => [], 'courses' => [], 'documents' => []],
                ]
            )
            ->assertStatus(200)
            ->json()
            ->decoded()['url'];

        preg_match('#/files/export/([A-Za-z0-9]+\.zip)#', $url, $matches);
        $this->createdFiles[] = $this->exportPath($matches[1]);

        return $matches[1];
    }

    private function exportPath(string $name): string
    {
        return \dirname(__DIR__, 2) . '/data/exports/' . $name;
    }

    private function downloadZip(array $payload): ZipArchive
    {
        $url = $this->browser()
            ->post(
                '/api/zip',
                [
                    'headers' => [
                        'Content-Type' => 'application/ld+json',
                        'Authorization' => 'Bearer ' . $this->token
                    ],
                    'json' => $payload + ['programs' => [], 'modules' => [], 'courses' => [], 'documents' => []],
                ]
            )
            ->assertStatus(200)
            ->assertHeaderContains('Cache-Control', 'no-store')
            ->json()
            ->decoded()['url'];

        $this->assertStringStartsWith('/files/export/', $url);

        $browser = $this->browser()
            ->get($url)
            ->assertStatus(200)
            ->assertHeaderContains('Content-Type', 'application/zip')
            ->assertHeaderContains('Content-Disposition', 'attachment');

        $zipPath = tempnam(sys_get_temp_dir(), 'zip_test_');
        $this->createdFiles[] = $zipPath;
        $response = $browser->client()->getInternalResponse();
        file_put_contents($zipPath, $response->getContent());

        // The export itself lands in data/exports while tests store documents locally.
        preg_match('#/files/export/([A-Za-z0-9]+\.zip)#', $url, $matches);
        $this->createdFiles[] = \dirname(__DIR__, 2) . '/data/exports/' . $matches[1];

        $zip = new ZipArchive();
        $this->assertTrue($zip->open($zipPath));

        return $zip;
    }

    /**
     * @return string[]
     */
    private function entryNames(ZipArchive $zip): array
    {
        $names = [];
        for ($i = 0; $i < $zip->numFiles; $i++) {
            $names[] = basename((string) $zip->getNameIndex($i));
        }

        return $names;
    }

    public function testDownloadZipFileSuccessfully()
    {
        $program = ProgramFactory::createOne();
        $module = ModuleFactory::createOne();
        $course = CourseFactory::createOne();
        $document = DocumentFactory::createOne(
            [
            'name' => 'Selected Notes',
            'file_name' => $this->storeFile('zip-test-selected.pdf', "%PDF-1.7\nselected"),
            'under_review' => false,
            ]
        );

        $zip = $this->downloadZip(
            [
            'programs' => ['/api/programs/' . $program->getId()],
            'modules' => ['/api/modules/' . $module->getId()],
            'courses' => ['/api/courses/' . $course->getId()],
            'documents' => ['/api/documents/' . $document->getId()],
            ]
        );

        $this->assertContains('Selected Notes.pdf', $this->entryNames($zip));
        $this->assertContains('burgieclan-documents-index.html', $this->entryNames($zip));
    }

    public function testStandaloneDocumentsUseRelativePathsMatchingHtmlIndex(): void
    {
        $course = CourseFactory::createOne(['name' => 'Calculus']);
        $category = DocumentCategoryFactory::createOne(['name_en' => 'Exams']);
        $first = DocumentFactory::createOne(
            [
                'name' => 'First Exam',
                'course' => $course,
                'category' => $category,
                'file_name' => $this->storeFile('zip-standalone-first.pdf', "%PDF-1.7\nfirst"),
                'under_review' => false,
            ]
        );
        $second = DocumentFactory::createOne(
            [
                'name' => 'Second Exam',
                'course' => $course,
                'category' => $category,
                'file_name' => $this->storeFile('zip-standalone-second.pdf', "%PDF-1.7\nsecond"),
                'under_review' => false,
            ]
        );

        $zip = $this->downloadZip(
            [
                'documents' => [
                    '/api/documents/' . $first->getId(),
                    '/api/documents/' . $second->getId(),
                ],
            ]
        );

        $allPaths = [];
        for ($i = 0; $i < $zip->numFiles; $i++) {
            $path = (string) $zip->getNameIndex($i);
            $this->assertStringStartsNotWith('/', $path, 'ZIP entries must be relative paths');
            $allPaths[] = $path;
        }

        $this->assertContains('Exams/First Exam.pdf', $allPaths);
        $this->assertContains('Exams/Second Exam.pdf', $allPaths);
        $this->assertSame("%PDF-1.7\nfirst", $zip->getFromName('Exams/First Exam.pdf'));
        $this->assertSame("%PDF-1.7\nsecond", $zip->getFromName('Exams/Second Exam.pdf'));

        $indexHtml = (string) $zip->getFromName('burgieclan-documents-index.html');
        $this->assertStringContainsString('href="Exams/First%20Exam.pdf"', $indexHtml);
        $this->assertStringContainsString('href="Exams/Second%20Exam.pdf"', $indexHtml);
    }

    public function testSanitizesFolderNamesHandlesNullCategoryCaseCollisionsAndHashLinks(): void
    {
        $course = CourseFactory::createOne(['name' => 'Bouwfysica, deel 2: bouwakoestiek / deel A...']);
        $nullEnCategory = DocumentCategoryFactory::createOne(
            [
                'name_en' => null,
                'name_nl' => 'Oefeningen: Reeks 1',
            ]
        );
        $unusableCategory = DocumentCategoryFactory::createOne(
            [
                'name_en' => '',
                'name_nl' => '...',
            ]
        );

        $upper = DocumentFactory::createOne(
            [
                'name' => 'Samenvatting',
                'course' => $course,
                'category' => $nullEnCategory,
                'file_name' => $this->storeFile('zip-case-upper.pdf', "%PDF-1.7\nupper"),
                'under_review' => false,
            ]
        );
        DocumentFactory::createOne(
            [
                'name' => 'samenvatting',
                'course' => $course,
                'category' => $nullEnCategory,
                'file_name' => $this->storeFile('zip-case-lower.pdf', "%PDF-1.7\nlower"),
                'under_review' => false,
            ]
        );
        DocumentFactory::createOne(
            [
                'name' => 'Oefening #1',
                'course' => $course,
                'category' => $unusableCategory,
                'file_name' => $this->storeFile('zip-hash.pdf', "%PDF-1.7\nhash"),
                'under_review' => false,
            ]
        );

        // Request both the course and one of its documents standalone to verify per-location paths.
        $zip = $this->downloadZip(
            [
                'courses' => ['/api/courses/' . $course->getId()],
                'documents' => ['/api/documents/' . $upper->getId()],
            ]
        );

        $allPaths = [];
        $seenLowerFiles = [];
        for ($i = 0; $i < $zip->numFiles; $i++) {
            $path = (string) $zip->getNameIndex($i);
            $this->assertStringStartsNotWith('/', $path, 'ZIP entry must be relative');
            $this->assertStringNotContainsString('//', $path, 'ZIP entry must not have empty segments');
            $this->assertDoesNotMatchRegularExpression(
                '/[:*?"<>|\\\\]/',
                $path,
                'ZIP entry must not contain Windows-forbidden characters: ' . $path
            );
            $allPaths[] = $path;
            if (!str_ends_with($path, '/')) {
                $lower = mb_strtolower($path, 'UTF-8');
                $this->assertArrayNotHasKey($lower, $seenLowerFiles, 'Case-insensitive collision for ' . $path);
                $seenLowerFiles[$lower] = true;
            }
        }

        $courseDir = 'Bouwfysica, deel 2 bouwakoestiek - deel A';
        $catDir = 'Oefeningen Reeks 1';

        $this->assertContains($courseDir . '/' . $catDir . '/Samenvatting.pdf', $allPaths);
        $this->assertContains($courseDir . '/' . $catDir . '/samenvatting_1.pdf', $allPaths);
        $this->assertContains($courseDir . '/Oefening #1.pdf', $allPaths);
        $this->assertContains($catDir . '/Samenvatting.pdf', $allPaths);

        $this->assertSame("%PDF-1.7\nupper", $zip->getFromName($courseDir . '/' . $catDir . '/Samenvatting.pdf'));
        $this->assertSame("%PDF-1.7\nlower", $zip->getFromName($courseDir . '/' . $catDir . '/samenvatting_1.pdf'));
        $this->assertSame("%PDF-1.7\nhash", $zip->getFromName($courseDir . '/Oefening #1.pdf'));

        $indexHtml = (string) $zip->getFromName('burgieclan-documents-index.html');
        preg_match_all('/<a href="([^"]+)"/', $indexHtml, $matches);
        $this->assertNotEmpty($matches[1]);
        foreach ($matches[1] as $href) {
            $this->assertStringNotContainsString('#', $href, 'Fragment # must be percent-encoded in href');
            $decodedHref = htmlspecialchars_decode($href, ENT_QUOTES);
            $decoded = implode('/', array_map('rawurldecode', explode('/', $decodedHref)));
            $this->assertContains($decoded, $allPaths, 'Index link must match an actual ZIP entry: ' . $href);
        }
        $this->assertStringContainsString('Oefening%20%231.pdf', $indexHtml);
    }

    public function testEveryDocumentInAZipCountsAsADownload()
    {
        $course = CourseFactory::createOne();
        $notes = DocumentFactory::createOne(
            [
            'course' => $course,
            'file_name' => $this->storeFile('zip-count-notes.pdf', "%PDF-1.7\nnotes"),
            'under_review' => false,
            ]
        );
        $exam = DocumentFactory::createOne(
            [
            'course' => $course,
            'file_name' => $this->storeFile('zip-count-exam.pdf', "%PDF-1.7\nexam"),
            'under_review' => false,
            ]
        );
        $pending = DocumentFactory::createOne(
            [
            'course' => $course,
            'file_name' => $this->storeFile('zip-count-pending.pdf', "%PDF-1.7\npending"),
            'under_review' => true,
            ]
        );

        // Selected on its own as well as through its course: still one download per zip.
        $payload = [
            'courses' => ['/api/courses/' . $course->getId()],
            'documents' => ['/api/documents/' . $notes->getId()],
        ];
        $this->requestExport($payload);
        // The second request is served from the cached zip and counts all the same.
        $this->requestExport($payload);

        $this->assertSame(2, $this->downloadCountOf($notes->getId()));
        $this->assertSame(2, $this->downloadCountOf($exam->getId()));
        // Not in the zip: documents under review stay out of course zips.
        $this->assertSame(0, $this->downloadCountOf($pending->getId()));
    }

    private function downloadCountOf(int $documentId): int
    {
        // Admin, so the pending document is visible too.
        $admin = UserFactory::createOne(['plainPassword' => 'password', 'roles' => ['ROLE_ADMIN']]);

        return $this->browser()
            ->get(
                '/api/documents/' . $documentId,
                ['headers' => ['Authorization' => 'Bearer ' . $this->getToken($admin->getUsername(), 'password')]]
            )
            ->assertStatus(200)
            ->json()
            ->decoded()['downloadCount'];
    }

    public function testZipOnlyContainsDocumentsTheUserMayOpen()
    {
        $course = CourseFactory::createOne();
        $otherUser = UserFactory::createOne();
        DocumentFactory::createOne(
            [
            'name' => 'Approved Summary',
            'course' => $course,
            'file_name' => $this->storeFile('zip-test-approved.pdf', "%PDF-1.7\napproved"),
            'under_review' => false,
            ]
        );
        DocumentFactory::createOne(
            [
            'name' => 'Pending In Course',
            'course' => $course,
            'file_name' => $this->storeFile('zip-test-pending-course.pdf', "%PDF-1.7\npending"),
            'under_review' => true,
            'creator' => $otherUser,
            ]
        );
        $pendingSelected = DocumentFactory::createOne(
            [
            'name' => 'Pending Selected',
            'file_name' => $this->storeFile('zip-test-pending-selected.pdf', "%PDF-1.7\npending"),
            'under_review' => true,
            'creator' => $otherUser,
            ]
        );

        $zip = $this->downloadZip(
            [
            'courses' => ['/api/courses/' . $course->getId()],
            'documents' => ['/api/documents/' . $pendingSelected->getId()],
            ]
        );

        $names = $this->entryNames($zip);
        $this->assertContains('Approved Summary.pdf', $names);
        $this->assertNotContains('Pending In Course.pdf', $names);
        $this->assertNotContains('Pending Selected.pdf', $names);
        $this->assertSame("%PDF-1.7\napproved", $zip->getFromName($this->pathOf($zip, 'Approved Summary.pdf')));
    }

    private function pathOf(ZipArchive $zip, string $basename): string
    {
        for ($i = 0; $i < $zip->numFiles; $i++) {
            $name = (string) $zip->getNameIndex($i);
            if (basename($name) === $basename) {
                return $name;
            }
        }

        return '';
    }

    public function testMovingADocumentToAnotherCategoryGivesTheZipANewName()
    {
        $course = CourseFactory::createOne();
        $document = DocumentFactory::createOne(
            [
            'name' => 'Before',
            'course' => $course,
            'file_name' => $this->storeFile('zip-test-rename.pdf', "%PDF-1.7\nrename"),
            'under_review' => false,
            ]
        );
        $payload = ['courses' => ['/api/courses/' . $course->getId()]];

        $first = $this->requestExport($payload);
        $this->assertSame($first, $this->requestExport($payload), 'Unchanged content reuses the zip');

        // The browser rebooted the kernel, so work on a freshly loaded copy.
        $fresh = DocumentFactory::repository()->find($document->getId());
        // The category is a folder inside the zip, so the old zip no longer matches. Named
        // explicitly: the zip is keyed on the folder *name*, and the factory's default
        // "(en)<random word>" draws from Faker's 249 lorem words, so about once in 250 runs
        // it repeated the original category's name and the zip legitimately stayed the same.
        $fresh->setCategory(DocumentCategoryFactory::createOne(['name_en' => 'Moved here']));
        save($fresh);

        $this->assertNotSame($first, $this->requestExport($payload), 'A moved document needs a new zip');
    }

    public function testOneFolderOfACourse(): void
    {
        $course = CourseFactory::createOne(['name' => 'Analyse']);
        $exams = DocumentCategoryFactory::createOne(['name_en' => 'Exams']);
        $summaries = DocumentCategoryFactory::createOne(['name_en' => 'Summaries']);
        foreach ([['Examen 2024', $exams], ['Samenvatting', $summaries]] as [$name, $category]) {
            DocumentFactory::createOne(
                [
                'name' => $name,
                'course' => $course,
                'category' => $category,
                'file_name' => $this->storeFile('zip-folder-' . md5($name) . '.pdf', "%PDF-1.7\n$name"),
                'under_review' => false,
                ]
            );
        }
        $payload = ['courses' => ['/api/courses/' . $course->getId()]];

        $zip = $this->downloadZip($payload + ['documentCategories' => ['/api/document_categories/' . $exams->getId()]]);

        $this->assertNotFalse($zip->locateName('Analyse/Exams/Examen 2024.pdf'));
        $this->assertNotContains('Samenvatting.pdf', $this->entryNames($zip));
        $this->assertStringNotContainsString('Samenvatting', (string) $zip->getFromName('burgieclan-documents-index.html'));
        $empty = DocumentCategoryFactory::createOne();
        $this->postZip($payload + ['documentCategories' => ['/api/document_categories/' . $empty->getId()]])->assertStatus(204);
        // The whole course is still its own zip.
        $this->assertContains('Samenvatting.pdf', $this->entryNames($this->downloadZip($payload)));
    }

    /** The name says what is in it, in the language of the page it was asked from. */
    public function testDownloadNames(): void
    {
        $course = CourseFactory::createOne(['name' => 'Analyse']);
        $exams = DocumentCategoryFactory::createOne(['name_nl' => 'Examens', 'name_en' => 'Exams']);
        $summaries = DocumentCategoryFactory::createOne(['name_nl' => 'Samenvattingen', 'name_en' => 'Summaries']);
        $document = fn (string $name, object $of, object $category) => DocumentFactory::createOne(
            [
            'name' => $name,
            'course' => $of,
            'category' => $category,
            'file_name' => $this->storeFile('zip-name-' . md5($name) . '.pdf', "%PDF-1.7\n$name"),
            'under_review' => false,
            ]
        );
        $first = $document('Examen 2024', $course, $exams);
        $second = $document('Examen 2025', $course, $exams);
        $summary = $document('Samenvatting', $course, $summaries);
        $other = $document('Examen elders', CourseFactory::createOne(['name' => 'Algebra']), $exams);

        $builder = self::getContainer()->get(ZipExportBuilder::class);
        $name = function (array $courses, array $documents, array $categories, ?string $lang) use ($builder): string {
            $plan = $builder->plan([], [], $courses, $documents, $categories);
            $this->assertNotNull($plan);

            return (string) preg_replace('/-\d{4}-\d\d-\d\d\.zip$/', '', $builder->downloadName($plan, $lang));
        };
        $this->assertSame('Analyse-Examens', $name([$course], [], [$exams], null));
        $this->assertSame('Analyse-Exams', $name([$course], [], [$exams], 'en'));
        $this->assertSame('Analyse-Examens', $name([], [$first, $second], [], 'nl'));
        $this->assertSame('Analyse', $name([], [$first, $summary], [], 'nl'));
        $this->assertSame('documenten', $name([], [$first, $other], [], 'nl'));
        $this->assertSame('documents', $name([], [$first, $other], [], 'en'));
    }

    /**
     * Any update of a document, such as counting a download, moves its row in Postgres. The zip
     * of the same content must keep its name all the same: a new one is built from scratch, which
     * a page that waits for the old one sees as a zip that never gets ready.
     */
    public function testCountingADownloadKeepsTheZip(): void
    {
        $course = CourseFactory::createOne();
        $first = null;
        foreach (['a', 'b', 'c'] as $name) {
            $document = DocumentFactory::createOne(
                [
                'course' => $course,
                'file_name' => $this->storeFile("zip-order-$name.pdf", "%PDF-1.7\n$name"),
                'under_review' => false,
                ]
            );
            $first ??= $document;
        }
        // Read in the order the rows lie on disk, which Postgres is free to do at any time.
        $connection = self::getContainer()->get('doctrine.dbal.default_connection');
        foreach (['enable_indexscan', 'enable_bitmapscan', 'enable_indexonlyscan'] as $setting) {
            $connection->executeStatement("SET LOCAL $setting = off");
        }
        $payload = ['courses' => ['/api/courses/' . $course->getId()]];
        $zip = $this->requestExport($payload);

        self::getContainer()->get(DocumentRepository::class)->incrementDownloadCount([$first->getId()]);

        $this->assertSame($zip, $this->requestExport($payload));
    }

    public function testZipCloseToExpiryIsRebuilt()
    {
        $course = CourseFactory::createOne();
        DocumentFactory::createOne(
            [
            'course' => $course,
            'file_name' => $this->storeFile('zip-test-stale.pdf', "%PDF-1.7\nstale"),
            'under_review' => false,
            ]
        );
        $payload = ['courses' => ['/api/courses/' . $course->getId()]];

        $path = $this->exportPath($this->requestExport($payload));

        // Fresh enough: reused as is.
        touch($path, strtotime(sprintf('-%d days', ZipExport::REBUILD_AFTER_DAYS - 1)));
        $this->requestExport($payload);
        clearstatcache();
        $this->assertLessThan(time() - 86400, filemtime($path));

        // About to be deleted: rebuilt, which restarts its clock.
        touch($path, strtotime(sprintf('-%d days', ZipExport::REBUILD_AFTER_DAYS + 1)));
        $this->requestExport($payload);
        clearstatcache();
        $this->assertGreaterThan(time() - 60, filemtime($path));
    }

    private function postZip(array $payload): \Zenstruck\Browser\KernelBrowser
    {
        return $this->browser()->post(
            '/api/zip',
            [
                'headers' => [
                    'Content-Type' => 'application/ld+json',
                    'Authorization' => 'Bearer ' . $this->token
                ],
                'json' => $payload + ['programs' => [], 'modules' => [], 'courses' => [], 'documents' => []],
            ]
        );
    }

    /**
     * The key a single course's zip is stored under.
     */
    private function courseZipHash(int $courseId): string
    {
        $course = CourseFactory::repository()->find($courseId);

        return self::getContainer()->get(ZipExportBuilder::class)->plan([], [], [$course], [])->hash;
    }

    public function testZipBeingBuiltAnswersWithItsProgress(): void
    {
        $course = CourseFactory::createOne();
        foreach (['a', 'b', 'c'] as $name) {
            DocumentFactory::createOne(
                [
                'course' => $course,
                'file_name' => $this->storeFile("zip-progress-$name.pdf", "%PDF-1.7\n$name"),
                'under_review' => false,
                ]
            );
        }
        // The zip-worker is at the second file.
        $jobs = self::getContainer()->get(ZipExportJobs::class);
        $hash = $this->courseZipHash($course->getId());
        $jobs->start($hash, 3);
        // A few seconds later: progress is written at most every couple of seconds.
        (new ZipExportJobs(self::getContainer()->get('doctrine.dbal.default_connection')))->progress($hash, 2, 3);

        $this->postZip(['courses' => ['/api/courses/' . $course->getId()]])
            ->assertStatus(202)
            ->assertHeaderContains('Cache-Control', 'no-store')
            ->assertJsonMatches('status', 'building')
            ->assertJsonMatches('done', 2)
            ->assertJsonMatches('total', 3);
    }

    public function testFailedZipIsReportedInsteadOfQueuedAgain(): void
    {
        $course = CourseFactory::createOne();
        DocumentFactory::createOne(
            [
            'course' => $course,
            'file_name' => $this->storeFile('zip-failed.pdf', "%PDF-1.7\nfailed"),
            'under_review' => false,
            ]
        );
        $jobs = self::getContainer()->get(ZipExportJobs::class);
        $hash = $this->courseZipHash($course->getId());
        $jobs->start($hash, 1);
        $jobs->fail($hash);

        $this->postZip(['courses' => ['/api/courses/' . $course->getId()]])
            ->assertStatus(503)
            ->assertJsonMatches('reason', 'ZIP_FAILED');
    }

    public function testDownloadedProgramIsRebuiltTheNightAfterItChanges(): void
    {
        $course = CourseFactory::createOne();
        DocumentFactory::createOne(
            [
            'course' => $course,
            'file_name' => $this->storeFile('zip-prewarm-first.pdf', "%PDF-1.7\nfirst"),
            'under_review' => false,
            ]
        );
        // The course sits two modules deep.
        $inner = ModuleFactory::createOne(['program' => null, 'modules' => [], 'courses' => [$course]]);
        $program = ProgramFactory::createOne();
        ModuleFactory::createOne(['program' => $program, 'modules' => [$inner]]);
        $untouched = ProgramFactory::createOne();
        ModuleFactory::createOne(['program' => $untouched, 'modules' => [], 'courses' => [CourseFactory::createOne()]]);
        $neverDownloaded = ProgramFactory::createOne();
        ModuleFactory::createOne(['program' => $neverDownloaded, 'modules' => [], 'courses' => [$course]]);

        $first = $this->requestExport(['programs' => ['/api/programs/' . $program->getId()]]);
        $this->requestExport(['programs' => ['/api/programs/' . $untouched->getId()]]);
        $this->assertCount(0, $this->rebuilds()->getSent(), 'Downloading alone schedules nothing');

        foreach (['second', 'third'] as $name) {
            DocumentFactory::createOne(
                [
                'course' => $course,
                'file_name' => $this->storeFile("zip-prewarm-$name.pdf", "%PDF-1.7\n$name"),
                'under_review' => false,
                ]
            );
        }

        // Once, however often it changed, and only for the downloaded program that holds it.
        $sent = $this->sent(RebuildProgramZip::class);
        $this->assertCount(1, $sent);
        $message = $sent[0]->getMessage();
        $this->assertInstanceOf(RebuildProgramZip::class, $message);
        $this->assertSame($program->getId(), $message->programId);
        $delay = $sent[0]->last(DelayStamp::class)?->getDelay();
        $this->assertNotNull($delay);
        $this->assertLessThanOrEqual(24 * 3600 * 1000, $delay);

        // At night: the zip is built with the new document, and the next change schedules again.
        self::getContainer()->get(BuildZipExportHandler::class)->rebuildProgram($message);
        $rebuilt = $this->requestExport(['programs' => ['/api/programs/' . $program->getId()]]);
        $this->assertNotSame($first, $rebuilt);
        $this->assertFileExists($this->exportPath($rebuilt));
        $this->assertNull(self::getContainer()->get(ZipExportJobs::class)->find(ZipExportJobs::scheduleKey($program->getId())));
    }

    public function testACourseZipIsMadeAgainAfterAnUpload()
    {
        $course = CourseFactory::createOne();
        $documents = fn (string $name) => DocumentFactory::createOne(
            [
            'course' => $course,
            'file_name' => $this->storeFile("zip-course-$name.pdf", "%PDF-1.7\n$name"),
            'under_review' => false,
            ]
        );
        $documents('a');
        $documents('b');

        // Once for both, a few minutes later.
        $sent = $this->sent(RebuildCourseZip::class);
        $this->assertCount(1, $sent);
        $message = $sent[0]->getMessage();
        $this->assertInstanceOf(RebuildCourseZip::class, $message);
        $this->assertSame($course->getId(), $message->courseId);
        $this->assertGreaterThan(0, $sent[0]->last(DelayStamp::class)?->getDelay());

        self::getContainer()->get(BuildZipExportHandler::class)->rebuildCourse($message);
        $plan = self::getContainer()->get(ZipExportBuilder::class)->plan([], [], [$course], []);
        $this->assertNotNull($plan);
        $this->createdFiles[] = $this->exportPath($plan->exportName());
        $this->assertTrue(self::getContainer()->get(ZipExportBuilder::class)->isBuilt($plan));
        $this->assertNull(self::getContainer()->get(ZipExportJobs::class)->find(ZipExportJobs::courseScheduleKey($course->getId())));
    }

    /**
     * @param class-string $message
     *
     * @return list<Envelope>
     */
    private function sent(string $message): array
    {
        return array_values(
            array_filter($this->rebuilds()->getSent(), static fn (Envelope $envelope): bool => $envelope->getMessage() instanceof $message)
        );
    }

    private function rebuilds(): InMemoryTransport
    {
        return self::getContainer()->get('messenger.transport.zip_rebuilds');
    }

    public function testExpiredOrForgedExportLinksAreRefused()
    {
        $this->browser()->get('/files/export/0123456789abcdef0123456789abcdef.zip')->assertStatus(403);
    }

    public function testDownloadZipFileNoContent()
    {
        $this->browser()
            ->post(
                '/api/zip',
                [
                    'headers' => [
                        'Content-Type' => 'application/ld+json',
                        'Authorization' => 'Bearer ' . $this->token
                    ],
                    'json' => [
                        'programs' => [],
                        'modules' => [],
                        'courses' => [],
                        'documents' => [],
                    ],
                ]
            )
            ->assertStatus(204);
    }

    public function testDownloadZipFileInvalidData()
    {
        $this->browser()
            ->post(
                '/api/zip',
                [
                    'headers' => [
                        'Content-Type' => 'application/ld+json',
                        'Authorization' => 'Bearer ' . $this->token
                    ],
                    'json' => [
                        'programs' => 'invalid',
                        'modules' => 'invalid',
                        'courses' => 'invalid',
                        'documents' => 'invalid',
                    ],
                ]
            )
            ->assertStatus(400);
    }
}
