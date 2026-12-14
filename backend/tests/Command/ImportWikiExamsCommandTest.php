<?php

namespace App\Tests\Command;

use App\Constants\ExamPeriod;
use App\Entity\CollabDocument;
use App\Entity\CommentCategory;
use App\Entity\Course;
use App\Entity\CourseComment;
use App\Entity\Document;
use App\Entity\DocumentCategory;
use App\Entity\DocumentComment;
use App\Entity\Exam;
use App\Entity\ExamImage;
use App\Entity\ExamQuestion;
use App\Entity\Notification;
use App\Entity\User;
use App\Factory\CourseFactory;
use App\Factory\ExamFactory;
use App\Factory\UserFactory;
use Doctrine\ORM\EntityManagerInterface;
use League\Flysystem\FilesystemOperator;
use Symfony\Bundle\FrameworkBundle\Console\Application;
use Symfony\Bundle\FrameworkBundle\Test\KernelTestCase;
use Symfony\Component\Console\Tester\CommandTester;
use Zenstruck\Foundry\Test\ResetDatabase;

class ImportWikiExamsCommandTest extends KernelTestCase
{
    use ResetDatabase;

    private EntityManagerInterface $em;
    private FilesystemOperator $documentStorage;
    private FilesystemOperator $examImagesStorage;

    /** @var list<string> */
    private array $tempFiles = [];

    /** @var list<string> */
    private array $tempDirs = [];

    protected function setUp(): void
    {
        self::bootKernel();
        $container = self::getContainer();
        $this->em = $container->get(EntityManagerInterface::class);
        $this->documentStorage = $container->get('default.storage');
        $this->examImagesStorage = $container->get('exam_images.storage');
    }

    protected function tearDown(): void
    {
        foreach ($this->tempFiles as $file) {
            @unlink($file);
        }
        foreach ($this->tempDirs as $dir) {
            foreach (glob($dir . '/*') ?: [] as $entry) {
                @unlink($entry);
            }
            @rmdir($dir);
        }
        $this->tempFiles = [];
        $this->tempDirs = [];
        parent::tearDown();
    }

