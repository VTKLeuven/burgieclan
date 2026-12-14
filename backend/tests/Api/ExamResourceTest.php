<?php

namespace App\Tests\Api;

use App\Constants\ExamPeriod;
use App\Constants\Feature;
use App\Entity\CollabDocument;
use App\Entity\CollabDocumentRevision;
use App\Entity\Course;
use App\Entity\Exam;
use App\Entity\User;
use App\Factory\CourseFactory;
use App\Factory\ExamFactory;
use App\Factory\UserFactory;
use App\Repository\CollabDocumentRepository;
use App\Repository\CollabDocumentRevisionRepository;
use App\Repository\ExamRepository;
use App\Service\Collab\CollabRequestSignature;
use App\Service\Collab\CollabServerClient;
use App\Validator\NewExam;
use DateTimeImmutable;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Component\HttpClient\MockHttpClient;
use Symfony\Component\HttpClient\Response\MockResponse;
use Zenstruck\Browser\KernelBrowser;

class ExamResourceTest extends ApiTestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        // Off by default; FeatureFlagTest covers the switched-off side.
        self::enableFeature(Feature::EXAM_RECONSTRUCTIONS);
    }

    private const QUESTIONS = [
        'type' => 'doc',
        'content' => [
            ['type' => 'examQuestion', 'attrs' => ['id' => 'q1', 'sittings' => ['d1']], 'content' => [
                ['type' => 'paragraph', 'content' => [['type' => 'text', 'text' => 'Bewijs de stelling van Rolle.']]],
            ]],
            ['type' => 'examQuestion', 'attrs' => ['id' => 'q2', 'sittings' => []], 'content' => [
                ['type' => 'paragraph', 'content' => [['type' => 'text', 'text' => 'Leid af.']]],
            ]],
        ],
    ];

    /** Current exam academic year (rolls over on 1 October); January is always started. */
    private static function currentYear(): string
    {
        return ExamPeriod::currentAcademicYear();
    }

    /** An academic year relative to ExamPeriod::currentAcademicYear(). */
    private static function offsetYear(int $delta): string
    {
        $startYear = ExamPeriod::secondCalendarYear(self::currentYear()) - 1 + $delta;

        return sprintf('%d - %d', $startYear, $startYear + 1);
    }

    /** Previous exam academic year: always started, allowed only for moderators to backfill. */
    private static function lastYear(): string
    {
        return self::offsetYear(-1);
    }

    private static function nextYear(): string
    {
        return self::offsetYear(1);
    }

    /**
     * @param array<string, mixed> $json
     */
    private function start(array $json): KernelBrowser
    {
        return $this->startWith($this->browser(), $json);
    }

    /**
     * @param array<string, mixed> $json
     */
    private function startWith(KernelBrowser $browser, array $json, ?string $token = null): KernelBrowser
    {
        return $browser->post(
            '/api/exams',
            [
            'headers' => [
                'Authorization' => 'Bearer ' . ($token ?? $this->token),
                'Content-Type' => 'application/ld+json',
            ],
            'json' => $json,
            ]
        );
    }

    private function get(string $url): KernelBrowser
    {
        return $this->browser()->get($url, ['headers' => ['Authorization' => 'Bearer ' . $this->token]]);
    }

    private function storeDocument(string $name, string $state, array $content, array $fields = []): void
    {
        $document = new CollabDocument($name, $state);
        $document->setContent($content);
        $document->setFields($fields);

        $entityManager = self::getContainer()->get(EntityManagerInterface::class);
        $entityManager->persist($document);
        $entityManager->flush();
    }

    public function testRequiresLogin(): void
    {
        $this->browser()->get('/api/exams')->assertStatus(401);
    }

    public function testStartingAReconstruction(): void
    {
        $course = CourseFactory::createOne();
        $year = self::currentYear();

        $response = $this->start(
            [
            'course' => '/api/courses/' . $course->getId(),
            'academicYear' => $year,
            'period' => 'january',
            ]
        )
            ->assertStatus(201)
            ->assertJsonMatches('course."@id"', '/api/courses/' . $course->getId())
            ->assertJsonMatches('academicYear', $year)
            ->assertJsonMatches('period', 'january')
            ->assertJsonMatches('questionCount', 0)
            ->json()
            ->decoded();

        $id = (int) basename($response['@id']);
        $this->assertSame('exam-' . $id, $response['documentName']);

        $editableUntil = new DateTimeImmutable($response['editableUntil']);
        $expectedUntil = Exam::defaultEditableUntil(ExamPeriod::JANUARY, $year);
        $this->assertTrue($response['editable']);
        $this->assertLessThanOrEqual(10, abs($editableUntil->getTimestamp() - $expectedUntil->getTimestamp()));

        $exam = self::getContainer()->get(ExamRepository::class)->find($id);
        $this->assertNotNull($exam?->getCreator());
    }

    public function testRegularUsersCanOnlyStartCurrentAcademicYear(): void
    {
        $course = CourseFactory::createOne();

        foreach ([self::lastYear(), self::nextYear()] as $disallowedYear) {
            $this->start(
                [
                'course' => '/api/courses/' . $course->getId(),
                'academicYear' => $disallowedYear,
                'period' => 'january',
                ]
            )
                ->assertStatus(422)
                ->assertJsonMatches('length(violations)', 1)
                ->assertJsonMatches('violations[0].propertyPath', 'academicYear')
                ->assertJsonMatches('violations[0].code', NewExam::NOT_CURRENT_YEAR);
        }
    }

    public function testModeratorsCanBackfillPastYearsButNotFutureOrPre2000(): void
    {
        $course = CourseFactory::createOne();
        UserFactory::createOne(
            ['username' => 'mod-backfill', 'plainPassword' => 'password', 'roles' => [User::ROLE_MODERATOR]]
        );
        $moderatorToken = $this->getToken('mod-backfill', 'password');

        $this->startWith(
            $this->browser(),
            ['course' => '/api/courses/' . $course->getId(), 'academicYear' => self::lastYear(), 'period' => 'june'],
            $moderatorToken
        )
            ->assertStatus(201)
            ->assertJsonMatches('academicYear', self::lastYear())
            ->assertJsonMatches('period', 'june');

        // Future years still fail on period (not started).
        $this->startWith(
            $this->browser(),
            ['course' => '/api/courses/' . $course->getId(), 'academicYear' => self::nextYear(), 'period' => 'january'],
            $moderatorToken
        )
            ->assertStatus(422)
            ->assertJsonMatches('violations[0].propertyPath', 'period')
            ->assertJsonMatches('violations[0].code', NewExam::NOT_STARTED);

        // Pre-2000 years remain rejected even for moderators.
        $this->startWith(
            $this->browser(),
            ['course' => '/api/courses/' . $course->getId(), 'academicYear' => '1999 - 2000', 'period' => 'june'],
            $moderatorToken
        )
            ->assertStatus(422)
            ->assertJsonMatches('length(violations)', 1)
            ->assertJsonMatches('violations[0].propertyPath', 'academicYear')
            ->assertJsonMatches('violations[0].code', NewExam::TOO_OLD);
    }

    public function testThereIsOneReconstructionPerExam(): void
    {
        $course = CourseFactory::createOne();
        $json = [
            'course' => '/api/courses/' . $course->getId(),
            'academicYear' => self::currentYear(),
            'period' => 'january',
        ];

        $this->start($json)->assertStatus(201);
        $this->start($json)
            ->assertStatus(422)
            ->assertJsonMatches('violations[0].propertyPath', 'period');

        // Another period of the same year is a different exam (tested via moderator on last year
        // so both August and June are guaranteed to have started regardless of the date).
        UserFactory::createOne(
            ['username' => 'mod-periods', 'plainPassword' => 'password', 'roles' => [User::ROLE_MODERATOR]]
        );
        $moderatorToken = $this->getToken('mod-periods', 'password');
        $lastYearBase = ['course' => '/api/courses/' . $course->getId(), 'academicYear' => self::lastYear()];

        $this->startWith($this->browser(), $lastYearBase + ['period' => 'august'], $moderatorToken)->assertStatus(201);
        $this->startWith($this->browser(), $lastYearBase + ['period' => 'june'], $moderatorToken)->assertStatus(201);
    }

    public function testMalformedRequestsAreRejected(): void
    {
        $course = CourseFactory::createOne();
        $iri = '/api/courses/' . $course->getId();

        $this->start(['course' => $iri, 'academicYear' => self::currentYear(), 'period' => 'march'])->assertStatus(422);
        $this->start(['course' => $iri, 'academicYear' => '2024-2025', 'period' => 'january'])->assertStatus(422);
        $this->start(['academicYear' => self::currentYear(), 'period' => 'january'])->assertStatus(422);
        $this->start(['course' => [], 'academicYear' => self::currentYear(), 'period' => 'january'])->assertStatus(422);
        $this->start(
            ['course' => $iri, 'academicYear' => self::currentYear(), 'period' => 'january', 'copiedFrom' => []]
        )->assertStatus(422);
    }

    public function testAnAcademicYearSpansConsecutiveYears(): void
    {
        $course = CourseFactory::createOne();
        $json = ['course' => '/api/courses/' . $course->getId(), 'academicYear' => '2023 - 2025', 'period' => 'june'];

        $this->start($json)
            ->assertStatus(422)
            ->assertJsonMatches('length(violations)', 1)
            ->assertJsonMatches('violations[0].propertyPath', 'academicYear');
    }

    public function testStartingIsLimitedPerUserExceptForModerators(): void
    {
        $exams = [];
        foreach (CourseFactory::createMany(6) as $course) {
            $exams[] = [
                'course' => '/api/courses/' . $course->getId(),
                'academicYear' => self::currentYear(),
                'period' => ExamPeriod::JANUARY->value,
            ];
        }

        UserFactory::createOne(
            ['username' => 'mona', 'plainPassword' => 'password', 'roles' => [User::ROLE_MODERATOR]]
        );
        $moderatorToken = $this->getToken('mona', 'password');

        // One kernel for every request: the test environment counts in memory (services.yaml),
        // and browser() would start each request on a fresh one.
        $browser = $this->browser();
        $browser->client()->disableReboot();

        // A refused attempt does not count.
        $this->startWith($browser, ['period' => 'march'] + $exams[0])->assertStatus(422);
        foreach (array_slice($exams, 0, 5) as $json) {
            $this->startWith($browser, $json)->assertStatus(201);
        }

        $response = $this->startWith($browser, $exams[5])->assertStatus(429)->client()->getResponse();
        $this->assertGreaterThan(0, (int) $response->headers->get('Retry-After'));

        $this->startWith($browser, $exams[5], $moderatorToken)->assertStatus(201);
    }

    public function testListingTheReconstructionsOfACourse(): void
    {
        $course = CourseFactory::createOne();
        $other = CourseFactory::createOne();
        ExamFactory::createOne(['course' => $course, 'period' => ExamPeriod::JANUARY]);
        ExamFactory::createOne(['course' => $course, 'period' => ExamPeriod::JUNE]);
        ExamFactory::createOne(['course' => $other]);

        $this->get('/api/exams?course=/api/courses/' . $course->getId())
            ->assertStatus(200)
            ->assertJsonMatches('"hydra:totalItems"', 2)
            ->assertJsonMatches('"hydra:member"[0].content', null);
    }

    public function testAnExamShowsItsStoredQuestionsAndDays(): void
    {
        $exam = ExamFactory::createOne();
        $this->storeDocument(
            $exam->getDocumentName(),
            "\x01\x02",
            self::QUESTIONS,
            [
            'sittings' => [['id' => 'd1', 'label' => 'ma 20 jan'], ['id' => 'd2', 'label' => 'di 21 jan']],
            ]
        );

        $response = $this->get('/api/exams/' . $exam->getId())
            ->assertStatus(200)
            ->assertJsonMatches('questionCount', 2)
            ->assertJsonMatches('sittings[1].label', 'di 21 jan')
            ->assertJsonMatches('content.content[0].attrs.sittings[0]', 'd1')
            ->json()
            ->decoded();

        $this->assertArrayNotHasKey('creator', $response);
    }

    public function testALockedExamSaysSo(): void
    {
        $exam = ExamFactory::createOne(['editableUntil' => new DateTimeImmutable('-1 minute')]);

        $this->get('/api/exams/' . $exam->getId())
            ->assertStatus(200)
            ->assertJsonMatches('editable', false);
    }

    public function testStartingAsACopyLeavesTheOtherExamsDaysBehind(): void
    {
        $course = CourseFactory::createOne();
        $january = ExamFactory::createOne(['course' => $course, 'academicYear' => self::lastYear()]);
        $days = ['sittings' => [['id' => 'd1', 'label' => 'ma 20 jan']]];
        $this->storeDocument($january->getDocumentName(), "yjs\x00state", self::QUESTIONS, $days);

        // What the collab server builds: the same questions, no days on them or next to them.
        $withoutDays = self::QUESTIONS;
        $withoutDays['content'][0]['attrs'] = ['id' => 'q1'];
        $withoutDays['content'][1]['attrs'] = ['id' => 'q2'];
        $asked = [];
        $browser = $this->browser();
        $browser->client()->disableReboot();
        $mock = new MockHttpClient(
            function (string $method, string $url, array $options) use (&$asked, $withoutDays): MockResponse {
                $asked[] = ['url' => $url, 'body' => json_decode((string) ($options['body'] ?? ''), true)];

                return new MockResponse(
                    (string) json_encode(
                        [
                            'state' => base64_encode('fresh state'),
                            'content' => $withoutDays,
                            'fields' => ['sittings' => []],
                        ]
                    )
                );
            }
        );
        $signature = self::getContainer()->get(CollabRequestSignature::class);
        $collab = new CollabServerClient($mock, $signature, 'http://collab.test');
        self::getContainer()->set(CollabServerClient::class, $collab);

        $response = $this->startWith(
            $browser,
            [
            'course' => '/api/courses/' . $course->getId(),
            'academicYear' => self::currentYear(),
            'period' => 'january',
            'copiedFrom' => '/api/exams/' . $january->getId(),
            ]
        )
            ->assertStatus(201)
            ->assertJsonMatches('questionCount', 2)
            ->json()
            ->decoded();

        $this->assertCount(1, $asked);
        $copyUrl = 'http://collab.test/internal/documents/' . $response['documentName'] . '/copy';
        $this->assertSame($copyUrl, $asked[0]['url']);
        $this->assertSame(base64_encode("yjs\x00state"), $asked[0]['body']['state']);

        $documents = self::getContainer()->get(CollabDocumentRepository::class);
        $copy = $documents->findOneByName($response['documentName']);
        $this->assertSame('fresh state', $copy?->getState());
        $this->assertSame($withoutDays, $copy->getContent());
        $this->assertSame(['sittings' => []], $copy->getFields());
        // The exam it was copied from keeps its days.
        $this->assertSame($days, $documents->findOneByName($january->getDocumentName())?->getFields());
    }

    public function testACopyIsExactWhenTheCollabServerCannotBuildIt(): void
    {
        // Nothing listens at COLLAB_INTERNAL_URL in tests (phpunit.xml.dist).
        $course = CourseFactory::createOne();
        $january = ExamFactory::createOne(['course' => $course, 'academicYear' => self::lastYear()]);
        $this->storeDocument($january->getDocumentName(), "yjs\x00state", self::QUESTIONS, ['sittings' => []]);

        $response = $this->start(
            [
            'course' => '/api/courses/' . $course->getId(),
            'academicYear' => self::currentYear(),
            'period' => 'january',
            'copiedFrom' => '/api/exams/' . $january->getId(),
            ]
        )
            ->assertStatus(201)
            ->assertJsonMatches('copiedFrom."@id"', '/api/exams/' . $january->getId())
            ->assertJsonMatches('questionCount', 2)
            ->json()
            ->decoded();

        $copy = self::getContainer()->get(CollabDocumentRepository::class)->findOneByName($response['documentName']);
        $this->assertSame("yjs\x00state", $copy?->getState());
        $this->assertSame(self::QUESTIONS, $copy->getContent());

        $this->get($response['@id'])
            ->assertStatus(200)
            ->assertJsonMatches('copiedFromSummary.id', $january->getId())
            ->assertJsonMatches('copiedFromSummary.academicYear', self::lastYear())
            ->assertJsonMatches('copiedFromSummary.period', ExamPeriod::JANUARY->value);
    }

    public function testCopyingAnExamThatIsStillEmptyStartsEmpty(): void
    {
        $course = CourseFactory::createOne();
        $january = ExamFactory::createOne(['course' => $course, 'academicYear' => self::lastYear()]);

        $this->start(
            [
            'course' => '/api/courses/' . $course->getId(),
            'academicYear' => self::currentYear(),
            'period' => 'january',
            'copiedFrom' => '/api/exams/' . $january->getId(),
            ]
        )
            ->assertStatus(201)
            ->assertJsonMatches('questionCount', 0);
    }

    public function testOnlyAnExamOfTheSameCourseCanBeCopied(): void
    {
        $other = ExamFactory::createOne();
        $course = CourseFactory::createOne();

        $this->start(
            [
            'course' => '/api/courses/' . $course->getId(),
            'academicYear' => self::currentYear(),
            'period' => 'january',
            'copiedFrom' => '/api/exams/' . $other->getId(),
            ]
        )
            ->assertStatus(422)
            ->assertJsonMatches('violations[0].propertyPath', 'copiedFrom');
    }

    public function testDeletingAnExamDeletesItsDocument(): void
    {
        $exam = ExamFactory::createOne();
        $name = $exam->getDocumentName();
        $this->storeDocument($name, "\x01", self::QUESTIONS);

        $entityManager = self::getContainer()->get(EntityManagerInterface::class);
        $entityManager->remove($entityManager->find(Exam::class, $exam->getId()));
        $entityManager->flush();

        $this->assertNull(self::getContainer()->get(CollabDocumentRepository::class)->findOneByName($name));
    }

    public function testDeletingACourseDeletesItsExamsDocumentsAndRevisions(): void
    {
        $course = CourseFactory::createOne();
        $january = ExamFactory::createOne(['course' => $course, 'period' => ExamPeriod::JANUARY]);
        $june = ExamFactory::createOne(['course' => $course, 'period' => ExamPeriod::JUNE]);
        $otherExam = ExamFactory::createOne();

        $entityManager = self::getContainer()->get(EntityManagerInterface::class);
        foreach ([$january, $june, $otherExam] as $exam) {
            $document = new CollabDocument($exam->getDocumentName(), "\x01");
            $document->setContent(self::QUESTIONS);
            $entityManager->persist($document);
            $entityManager->persist(new CollabDocumentRevision($document, []));
        }
        $entityManager->flush();

        $januaryName = $january->getDocumentName();
        $juneName = $june->getDocumentName();
        $otherName = $otherExam->getDocumentName();

        $entityManager->remove($entityManager->find(Course::class, $course->getId()));
        $entityManager->flush();
        $entityManager->clear();

        $documents = self::getContainer()->get(CollabDocumentRepository::class);
        $revisions = self::getContainer()->get(CollabDocumentRevisionRepository::class);

        $this->assertNull($documents->findOneByName($januaryName));
        $this->assertNull($documents->findOneByName($juneName));

        $otherDocument = $documents->findOneByName($otherName);
        $this->assertNotNull($otherDocument);
        $this->assertCount(1, $revisions->findForDocument($otherDocument));
        $this->assertSame(1, $revisions->count([]));
    }
}
