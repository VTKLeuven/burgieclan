<?php

namespace App\Tests\Api;

use PHPUnit\Framework\Attributes\DataProvider;
use App\Constants\ExamPeriod;
use App\Constants\Feature;
use App\Entity\Exam;
use App\Factory\CourseFactory;
use App\Factory\DocumentFactory;
use App\Factory\ExamFactory;
use App\Factory\ModuleFactory;
use App\Factory\ProgramFactory;
use App\Service\Collab\CollabDocumentStore;

class SearchResourceTest extends ApiTestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        // Off by default; FeatureFlagTest covers the switched-off side.
        self::enableFeature(Feature::EXAM_RECONSTRUCTIONS);
    }

    public function testSearch(): void
    {
        CourseFactory::createMany(5);
        $course = CourseFactory::createOne(
            [
                'name' => 'CoursewitUniqueName1',
            ]
        );
        ModuleFactory::createMany(5);
        $module = ModuleFactory::createOne(
            [
                'name' => 'ModulewitUniqueName1',
            ]
        );
        ProgramFactory::createMany(5);
        $program = ProgramFactory::createOne(
            [
                'name' => 'ProgramwitUniqueName1',
            ]
        );
        DocumentFactory::createMany(5);
        $document = DocumentFactory::createOne(
            [
                'name' => 'DocumentwitUniqueName1',
                'under_review' => false,
            ]
        );

        $json = $this->browser()
            ->get('/api/search?searchText=rsewitUnique')
            ->assertStatus(401)
            ->get(
                '/api/search?searchText=rsewitUnique',
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertStatus(200)
            ->assertJson()
            ->json();

        $decoded_json = $json->decoded();
        $this->assertSame(
            array_keys($decoded_json),
            [
                '@context',
                '@id',
                '@type',
                'courses',
                'modules',
                'programs',
                'documents',
                'examQuestions',
            ]
        );
        $courses = $decoded_json['courses'];
        $this->assertSame(1, count($courses));
        $this->assertSame('/api/courses/' . $course->getId(), $courses[0]['@id']);

        $json = $this->browser()
            ->get('/api/search?searchText=ulewitUniqueNa')
            ->assertStatus(401)
            ->get(
                '/api/search?searchText=ulewitUniqueName1',
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertStatus(200)
            ->assertJson()
            ->json();

        $decoded_json = $json->decoded();
        $this->assertSame(
            array_keys($decoded_json),
            [
                '@context',
                '@id',
                '@type',
                'courses',
                'modules',
                'programs',
                'documents',
                'examQuestions',
            ]
        );
        $modules = $decoded_json['modules'];
        $this->assertSame(1, count($modules));
        $this->assertSame('/api/modules/' . $module->getId(), $modules[0]['@id']);

        $json = $this->browser()
            ->get('/api/search?searchText=gramwitUniqueNa')
            ->assertStatus(401)
            ->get(
                '/api/search?searchText=gramwitUniqueNa',
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertStatus(200)
            ->assertJson()
            ->json();

        $decoded_json = $json->decoded();
        $this->assertSame(
            array_keys($decoded_json),
            [
                '@context',
                '@id',
                '@type',
                'courses',
                'modules',
                'programs',
                'documents',
                'examQuestions',
            ]
        );
        $programs = $decoded_json['programs'];
        $this->assertSame(1, count($programs));
        $this->assertSame('/api/programs/' . $program->getId(), $programs[0]['@id']);

        $json = $this->browser()
            ->get('/api/search?searchText=umentwitUniqueN')
            ->assertStatus(401)
            ->get(
                '/api/search?searchText=umentwitUniqueN',
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertStatus(200)
            ->assertJson()
            ->json();

        $decoded_json = $json->decoded();
        $this->assertSame(
            array_keys($decoded_json),
            [
                '@context',
                '@id',
                '@type',
                'courses',
                'modules',
                'programs',
                'documents',
                'examQuestions',
            ]
        );
        $documents = $decoded_json['documents'];
        $this->assertSame(1, count($documents));
        $this->assertSame('/api/documents/' . $document->getId(), $documents[0]['@id']);

        $json = $this->browser()
            ->get('/api/search?searchText=gwrergergherg')
            ->assertStatus(401)
            ->get(
                '/api/search?searchText=gwrergergherg',
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertStatus(200)
            ->assertJson()
            ->json();

        $decoded_json = $json->decoded();
        $this->assertSame(
            array_keys($decoded_json),
            [
                '@context',
                '@id',
                '@type',
                'courses',
                'modules',
                'programs',
                'documents',
                'examQuestions',
            ]
        );
        $courses = $decoded_json['courses'];
        $modules = $decoded_json['modules'];
        $programs = $decoded_json['programs'];
        $documents = $decoded_json['documents'];
        $this->assertSame(0, count($courses));
        $this->assertSame(0, count($modules));
        $this->assertSame(0, count($programs));
        $this->assertSame(0, count($documents));
    }

    public function testSearchIsCaseInsensitive(): void
    {
        // Regression: on PostgreSQL a plain LIKE is case-sensitive, so a lowercase query used to
        // miss differently-cased names. Searching "zzq..." (lowercase) must find "ZZQ..." (mixed).
        $program = ProgramFactory::createOne(['name' => 'ZZQUniqueProgramName']);
        $course = CourseFactory::createOne(['name' => 'ZZQUniqueCourseName', 'code' => 'H0R12A']);

        $decoded_json = $this->browser()
            ->get(
                '/api/search?searchText=zzquniqueprogram',
                ['headers' => ['Authorization' => 'Bearer ' . $this->token]]
            )
            ->assertStatus(200)
            ->assertJson()
            ->json()
            ->decoded();

        $this->assertSame(1, count($decoded_json['programs']));
        $this->assertSame('/api/programs/' . $program->getId(), $decoded_json['programs'][0]['@id']);

        // A lowercase query matching the (uppercase) course code must also hit case-insensitively.
        $decoded_json = $this->browser()
            ->get(
                '/api/search?searchText=h0r12a',
                ['headers' => ['Authorization' => 'Bearer ' . $this->token]]
            )
            ->assertStatus(200)
            ->assertJson()
            ->json()
            ->decoded();

        $this->assertSame(1, count($decoded_json['courses']));
        $this->assertSame('/api/courses/' . $course->getId(), $decoded_json['courses'][0]['@id']);
    }

    public function testAllSearchTermsMustMatch(): void
    {
        $course = CourseFactory::createOne(
            [
                'name' => 'Energieconversiemachines en -systemen',
                'nameNl' => 'Energieconversiemachines en -systemen',
                'nameEn' => 'Energy conversion machines and systems',
                'language' => 'nl',
                'code' => 'H01N2A',
            ]
        );
        CourseFactory::createOne(['name' => 'Algemene natuurkunde en toepassingen']);

        $decodedJson = $this->browser()
            ->get(
                '/api/search?searchText=Energieconversiemachines%20en%20-systemen',
                ['headers' => ['Authorization' => 'Bearer ' . $this->token]]
            )
            ->assertStatus(200)
            ->assertJson()
            ->json()
            ->decoded();

        $this->assertCount(1, $decodedJson['courses']);
        $this->assertSame('/api/courses/' . $course->getId(), $decodedJson['courses'][0]['@id']);

        // The upload selector calls this same endpoint with partial input. Keep the concrete
        // regression from the UI: "energiecon" must find the Dutch course title.
        $decodedJson = $this->browser()
            ->get(
                '/api/search?searchText=energiecon',
                ['headers' => ['Authorization' => 'Bearer ' . $this->token]]
            )
            ->assertStatus(200)
            ->assertJson()
            ->json()
            ->decoded();

        $this->assertCount(1, $decodedJson['courses']);
        $this->assertSame('/api/courses/' . $course->getId(), $decodedJson['courses'][0]['@id']);
    }

    /**
     * A course is found under its own teaching-language title, its code, and its translated title,
     * with hits on the course's own title or code ranked ahead of translated-title-only hits.
     */
    public function testCoursesMatchTranslatedTitlesWithOwnLanguagePriority(): void
    {
        $dutchCourse = CourseFactory::createOne(
            [
                'name' => 'Bedrijfskunde en ondernemen',
                'nameNl' => 'Bedrijfskunde en ondernemen',
                'nameEn' => 'Business Administration and Entrepreneurship',
                'language' => 'nl',
                'code' => 'H0R18A',
            ]
        );
        // Alphabetically after "Bedrijfskunde en ondernemen", so it only ranks first when
        // own-language matches take priority over translated-title matches.
        $englishCourse = CourseFactory::createOne(
            [
                'name' => 'Business Administration',
                'nameNl' => 'Bedrijfsbeheer',
                'nameEn' => 'Business Administration',
                'language' => 'en',
                'code' => 'H0R19A',
            ]
        );

        $search = fn (string $text): array => $this->browser()
            ->get(
                '/api/search?searchText=' . rawurlencode($text),
                ['headers' => ['Authorization' => 'Bearer ' . $this->token]]
            )
            ->assertStatus(200)
            ->json()
            ->decoded()['courses'];

        $this->assertSame('/api/courses/' . $dutchCourse->getId(), $search('bedrijfskunde')[0]['@id']);
        $this->assertSame('/api/courses/' . $dutchCourse->getId(), $search('h0r18a')[0]['@id']);

        // Translated Dutch title finds the English-taught course.
        $dutchTranslationHits = $search('bedrijfsbeheer');
        $this->assertCount(1, $dutchTranslationHits);
        $this->assertSame('/api/courses/' . $englishCourse->getId(), $dutchTranslationHits[0]['@id']);

        // Both courses match "business administration", but the English course whose own title
        // matches must rank ahead of the Dutch course that only matches via nameEn.
        $bilingualHits = $search('business administration');
        $this->assertCount(2, $bilingualHits);
        $this->assertSame('/api/courses/' . $englishCourse->getId(), $bilingualHits[0]['@id']);
        $this->assertSame('/api/courses/' . $dutchCourse->getId(), $bilingualHits[1]['@id']);
    }

    /**
     * What someone is typing comes first, not what comes first in the alphabet.
     *
     * @param list<string> $courses  names, in the catalogue
     * @param list<string> $expected names, in this order
     */
    #[DataProvider('courseRankings')]
    public function testTheBestCourseMatchComesFirst(string $query, array $courses, array $expected): void
    {
        foreach ($courses as $index => $name) {
            CourseFactory::createOne(
                ['name' => $name, 'nameNl' => null, 'nameEn' => null, 'code' => sprintf('X%02dZ', $index)]
            );
        }

        $found = $this->browser()
            ->get(
                '/api/search?searchText=' . rawurlencode($query),
                ['headers' => ['Authorization' => 'Bearer ' . $this->token]]
            )
            ->assertStatus(200)
            ->json()
            ->decoded()['courses'];

        $this->assertSame($expected, array_column($found, 'name'));
    }

    /** @return iterable<string, array{string, list<string>, list<string>}> */
    public static function courseRankings(): iterable
    {
        yield 'the title that starts with it' => [
            'mechanical dr',
            [
                'Bedrijfsstage: Werktuigkunde / Industrial Internship: Mechanical Engineering, Drives',
                'Dredging Technology for Mechanical Engineers',
                'Mechanical Drive Systems',
                'Continuum Modelling of the Mechanical Response of Materials',
            ],
            [
                'Mechanical Drive Systems',
                'Bedrijfsstage: Werktuigkunde / Industrial Internship: Mechanical Engineering, Drives',
                'Dredging Technology for Mechanical Engineers',
            ],
        ];
        yield 'a single letter counts, at the start of a word' => [
            'numerical m',
            ['Numerical Linear Algebra', 'Numerical Modelling in Biomedical Engineering', 'Numerical Methods in Energy Sciences'],
            ['Numerical Methods in Energy Sciences', 'Numerical Modelling in Biomedical Engineering'],
        ];
        yield 'a word at the start before one further on' => [
            'nucl',
            ['Introductory Nuclear Physics', 'Nuclear Energy', 'Thermonuclear Fusion'],
            ['Nuclear Energy', 'Introductory Nuclear Physics', 'Thermonuclear Fusion'],
        ];
        yield 'words next to each other before words apart' => [
            'power s',
            ['Design and Management of Electric Power Systems', 'Power Electronics', 'Power Electronics for Solar', 'Power Systems', 'Power System Calculations'],
            ['Power System Calculations', 'Power Systems', 'Design and Management of Electric Power Systems', 'Power Electronics for Solar'],
        ];
        yield 'ranked before the list is cut off' => [
            'systems',
            [...array_map(static fn (int $i): string => sprintf('Advanced Systems %02d', $i), range(1, 25)), 'Systems Theory'],
            ['Systems Theory', ...array_map(static fn (int $i): string => sprintf('Advanced Systems %02d', $i), range(1, 19))],
        ];
        yield 'a percent sign is only itself' => ['100%', ['100% Energy', '1000 Watt'], ['100% Energy']];
    }

    /**
     * Stores the exam's document as the collab server would, with one question per uid => text.
     *
     * @param array<string, string> $questions
     */
    private static function storeQuestions(Exam $exam, array $questions): void
    {
        $content = ['type' => 'doc', 'content' => []];
        foreach ($questions as $uid => $text) {
            $content['content'][] = [
                'type' => 'examQuestion',
                'attrs' => ['id' => $uid],
                'content' => [['type' => 'paragraph', 'content' => [['type' => 'text', 'text' => $text]]]],
            ];
        }
        self::getContainer()->get(CollabDocumentStore::class)
            ->store($exam->getDocumentName(), 'state', $content, null, []);
    }

    /**
     * @return list<array<string, mixed>>
     */
    private function searchExamQuestions(string $text): array
    {
        return $this->browser()
            ->get(
                '/api/search?searchText=' . rawurlencode($text),
                ['headers' => ['Authorization' => 'Bearer ' . $this->token]]
            )
            ->assertStatus(200)
            ->json()
            ->decoded()['examQuestions'];
    }

    public function testSearchFindsExamQuestions(): void
    {
        $analysis = CourseFactory::createOne(
            ['name' => 'Analyse I', 'nameNl' => 'Analyse I', 'nameEn' => 'Analysis I', 'code' => 'H01A0B']
        );
        $chemistry = CourseFactory::createOne(['name' => 'Algemene chemie', 'code' => 'H01C0A']);
        $exam = ExamFactory::createOne(['course' => $analysis]);
        self::storeQuestions(
            $exam,
            ['q1' => 'Bewijs de stelling van Rolle met een tekening.', 'q2' => 'Bereken de limiet.']
        );
        $otherExam = ExamFactory::createOne(['course' => $chemistry]);
        self::storeQuestions($otherExam, ['c1' => 'Leg de reactie volgens Rolle uit.']);

        // A term in the question finds it in any course, case-insensitively.
        $this->assertEqualsCanonicalizing(['q1', 'c1'], array_column($this->searchExamQuestions('ROLLE'), 'uid'));

        // A term in the course narrows it down, and the hit has what the page needs to link to it.
        $hits = $this->searchExamQuestions('analyse rolle');
        $this->assertCount(1, $hits);
        $this->assertSame('q1', $hits[0]['uid']);
        $this->assertSame('Bewijs de stelling van Rolle met een tekening.', $hits[0]['snippet']);
        $this->assertSame($exam->getId(), $hits[0]['examId']);
        $this->assertSame($exam->getAcademicYear(), $hits[0]['academicYear']);
        $this->assertSame('january', $hits[0]['period']);
        $this->assertSame('/api/courses/' . $analysis->getId(), $hits[0]['course']['@id']);
        $this->assertSame('H01A0B', $hits[0]['course']['code']);

        // Searching by the course's translated title also finds its questions.
        $translatedHits = $this->searchExamQuestions('analysis rolle');
        $this->assertCount(1, $translatedHits);
        $this->assertSame('q1', $translatedHits[0]['uid']);

        // Only the course: that lists the course, not every question of it.
        $this->assertSame([], $this->searchExamQuestions('analyse'));

        // A question that was removed from the document is no longer found.
        self::storeQuestions($exam, ['q2' => 'Bereken de limiet.']);
        $this->assertSame(['c1'], array_column($this->searchExamQuestions('rolle'), 'uid'));

        // SQL LIKE wildcards are searched literally rather than matching every question.
        $this->assertSame([], $this->searchExamQuestions('%%'));
        $this->assertSame([], $this->searchExamQuestions('__'));
    }

    public function testSearchDeduplicatesCopiedQuestionsAndPreservesTheResultCap(): void
    {
        $course = CourseFactory::createOne(['name' => 'Thermodynamica', 'code' => 'H02T0A']);

        // Linear chain: Jan -> Jun -> Aug, plus a sibling branch copied directly from Jan.
        $january = ExamFactory::createOne(
            [
            'course' => $course,
            'academicYear' => '2024 - 2025',
            'period' => ExamPeriod::JANUARY,
            ]
        );
        $june = ExamFactory::createOne(
            [
            'course' => $course,
            'academicYear' => '2024 - 2025',
            'period' => ExamPeriod::JUNE,
            'copiedFrom' => $january,
            ]
        );
        $august = ExamFactory::createOne(
            [
            'course' => $course,
            'academicYear' => '2024 - 2025',
            'period' => ExamPeriod::AUGUST,
            'copiedFrom' => $june,
            ]
        );
        $sibling = ExamFactory::createOne(
            [
            'course' => $course,
            'academicYear' => '2025 - 2026',
            'period' => ExamPeriod::JANUARY,
            'copiedFrom' => $january,
            ]
        );
        // Unrelated exam of the same course (no copiedFrom) with the same uid and text.
        $independent = ExamFactory::createOne(
            [
            'course' => $course,
            'academicYear' => '2023 - 2024',
            'period' => ExamPeriod::JANUARY,
            ]
        );

        self::storeQuestions(
            $january,
            [
            'q-same' => 'Leg de Carnotcyclus volledig uit.',
            'q-edited' => 'Bereken het Carnotrendement versie een.',
            ]
        );
        self::storeQuestions(
            $june,
            [
            'q-same' => 'Leg de Carnotcyclus volledig uit.',
            'q-edited' => 'Bereken het Carnotrendement versie twee.',
            ]
        );
        self::storeQuestions(
            $august,
            [
            'q-same' => 'Leg de Carnotcyclus volledig uit.',
            'q-edited' => 'Bereken het Carnotrendement versie twee.',
            ]
        );
        self::storeQuestions(
            $sibling,
            [
            'q-same' => 'Leg de Carnotcyclus volledig uit.',
            ]
        );
        self::storeQuestions(
            $independent,
            [
            'q-same' => 'Leg de Carnotcyclus volledig uit.',
            ]
        );

        // q-same across the copiedFrom tree collapses to the newest exam ($sibling), while the
        // independent exam (outside the copy tree) stays separate.
        $sameHits = $this->searchExamQuestions('carnotcyclus');
        $this->assertSame([$sibling->getId(), $independent->getId()], array_column($sameHits, 'examId'));

        // q-edited changed text in June and stayed unchanged in August: August wins over June,
        // while January (different text) stays as its own hit.
        $editedHits = $this->searchExamQuestions('carnotrendement');
        $this->assertSame([$august->getId(), $january->getId()], array_column($editedHits, 'examId'));

        // Copies must not crowd out the 20-result cap: 3 copies x 10 identical questions = 30 rows,
        // plus 15 older questions on another exam must still yield 20 distinct results.
        $otherCourse = CourseFactory::createOne(['name' => 'Warmteleer', 'code' => 'H02W0A']);
        $olderExam = ExamFactory::createOne(
            [
            'course' => $otherCourse,
            'academicYear' => '2020 - 2021',
            'period' => ExamPeriod::JANUARY,
            ]
        );
        $copyQuestions = [];
        for ($i = 1; $i <= 10; $i++) {
            $copyQuestions['dup-' . $i] = 'Enthalpiebalans vraag nummer ' . $i;
        }
        $olderQuestions = [];
        for ($i = 1; $i <= 15; $i++) {
            $olderQuestions['old-' . $i] = 'Enthalpiebalans oudere vraag ' . $i;
        }
        self::storeQuestions($january, $copyQuestions);
        self::storeQuestions($june, $copyQuestions);
        self::storeQuestions($august, $copyQuestions);
        self::storeQuestions($olderExam, $olderQuestions);

        $cappedHits = $this->searchExamQuestions('enthalpiebalans');
        $this->assertCount(20, $cappedHits);
        $this->assertCount(
            10,
            array_filter($cappedHits, static fn(array $hit): bool => $hit['examId'] === $august->getId())
        );
        $this->assertCount(
            10,
            array_filter($cappedHits, static fn(array $hit): bool => $hit['examId'] === $olderExam->getId())
        );
    }

    public function testSearchExcludesUnderReviewAndAnonymousCreator(): void
    {
        $approvedAnonymous = DocumentFactory::createOne(
            [
            'name' => 'PrivacySearchUniqueApproved',
            'under_review' => false,
            'anonymous' => true,
            ]
        );
        DocumentFactory::createOne(
            [
            'name' => 'PrivacySearchUniquePending',
            'under_review' => true,
            'anonymous' => false,
            ]
        );

        $decoded = $this->browser()
            ->get(
                '/api/search?searchText=PrivacySearchUnique',
                ['headers' => ['Authorization' => 'Bearer ' . $this->token]]
            )
            ->assertStatus(200)
            ->json()
            ->decoded();

        $this->assertCount(1, $decoded['documents']);
        $this->assertSame('/api/documents/' . $approvedAnonymous->getId(), $decoded['documents'][0]['@id']);
        $this->assertArrayNotHasKey('creator', $decoded['documents'][0]);
    }
}
