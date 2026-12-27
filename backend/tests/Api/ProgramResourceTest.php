<?php

namespace App\Tests\Api;

use App\Entity\Course;
use App\Factory\CourseFactory;
use App\Factory\DocumentFactory;
use App\Factory\ProgramFactory;
use App\Factory\ModuleFactory;

class ProgramResourceTest extends ApiTestCase
{
    public function testGetCollectionOfPrograms(): void
    {
        ProgramFactory::createMany(5);
        $json = $this->browser()
            ->get(
                '/api/programs',
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertStatus(200)
            ->assertJson()
            ->assertJsonMatches('"hydra:totalItems"', 5)
            ->assertJsonMatches('length("hydra:member")', 5)
            ->json();

        $this->assertEqualsCanonicalizing(
            [
                '@id',
                '@type',
                'name',
            ],
            array_keys($json->decoded()['hydra:member'][0])
        );
    }

    public function testProgramCollectionDoesNotEmbedItsCurriculum(): void
    {
        $program = ProgramFactory::createOne(['name' => 'Civil Engineering']);
        $child = ModuleFactory::createOne(['program' => null, 'modules' => []]);
        ModuleFactory::createOne(
            [
            'program' => $program,
            'name' => 'Bachelor year one',
            'modules' => [$child],
            ]
        );

        $programJson = $this->browser()
            ->get(
                '/api/programs',
                ['headers' => ['Authorization' => 'Bearer ' . $this->token]]
            )
            ->assertStatus(200)
            ->json()
            ->decoded()['hydra:member'][0];

        $this->assertSame('Civil Engineering', $programJson['name']);
        $this->assertArrayNotHasKey('modules', $programJson);
        $this->assertArrayNotHasKey('language', $programJson);
    }

    public function testProgramDetailOnlyEmbedsDirectModuleNames(): void
    {
        $program = ProgramFactory::createOne();
        $child = ModuleFactory::createOne(['program' => null, 'modules' => []]);
        ModuleFactory::createOne(
            [
            'program' => $program,
            'name' => 'Direct module',
            'modules' => [$child],
            ]
        );

        $programJson = $this->browser()
            ->get(
                '/api/programs/' . $program->getId(),
                ['headers' => ['Authorization' => 'Bearer ' . $this->token]]
            )
            ->assertStatus(200)
            ->json()
            ->decoded();

        $this->assertCount(1, $programJson['modules']);
        $this->assertEqualsCanonicalizing(
            ['@id', '@type', 'name'],
            array_keys($programJson['modules'][0])
        );
        $this->assertSame('Direct module', $programJson['modules'][0]['name']);
        $this->assertArrayNotHasKey('courses', $programJson['modules'][0]);
        $this->assertArrayNotHasKey('modules', $programJson['modules'][0]);
    }

    public function testCurriculumTreeRemainsAvailableForExplicitSearches(): void
    {
        $em = self::getContainer()->get('doctrine')->getManager();
        $depth2Course = (new Course())
            ->setCode('H01A1A')
            ->setName('Analyse I')
            ->setNameNl('Analyse I')
            ->setNameEn('Calculus I')
            ->setLanguage('nl')
            ->setCredits(6)
            ->setSemesters(['Semester 1']);
        $depth3Course = (new Course())
            ->setCode('H02B2B')
            ->setName('Keuzevak A')
            ->setNameNl('Keuzevak A')
            ->setNameEn('Elective Course A')
            ->setLanguage('nl')
            ->setCredits(3)
            ->setSemesters(['Semester 2']);
        $em->persist($depth2Course);
        $em->persist($depth3Course);
        $em->flush();

        $program = ProgramFactory::createOne();
        $grandchild = ModuleFactory::createOne(
            [
            'program' => null,
            'name' => 'Searchable grandchild',
            'courses' => [$depth3Course],
            'modules' => [],
            ]
        );
        $child = ModuleFactory::createOne(
            [
            'program' => null,
            'name' => 'Searchable child',
            'courses' => [$depth2Course],
            'modules' => [$grandchild],
            ]
        );
        ModuleFactory::createOne(
            [
            'program' => $program,
            'name' => 'Searchable parent',
            'courses' => [],
            'modules' => [$child],
            ]
        );

        $programJson = $this->browser()
            ->get(
                '/api/programs/tree?pagination=false',
                ['headers' => ['Authorization' => 'Bearer ' . $this->token]]
            )
            ->assertStatus(200)
            ->json()
            ->decoded()['hydra:member'][0];

        $this->assertSame('Searchable parent', $programJson['modules'][0]['name']);
        $childJson = $programJson['modules'][0]['modules'][0];
        $this->assertSame('Searchable child', $childJson['name']);
        $this->assertSame('H01A1A', $childJson['courses'][0]['code']);
        $this->assertSame('Analyse I', $childJson['courses'][0]['name']);
        $this->assertSame('Analyse I', $childJson['courses'][0]['nameNl']);
        $this->assertSame('Calculus I', $childJson['courses'][0]['nameEn']);
        $this->assertSame(6, $childJson['courses'][0]['credits']);
        $this->assertSame(['Semester 1'], $childJson['courses'][0]['semesters']);

        $grandchildJson = $childJson['modules'][0];
        $this->assertSame('Searchable grandchild', $grandchildJson['name']);
        $this->assertSame('H02B2B', $grandchildJson['courses'][0]['code']);
        $this->assertSame('Keuzevak A', $grandchildJson['courses'][0]['name']);
        $this->assertSame('Keuzevak A', $grandchildJson['courses'][0]['nameNl']);
        $this->assertSame('Elective Course A', $grandchildJson['courses'][0]['nameEn']);
        $this->assertSame(3, $grandchildJson['courses'][0]['credits']);
        $this->assertSame(['Semester 2'], $grandchildJson['courses'][0]['semesters']);

        // The pages of one program and of one module get their own part of that tree.
        $branch = fn (string $url): array => $this->browser()
            ->get($url, ['headers' => ['Authorization' => 'Bearer ' . $this->token]])
            ->assertStatus(200)
            ->json()
            ->decoded();

        $programBranch = $branch('/api/programs/' . $program->getId() . '/tree');
        $this->assertSame($program->getName(), $programBranch['name']);
        $this->assertCount(1, $programBranch['modules']);
        $this->assertSame(
            'H02B2B',
            $programBranch['modules'][0]['modules'][0]['modules'][0]['courses'][0]['code']
        );

        $moduleBranch = $branch('/api/modules/' . $child->getId() . '/tree');
        $this->assertSame($child->getName(), $moduleBranch['name']);
        $this->assertSame('H01A1A', $moduleBranch['courses'][0]['code']);
        $this->assertSame('H02B2B', $moduleBranch['modules'][0]['courses'][0]['code']);
    }

    public function testListAndTreesSayHowBigTheDownloadsAre(): void
    {
        [$twice, $once, $empty] = CourseFactory::createMany(3);
        $file = fn (array $with) => DocumentFactory::createOne($with + ['file_name' => 'x.pdf', 'under_review' => false]);
        $file(['course' => $twice, 'file_size' => 1_000]);
        $file(['course' => $twice, 'file_size' => 500]);
        $file(['course' => $twice, 'file_size' => 9_000, 'under_review' => true]);
        $file(['course' => $once, 'file_size' => 20_000]);

        $program = ProgramFactory::createOne(['name' => 'With files']);
        $child = ModuleFactory::createOne(['program' => null, 'courses' => [$twice, $once], 'modules' => []]);
        $parent = ModuleFactory::createOne(['program' => $program, 'courses' => [$twice, $empty], 'modules' => [$child]]);
        ProgramFactory::createOne(['name' => 'Without']);

        $get = fn (string $url): array => $this->browser()
            ->get($url, ['headers' => ['Authorization' => 'Bearer ' . $this->token]])
            ->assertStatus(200)
            ->json()
            ->decoded();

        // The course in both groups is in the zip twice.
        $list = array_column($get('/api/programs?pagination=false')['hydra:member'], null, 'name');
        $this->assertSame(23_000, $list['With files']['downloadSize']);
        $this->assertArrayNotHasKey('downloadSize', $list['Without']);

        $expected = [$twice->getId() => 1_500, $once->getId() => 20_000];
        $sizes = function (array $module) use (&$sizes): array {
            $found = [];
            foreach ($module['courses'] as $course) {
                $id = (int) basename($course['@id']);
                $found[$id] = $course['downloadSize'] ?? null;
            }
            foreach ($module['modules'] as $child) {
                $found += $sizes($child);
            }

            return array_filter($found);
        };
        foreach (
            [
                $get('/api/programs/' . $program->getId() . '/tree')['modules'][0],
                $get('/api/modules/' . $parent->getId() . '/tree'),
            ] as $module
        ) {
            $found = $sizes($module);
            ksort($found);
            $this->assertSame($expected, $found);
        }
    }

    /**
     * The programme's language drives which course titles the curriculum navigator shows, so it
     * has to survive the trip to the frontend. It is derived from the import settings and defaults
     * to Dutch for programmes that were never imported.
     */
    public function testProgramExposesItsLanguage(): void
    {
        $dutch = ProgramFactory::createOne();
        $english = ProgramFactory::createOne(['importSettings' => ['lang' => 'en']]);

        foreach ([[$dutch, 'nl'], [$english, 'en']] as [$program, $expected]) {
            $this->browser()
                ->get(
                    '/api/programs/' . $program->getId(),
                    [
                        'headers' => [
                            'Authorization' => 'Bearer ' . $this->token
                        ]
                    ]
                )
                ->assertStatus(200)
                ->assertJson()
                ->assertJsonMatches('language', $expected);
        }
    }

    public function testGetOneProgram(): void
    {
        $program = ProgramFactory::createOne();

        $this->browser()
            ->get(
                '/api/programs/' . $program->getId(),
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertStatus(200)
            ->assertJson()
            ->assertJsonMatches('"@id"', '/api/programs/' . $program->getId());
    }

    public function testGetProgramFilterByName(): void
    {
        $program1 = ProgramFactory::createOne(
            [
                'name' => 'program1',
            ]
        );

        $program2 = ProgramFactory::createOne(
            [
                'name' => 'program2',
            ]
        );

        $program3 = ProgramFactory::createOne(
            [
                'name' => 'program3',
            ]
        );

        ProgramFactory::createMany(5);

        $this->browser()
            ->get(
                '/api/programs?name=program2',
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertStatus(200)
            ->assertJson()
            ->assertJsonMatches('"hydra:totalItems"', 1)
            ->assertJsonMatches('length("hydra:member")', 1)
            ->get(
                '/api/programs?name=program',
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertStatus(200)
            ->assertJson()
            ->assertJsonMatches('"hydra:totalItems"', 3)
            ->assertJsonMatches('length("hydra:member")', 3);
    }
}
