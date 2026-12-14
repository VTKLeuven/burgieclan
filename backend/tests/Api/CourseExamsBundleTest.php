<?php

namespace App\Tests\Api;

use App\Constants\ExamPeriod;
use App\Constants\Feature;
use App\Entity\CollabDocument;
use App\Entity\Exam;
use App\Entity\ExamImage;
use App\Factory\CourseFactory;
use App\Factory\ExamFactory;
use DateTimeImmutable;
use Doctrine\ORM\EntityManagerInterface;
use Zenstruck\Browser\KernelBrowser;

use function Zenstruck\Foundry\Persistence\save;

/**
 * Course exam reconstructions bundle (GET /api/courses/{id}/exams/bundle) and related-course
 * examCount on GET /api/courses/{id}.
 */
class CourseExamsBundleTest extends ApiTestCase
{
    private function get(string $url): KernelBrowser
    {
        return $this->browser()->get(
            $url,
            ['headers' => ['Authorization' => 'Bearer ' . $this->token]]
        );
    }

    /**
     * @param array<string, mixed>|null $content
     * @param array<string, mixed>|null $fields
     */
    private function storeDocument(string $name, ?array $content, ?array $fields = null): void
    {
        $document = new CollabDocument($name, "\x01\x02");
        $document->setContent($content);
        $document->setFields($fields);

        $entityManager = self::getContainer()->get(EntityManagerInterface::class);
        $entityManager->persist($document);
        $entityManager->flush();
    }

    private function createImage(
        Exam $exam,
        int $width = 640,
        int $height = 480,
        bool $removed = false,
    ): ExamImage {
        $image = new ExamImage($exam, null, 'image/png', 'png', 1234, $width, $height);
        if ($removed) {
            $image->markRemoved();
        }

        $entityManager = self::getContainer()->get(EntityManagerInterface::class);
        $entityManager->persist($image);
        $entityManager->flush();

        return $image;
    }

    /**
     * @param list<array<string, mixed>> $questions
     *
     * @return array<string, mixed>
     */
    private static function doc(array $questions): array
    {
        return ['type' => 'doc', 'content' => $questions];
    }

    /**
     * @param list<string> $sittings
     * @param list<string> $imageUuids
     *
     * @return array<string, mixed>
     */
    private static function question(
        string $uid,
        string $text,
        array $sittings = [],
        array $imageUuids = [],
    ): array {
        $children = [
            ['type' => 'paragraph', 'content' => [['type' => 'text', 'text' => $text]]],
        ];
        foreach ($imageUuids as $uuid) {
            $children[] = ['type' => 'examImage', 'attrs' => ['uuid' => $uuid]];
        }

        return [
            'type' => 'examQuestion',
            'attrs' => ['id' => $uid, 'sittings' => $sittings],
            'content' => $children,
        ];
    }

    public function testRequiresAuthentication(): void
    {
        self::enableFeature(Feature::EXAM_RECONSTRUCTIONS);
        $course = CourseFactory::createOne();

        $this->browser()
            ->get('/api/courses/' . $course->getId() . '/exams/bundle')
            ->assertStatus(401);
    }

    public function testReturnsNotFoundWhenFeatureIsDisabled(): void
    {
        $course = CourseFactory::createOne();

        $this->get('/api/courses/' . $course->getId() . '/exams/bundle')
            ->assertStatus(404)
            ->assertJsonMatches('title', 'Not Found')
            ->assertJsonMatches('detail', 'Exam reconstructions are not enabled.');
    }

    public function testReturnsNotFoundForUnknownCourse(): void
    {
        self::enableFeature(Feature::EXAM_RECONSTRUCTIONS);

        $this->get('/api/courses/999999/exams/bundle')
            ->assertStatus(404)
            ->assertJsonMatches('title', 'Not Found');
    }