    public function testImportsExamsTransfersImagesAndGuardsCleanupWithoutNotifications(): void
    {
        $course = CourseFactory::createOne(['code' => 'H01A0B', 'name' => 'Analyse 1']);
        $student = UserFactory::createOne(['username' => 'student1']);
        $follower = UserFactory::createOne(['username' => 'follower1']);
        $follower->addFavoriteCourse($course);
        $this->em->flush();

        // Ensure CommentCategory #7 (Examen) and #10 (Examenvragen) exist at those exact IDs
        $conn = $this->em->getConnection();
        $conn->executeStatement(
            "INSERT INTO comment_category (id, name_nl, name_en, type, created_at, updated_at)
             VALUES (7, 'Examen', 'Exam', 'discussion', NOW(), NOW()),
                    (10, 'Examenvragen', 'Exam questions', 'discussion', NOW(), NOW())
             ON CONFLICT (id) DO NOTHING"
        );
        $this->em->clear();

        $course = $this->em->find(Course::class, $course->getId());
        $student = $this->em->find(User::class, $student->getId());
        $cat10 = $this->em->find(CommentCategory::class, 10);
        self::assertNotNull($course);
        self::assertNotNull($student);
        self::assertNotNull($cat10);

        // Create wiki-migration user + existing Cat 10 comments:
        // - 2019-2020 wiki comment -> should be deleted once 2019-2020 exam is imported
        // - 2019-2020 student comment -> must NEVER be deleted
        // - 2024-2025 wiki comment -> must be PRESERVED because student already owns 2024-2025 june exam!
        $wikiUser = new User();
        $wikiUser->setFullName('VTK Wiki (gearchiveerd)');
        $wikiUser->setUsername('wiki-migration');
        $wikiUser->setEmail('wiki-migration@vtk.be');
        $wikiUser->setPassword('!wiki-migration-no-login!');
        $wikiUser->setRoles([]);
        $wikiUser->setDefaultAnonymous(true);
        $this->em->persist($wikiUser);

        $wikiCat10 = (new CourseComment($wikiUser))
            ->setCourse($course)
            ->setCategory($cat10)
            ->setAcademicYear('2019 - 2020')
            ->setContent('1. Oude wiki vraag')
            ->setAnonymous(true);
        $wikiCat10Colliding = (new CourseComment($wikiUser))
            ->setCourse($course)
            ->setCategory($cat10)
            ->setAcademicYear('2024 - 2025')
            ->setContent('1. Wiki vraag 2025 die bewaard moet blijven')
            ->setAnonymous(true);
        $studentCat10 = (new CourseComment($student))
            ->setCourse($course)
            ->setCategory($cat10)
            ->setAcademicYear('2019 - 2020')
            ->setContent('Student comment that must survive')
            ->setAnonymous(false);
        $this->em->persist($wikiCat10);
        $this->em->persist($wikiCat10Colliding);
        $this->em->persist($studentCat10);

        // Existing student-created exam (2024 - 2025 june) that must NEVER be overwritten
        $studentExam = ExamFactory::createOne(
            [
                'creator' => $student,
                'course' => $course,
                'academicYear' => '2024 - 2025',
                'period' => ExamPeriod::JUNE,
            ]
        );

        // Standalone wiki image Document #1 (no comments -> will be migrated & deleted)
        $docCat = (new DocumentCategory())->setNameNl('Examens')->setNameEn('Exams');
        $this->em->persist($docCat);
        $docFileName = 'wiki-test-schema-' . bin2hex(random_bytes(4)) . '.png';
        $pngBytes = $this->tinyPng();
        $this->documentStorage->write($docFileName, $pngBytes);

        $wikiDoc = (new Document($wikiUser))
            ->setCourse($course)
            ->setCategory($docCat)
            ->setName('Schema vraag 1')
            ->setUnderReview(false)
            ->setAnonymous(true)
            ->setFileName($docFileName)
            ->setFileSize(strlen($pngBytes))
            ->setSeafileFileId('wiki:testimage1234567890');
        $this->em->persist($wikiDoc);

        // Standalone wiki image Document #2 WITH a student comment -> cleanup must KEEP it!
        $commentedDoc = (new Document($wikiUser))
            ->setCourse($course)
            ->setCategory($docCat)
            ->setName('Commented schema')
            ->setUnderReview(false)
            ->setAnonymous(true)
            ->setFileName($docFileName)
            ->setFileSize(strlen($pngBytes))
            ->setSeafileFileId('wiki:commentedimage12345');
        $this->em->persist($commentedDoc);
        $docComment = (new DocumentComment($student))
            ->setDocument($commentedDoc)
            ->setContent('Student explanation on this image')
            ->setAnonymous(false);
        $this->em->persist($docComment);
        $this->em->flush();

        // Clear any notifications produced by test setup itself
        $conn->executeStatement('DELETE FROM notification');

        // Local wiki-images-dir containing BOTH raw Diagram.svg AND pre-rasterized Diagram.svg.png
        $wikiImgDir = sys_get_temp_dir() . '/wiki_img_test_' . bin2hex(random_bytes(4));
        mkdir($wikiImgDir, 0777, true);
        $this->tempDirs[] = $wikiImgDir;
        file_put_contents($wikiImgDir . '/Diagram.svg', '<svg xmlns="http://www.w3.org/2000/svg"></svg>');
        file_put_contents($wikiImgDir . '/Diagram.svg.png', $pngBytes);

        $imageUuid = '11111111-2222-4333-8444-555555555555';
        $svgImageUuid = '22222222-3333-4444-8555-666666666666';
        $sittingId = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
        $questionUid = '99999999-8888-4777-8666-555555555555';

        $content = [
            'type' => 'doc',
            'content' => [
                [
                    'type' => 'examQuestion',
                    'attrs' => [
                        'id' => $questionUid,
                        'title' => 'Schema',
                        'sittings' => [$sittingId],
                    ],
                    'content' => [
                        [
                            'type' => 'paragraph',
                            'content' => [
                                ['type' => 'text', 'text' => 'Bespreek het schema hieronder.'],
                            ],
                        ],
                        [
                            'type' => 'examImage',
                            'attrs' => ['uuid' => $imageUuid],
                        ],
                        [
                            'type' => 'examImage',
                            'attrs' => ['uuid' => $svgImageUuid],
                        ],
                    ],
                ],
            ],
        ];
        $fields = ['sittings' => [['id' => $sittingId, 'label' => '15 januari 2020']]];
        $fakeYjsState = base64_encode('yjs-binary-test-payload');

        $bundleFile = $this->writeTemp(
            json_encode(
                [
                    'course_id' => $course->getId(),
                    'course_code' => $course->getCode(),
                    'academic_year' => '2019 - 2020',
                    'period' => 'january',
                    'created_at' => '2020-01-15 12:00:00',
                    'question_count' => 1,
                    'yjs_state_base64' => $fakeYjsState,
                    'content' => $content,
                    'fields' => $fields,
                    'images' => [
                        [
                            'uuid' => $imageUuid,
                            'wiki_filename' => 'Schema.png',
                            'ext' => 'png',
                            'document_seafile_file_id' => 'wiki:testimage1234567890',
                            'document_s3_file_name' => $docFileName,
                            'document_course_id' => $course->getId(),
                        ],
                        [
                            'uuid' => $svgImageUuid,
                            'wiki_filename' => 'Diagram.svg',
                            'ext' => 'svg',
                            'wiki_remote_path' => '/vtk/wiki/images/a/ab/Diagram.svg',
                        ],
                    ],
                ],
                JSON_THROW_ON_ERROR
            )
            . "\n"
            . json_encode(
                [
                    'course_id' => $course->getId(),
                    'course_code' => $course->getCode(),
                    'academic_year' => '2024 - 2025',
                    'period' => 'june',
                    'created_at' => '2025-06-15 12:00:00',
                    'question_count' => 1,
                    'yjs_state_base64' => $fakeYjsState,
                    'content' => $content,
                    'fields' => ['sittings' => []],
                    'images' => [],
                ],
                JSON_THROW_ON_ERROR
            )
            . "\n"
        );

        $cleanupFile = $this->writeTemp(
            json_encode(
                [
                    'meta_comments_to_cat7' => [
                        [
                            'course_id' => $course->getId(),
                            'course_code' => $course->getCode(),
                            'category_id' => 7,
                            'academic_year' => '2019 - 2020',
                            'created_at' => '2020-01-15 12:00:00',
                            'content' => 'Examen is gesloten boek geworden.',
                        ],
                    ],
                    'cat10_groups_to_delete' => [
                        [
                            'course_id' => $course->getId(),
                            'course_code' => $course->getCode(),
                            'academic_year' => '2019 - 2020',
                            'expected_exams' => [
                                [
                                    'course_id' => $course->getId(),
                                    'academic_year' => '2019 - 2020',
                                    'period' => 'january',
                                ],
                            ],
                        ],
                        [
                            'course_id' => $course->getId(),
                            'course_code' => $course->getCode(),
                            'academic_year' => '2024 - 2025',
                            'expected_exams' => [
                                [
                                    'course_id' => $course->getId(),
                                    'academic_year' => '2024 - 2025',
                                    'period' => 'june',
                                ],
                            ],
                        ],
                    ],
                    'documents_to_remove' => [
                        [
                            'seafile_file_id' => 'wiki:testimage1234567890',
                            'course_id' => $course->getId(),
                            's3_file_name' => $docFileName,
                            'wiki_filename' => 'Schema.png',
                            'exam_image_uuids' => [$imageUuid],
                        ],
                        [
                            'seafile_file_id' => 'wiki:commentedimage12345',
                            'course_id' => $course->getId(),
                            's3_file_name' => $docFileName,
                            'wiki_filename' => 'Commented.png',
                            'exam_image_uuids' => [$imageUuid],
                        ],
                    ],
                ],
                JSON_THROW_ON_ERROR
            )
        );

        $tester = new CommandTester((new Application(self::$kernel))->find('app:exams:import-wiki'));

        // 1. Dry-run validates BOTH PNG + .svg.png, preserves colliding Cat 10 & commented doc, leaves DB untouched
        $tester->execute(
            [
                'bundle' => $bundleFile,
                '--cleanup' => $cleanupFile,
                '--wiki-images-dir' => $wikiImgDir,
                '--dry-run' => true,
            ]
        );
        $tester->assertCommandIsSuccessful();
        $display = (string) preg_replace('/\s+/', ' ', $tester->getDisplay());
        $this->assertStringContainsString('Would import 1 exam(s)', $display);
        $this->assertStringContainsString('1 existing student exam(s)', $display);
        $this->assertStringContainsString('images: 2 uploaded, 0 already present, 0 missing/unsupported', $display);
        $this->assertStringContainsString('1 wiki Cat 10 comment(s) deleted (1 group(s) preserved)', $display);
        $this->assertStringContainsString('1 wiki image document(s) removed (1 not found/kept)', $display);
        $this->assertSame(1, $this->em->getRepository(Exam::class)->count([]));

        // 2. Live run
        $tester->execute(
            [
                'bundle' => $bundleFile,
                '--cleanup' => $cleanupFile,
                '--wiki-images-dir' => $wikiImgDir,
            ]
        );
        $tester->assertCommandIsSuccessful();
        $this->em->clear();

        $imported = $this->em->getRepository(Exam::class)->findOneBy(
            [
                'course' => $course->getId(),
                'academicYear' => '2019 - 2020',
                'period' => ExamPeriod::JANUARY,
            ]
        );
        self::assertInstanceOf(Exam::class, $imported);
        $this->assertFalse($imported->isEditable());

        $collab = $this->em->getRepository(CollabDocument::class)->findOneByName($imported->getDocumentName());
        self::assertInstanceOf(CollabDocument::class, $collab);
        $this->assertSame('yjs-binary-test-payload', $collab->getState());
        $this->assertSame($fields, $collab->getFields());

        $questions = $this->em->getRepository(ExamQuestion::class)->findBy(['exam' => $imported]);
        $this->assertCount(1, $questions);
        $this->assertSame($questionUid, $questions[0]->getUid());
        $this->assertSame([$sittingId], $questions[0]->getSittings());

        // Both PNG and pre-rasterized SVG->PNG ExamImages exist
        $examImage = $this->em->getRepository(ExamImage::class)->findOneBy(['uuid' => $imageUuid]);
        $svgExamImage = $this->em->getRepository(ExamImage::class)->findOneBy(['uuid' => $svgImageUuid]);
        self::assertInstanceOf(ExamImage::class, $examImage);
        self::assertInstanceOf(ExamImage::class, $svgExamImage);
        $this->assertTrue($this->examImagesStorage->fileExists($examImage->getFileName()));
        $this->assertTrue($this->examImagesStorage->fileExists($svgExamImage->getFileName()));

        // Uncommented standalone doc removed; commented doc preserved; Cat 7 has historical createdAt
        $this->assertNull(
            $this->em->getRepository(Document::class)->findOneBy(['seafile_file_id' => 'wiki:testimage1234567890'])
        );
        $this->assertNotNull(
            $this->em->getRepository(Document::class)->findOneBy(['seafile_file_id' => 'wiki:commentedimage12345'])
        );

        $cat7Comments = $this->em->getRepository(CourseComment::class)->findBy(
            [
                'course' => $course->getId(),
                'category' => 7,
            ]
        );
        $this->assertCount(1, $cat7Comments);
        $this->assertSame('Examen is gesloten boek geworden.', $cat7Comments[0]->getContent());
        $this->assertSame('2020-01-15 12:00:00', $cat7Comments[0]->getCreatedAt()->format('Y-m-d H:i:s'));

        // Cat 10: 2019-2020 wiki comment deleted; BOTH student comment AND 2024-2025 colliding wiki comment survived!
        $cat10Comments = $this->em->getRepository(CourseComment::class)->findBy(
            [
                'course' => $course->getId(),
                'category' => 10,
            ],
            ['id' => 'ASC']
        );
        $this->assertCount(2, $cat10Comments);
        $cat10Texts = array_map(static fn (CourseComment $c): string => $c->getContent(), $cat10Comments);
        $this->assertContains('Student comment that must survive', $cat10Texts);
        $this->assertContains('1. Wiki vraag 2025 die bewaard moet blijven', $cat10Texts);

        $this->assertSame(0, $this->em->getRepository(Notification::class)->count([]));

        // 3. Idempotent re-run changes nothing
        $tester->execute(
            [
                'bundle' => $bundleFile,
                '--cleanup' => $cleanupFile,
                '--wiki-images-dir' => $wikiImgDir,
            ]
        );
        $tester->assertCommandIsSuccessful();
        $rerunDisplay = (string) preg_replace('/\s+/', ' ', $tester->getDisplay());
        $this->assertStringContainsString('Imported 0 exam(s)', $rerunDisplay);
        $this->assertStringContainsString('0 meta-comment(s) -> Cat 7 (1 skipped as duplicate)', $rerunDisplay);

        // 4. Rollback removes only wiki-migration exams, keeping studentExam intact
        $importedId = $imported->getId();
        $importedDocName = $imported->getDocumentName();
        $studentExamId = $studentExam->getId();
        $examImageFileName = $examImage->getFileName();
        $svgExamImageFileName = $svgExamImage->getFileName();

        $tester->execute(['--rollback' => true]);
        $tester->assertCommandIsSuccessful();
        $this->em->clear();

        $this->assertNull($this->em->find(Exam::class, $importedId));
        $this->assertNotNull($this->em->find(Exam::class, $studentExamId));
        $this->assertNull($this->em->getRepository(CollabDocument::class)->findOneByName($importedDocName));
        $this->assertFalse($this->examImagesStorage->fileExists($examImageFileName));
        $this->assertFalse($this->examImagesStorage->fileExists($svgExamImageFileName));
    }

    private function writeTemp(string $content): string
    {
        $path = tempnam(sys_get_temp_dir(), 'wiki_exam_test_');
        self::assertIsString($path);
        file_put_contents($path, $content);
        $this->tempFiles[] = $path;

        return $path;
    }

    private function tinyPng(): string
    {
        $img = imagecreatetruecolor(4, 4);
        self::assertNotFalse($img);
        ob_start();
        imagepng($img);
        $bytes = ob_get_clean();
        self::assertIsString($bytes);

        return $bytes;
    }
}
