<?php

namespace App\Tests\Api;

use App\Factory\CourseFactory;
use App\Factory\DocumentFactory;
use App\Factory\ModuleFactory;
use App\Factory\ProgramFactory;
use Zenstruck\Browser\HttpOptions;

class CourseIndexTest extends ApiTestCase
{
    public function testTheWholeCurriculumWithWhatEveryCourseHolds(): void
    {
        $same = CourseFactory::createOne(['name' => 'Elasticity and plasticity', 'code' => 'H0T46A']);
        $course = CourseFactory::createOne(['name' => 'Elasticiteit en plasticiteit', 'code' => 'H01H2A', 'credits' => 6, 'identicalCourses' => [$same]]);
        $program = ProgramFactory::createOne(['name' => 'Bachelor in de ingenieurswetenschappen']);
        $child = ModuleFactory::createOne(['name' => 'Semester 4', 'courses' => [$course], 'program' => null, 'modules' => []]);
        $module = ModuleFactory::createOne(['name' => 'Bouwkunde', 'program' => $program, 'modules' => [$child], 'courses' => []]);
        DocumentFactory::createOne(['course' => $course, 'under_review' => false])->setFileSize(1500);
        DocumentFactory::createOne(['course' => $course, 'under_review' => false])->setFileSize(500);
        DocumentFactory::createOne(['course' => $course, 'under_review' => true])->setFileSize(9000);
        self::getContainer()->get('doctrine')->getManager()->flush();

        $browser = $this->browser()
            ->get('/api/course-index')
            ->assertStatus(401)
            ->get('/api/course-index', $this->auth())
            ->assertSuccessful();
        $index = $browser->json()->decoded();

        $courses = array_column($index['courses'], null, 'id');
        $this->assertSame('H01H2A', $courses[$course->getId()]['code']);
        $this->assertSame(6, $courses[$course->getId()]['credits']);
        // Only what is approved, which is what a download holds.
        $this->assertSame(2, $courses[$course->getId()]['documents']);
        $this->assertSame(2000, $courses[$course->getId()]['size']);
        // Known from either side.
        $this->assertSame([$same->getId()], $courses[$course->getId()]['same']);
        $this->assertSame([$course->getId()], $courses[$same->getId()]['same']);

        $modules = array_column($index['modules'], null, 'id');
        $this->assertSame([$child->getId()], $modules[$module->getId()]['modules']);
        $this->assertSame([$course->getId()], $modules[$child->getId()]['courses']);
        $this->assertSame([$module->getId()], array_column($index['programs'], null, 'id')[$program->getId()]['modules']);
    }

    public function testNothingIsSentAgainWhenNothingChanged(): void
    {
        CourseFactory::createOne();
        $etag = '';
        $this->browser()
            ->get('/api/course-index', $this->auth())
            ->use(
                function (\Symfony\Component\BrowserKit\AbstractBrowser $client) use (&$etag): void {
                    $etag = (string) $client->getResponse()->headers->get('ETag');
                }
            )
            ->get('/api/course-index', $this->auth()->withHeader('If-None-Match', $etag))
            ->assertStatus(304);
    }

    private function auth(): HttpOptions
    {
        return HttpOptions::create()->withHeader('Authorization', 'Bearer ' . $this->token);
    }
}