    public function testEmptyCourseReturnsEmptyExamsAndJsonObjectForImages(): void
    {
        self::enableFeature(Feature::EXAM_RECONSTRUCTIONS);
        $course = CourseFactory::createOne();

        $browser = $this->get('/api/courses/' . $course->getId() . '/exams/bundle')
            ->assertStatus(200)
            ->assertHeaderContains('Cache-Control', 'no-store')
            ->assertHeaderContains('Cache-Control', 'private');

        $raw = $browser->client()->getInternalResponse()->getContent();
        $this->assertSame('{"exams":[],"images":{}}', $raw);
    }

    public function testFullCourseBundleReturnsSortedExamsContentCopiedFromAndVisibleImages(): void
    {
        self::enableFeature(Feature::EXAM_RECONSTRUCTIONS);
        $course = CourseFactory::createOne();
        $otherCourse = CourseFactory::createOne();

        // Create out of chronological order to prove sorting.
        $oldJune = ExamFactory::createOne(
            [
                'course' => $course,
                'academicYear' => '2023 - 2024',
                'period' => ExamPeriod::JUNE,
                'editableUntil' => new DateTimeImmutable('-30 days'),
            ]
        );
        $newJan = ExamFactory::createOne(
            [
                'course' => $course,
                'academicYear' => '2024 - 2025',
                'period' => ExamPeriod::JANUARY,
                'editableUntil' => new DateTimeImmutable('-10 days'),
            ]
        );
        $newAug = ExamFactory::createOne(
            [
                'course' => $course,
                'academicYear' => '2024 - 2025',
                'period' => ExamPeriod::AUGUST,
                'editableUntil' => new DateTimeImmutable('+7 days'),
            ]
        );
        $newJune = ExamFactory::createOne(
            [
                'course' => $course,
                'academicYear' => '2024 - 2025',
                'period' => ExamPeriod::JUNE,
                'editableUntil' => new DateTimeImmutable('-1 day'),
                'copiedFrom' => $oldJune,
            ]
        );
        $oldAug = ExamFactory::createOne(
            [
                'course' => $course,
                'academicYear' => '2023 - 2024',
                'period' => ExamPeriod::AUGUST,
                'editableUntil' => new DateTimeImmutable('-20 days'),
            ]
        );
        // Exam on another course must never show up.
        $otherExam = ExamFactory::createOne(
            [
                'course' => $otherCourse,
                'academicYear' => '2024 - 2025',
                'period' => ExamPeriod::JUNE,
            ]
        );

        $activeImage = $this->createImage($newJune, 800, 600);
        $removedImage = $this->createImage($newJune, 400, 300, removed: true);
        $unreferencedImage = $this->createImage($newJune, 200, 100);
        $otherCourseImage = $this->createImage($otherExam, 320, 240);

        $newJuneContent = self::doc(
            [
                self::question(
                    'q1',
                    'Eerste vraag',
                    ['d1'],
                    [$activeImage->getUuid(), $removedImage->getUuid(), $otherCourseImage->getUuid(), 'not-a-uuid']
                ),
                self::question('q2', 'Tweede vraag', ['d1', 'd2']),
            ]
        );
        $this->storeDocument(
            $newJune->getDocumentName(),
            $newJuneContent,
            ['sittings' => [['id' => 'd1', 'label' => 'ma 16 jun'], ['id' => 'd2', 'label' => 'di 17 jun']]]
        );
        $this->storeDocument(
            $newAug->getDocumentName(),
            self::doc([self::question('q3', 'Herexamen vraag')]),
            ['sittings' => []]
        );

        $data = $this->get('/api/courses/' . $course->getId() . '/exams/bundle')
            ->assertStatus(200)
            ->assertHeaderContains('Cache-Control', 'no-store')
            ->assertHeaderContains('Cache-Control', 'private')
            ->json()
            ->decoded();

        // Newest-first: 2024-2025 (august > june > january), then 2023-2024 (august > june).
        $this->assertSame(
            [$newAug->getId(), $newJune->getId(), $newJan->getId(), $oldAug->getId(), $oldJune->getId()],
            array_column($data['exams'], 'id')
        );

        // Verify editable + no copiedFrom on 2024-2025 august.
        $augRow = $data['exams'][0];
        $this->assertSame($course->getId(), $augRow['courseId']);
        $this->assertSame('2024 - 2025', $augRow['academicYear']);
        $this->assertSame('august', $augRow['period']);
        $this->assertTrue($augRow['editable']);
        $this->assertSame($newAug->getEditableUntil()->format(DATE_ATOM), $augRow['editableUntil']);
        $this->assertSame($newAug->getDocumentName(), $augRow['documentName']);
        $this->assertSame(1, $augRow['questionCount']);
        $this->assertNull($augRow['copiedFromId']);
        $this->assertNull($augRow['copiedFrom']);
        $this->assertSame([], $augRow['sittings']);

        // Verify locked + copiedFrom + content + sittings on 2024-2025 june.
        $juneRow = $data['exams'][1];
        $this->assertFalse($juneRow['editable']);
        $this->assertSame(2, $juneRow['questionCount']);
        $this->assertSame($oldJune->getId(), $juneRow['copiedFromId']);
        $this->assertSame(
            [
                'id' => $oldJune->getId(),
                'academicYear' => '2023 - 2024',
                'period' => 'june',
            ],
            $juneRow['copiedFrom']
        );
        $this->assertSame($newJuneContent, $juneRow['content']);
        $this->assertSame(
            [['id' => 'd1', 'label' => 'ma 16 jun'], ['id' => 'd2', 'label' => 'di 17 jun']],
            $juneRow['sittings']
        );

        // Exam without a stored CollabDocument has null content, empty sittings, 0 questions.
        $janRow = $data['exams'][2];
        $this->assertSame(0, $janRow['questionCount']);
        $this->assertNull($janRow['content']);
        $this->assertSame([], $janRow['sittings']);

        // Verify images: active + removed exposed; unreferenced + other course excluded.
        $images = $data['images'];
        $this->assertArrayHasKey($activeImage->getUuid(), $images);
        $this->assertStringStartsWith(
            '/files/exam-images/' . $activeImage->getUuid() . '.png?',
            $images[$activeImage->getUuid()]['url']
        );
        $this->assertSame(800, $images[$activeImage->getUuid()]['width']);
        $this->assertSame(600, $images[$activeImage->getUuid()]['height']);

        $this->assertSame(['removed' => true], $images[$removedImage->getUuid()]);
        $this->assertArrayNotHasKey($unreferencedImage->getUuid(), $images);
        $this->assertArrayNotHasKey($otherCourseImage->getUuid(), $images);
    }

    public function testIdsQueryParamFiltersExamsAndIgnoresForeignOrInvalidIds(): void
    {
        self::enableFeature(Feature::EXAM_RECONSTRUCTIONS);
        $course = CourseFactory::createOne();
        $otherCourse = CourseFactory::createOne();

        $examJan = ExamFactory::createOne(
            ['course' => $course, 'academicYear' => '2024 - 2025', 'period' => ExamPeriod::JANUARY]
        );
        $examJune = ExamFactory::createOne(
            ['course' => $course, 'academicYear' => '2024 - 2025', 'period' => ExamPeriod::JUNE]
        );
        $examAug = ExamFactory::createOne(
            ['course' => $course, 'academicYear' => '2024 - 2025', 'period' => ExamPeriod::AUGUST]
        );
        $foreignExam = ExamFactory::createOne(
            ['course' => $otherCourse, 'academicYear' => '2024 - 2025', 'period' => ExamPeriod::JUNE]
        );

        $janImage = $this->createImage($examJan, 100, 100);
        $juneImage = $this->createImage($examJune, 200, 200);
        $this->storeDocument(
            $examJan->getDocumentName(),
            self::doc([self::question('q1', 'Jan', [], [$janImage->getUuid()])])
        );
        $this->storeDocument(
            $examJune->getDocumentName(),
            self::doc([self::question('q2', 'June', [], [$juneImage->getUuid()])])
        );

        $idsParam = implode(
            ',',
            [
                'not-a-number',
                '-5',
                '0',
                '99999999999999',
                (string) $examJan->getId(),
                (string) $foreignExam->getId(),
                (string) $examAug->getId(),
                (string) $examJan->getId(),
            ]
        );

        $data = $this->get('/api/courses/' . $course->getId() . '/exams/bundle?ids=' . urlencode($idsParam))
            ->assertStatus(200)
            ->json()
            ->decoded();

        // Only requested exams of this course, still newest-first; foreign exam never leaked.
        $this->assertSame([$examAug->getId(), $examJan->getId()], array_column($data['exams'], 'id'));
        // Only images referenced by the filtered exams are signed.
        $this->assertArrayHasKey($janImage->getUuid(), $data['images']);
        $this->assertArrayNotHasKey($juneImage->getUuid(), $data['images']);

        // When ids contains only foreign or invalid tokens, or is empty, returns empty bundle (never all exams).
        foreach ([$foreignExam->getId() . ',invalid', '', 'abc'] as $emptyIds) {
            $empty = $this->get(
                '/api/courses/' . $course->getId() . '/exams/bundle?ids=' . urlencode($emptyIds)
            )
                ->assertStatus(200);
            $this->assertSame('{"exams":[],"images":{}}', $empty->client()->getInternalResponse()->getContent());
        }

        // Non-scalar ?ids[]=... is handled safely without throwing.
        $nonScalar = $this->get('/api/courses/' . $course->getId() . '/exams/bundle?ids[]=' . $examJan->getId())
            ->assertStatus(200);
        $this->assertSame('{"exams":[],"images":{}}', $nonScalar->client()->getInternalResponse()->getContent());
    }

    public function testCourseDetailExposesExamCountOnRelatedCourses(): void
    {
        $old = CourseFactory::createOne();
        $new = CourseFactory::createOne();
        $identical = CourseFactory::createOne();
        $emptyOld = CourseFactory::createOne();
        $course = CourseFactory::createOne();

        $course->addOldCourse($old);
        $course->addOldCourse($emptyOld);
        $course->addNewCourse($new);
        $course->addIdenticalCourse($identical);
        save($course);

        ExamFactory::createOne(['course' => $old, 'academicYear' => '2023 - 2024', 'period' => ExamPeriod::JANUARY]);
        ExamFactory::createOne(['course' => $old, 'academicYear' => '2023 - 2024', 'period' => ExamPeriod::JUNE]);
        ExamFactory::createOne(['course' => $new, 'academicYear' => '2024 - 2025', 'period' => ExamPeriod::JUNE]);
        ExamFactory::createOne(
            ['course' => $identical, 'academicYear' => '2024 - 2025', 'period' => ExamPeriod::JANUARY]
        );
        ExamFactory::createOne(
            ['course' => $identical, 'academicYear' => '2024 - 2025', 'period' => ExamPeriod::JUNE]
        );
        ExamFactory::createOne(
            ['course' => $identical, 'academicYear' => '2024 - 2025', 'period' => ExamPeriod::AUGUST]
        );

        $json = $this->get('/api/courses/' . $course->getId())
            ->assertStatus(200)
            ->json()
            ->decoded();

        $this->assertArrayNotHasKey('examCount', $json);

        $oldCounts = [];
        foreach ($json['oldCourses'] as $related) {
            $oldCounts[$related['@id']] = $related['examCount'];
        }
        $this->assertSame(2, $oldCounts['/api/courses/' . $old->getId()]);
        $this->assertSame(0, $oldCounts['/api/courses/' . $emptyOld->getId()]);
        $this->assertSame(1, $json['newCourses'][0]['examCount']);
        $this->assertSame(3, $json['identicalCourses'][0]['examCount']);
    }
}
