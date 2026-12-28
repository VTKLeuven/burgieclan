<?php

namespace App\Tests\Api;

use App\Constants\Feature;
use App\Entity\Exam;
use App\Entity\ExamQuestion;
use App\Entity\ExamQuestionConfirmation;
use App\Factory\CourseFactory;
use App\Service\Collab\CollabDocumentStore;
use App\Service\Collab\CollabRequestSignature;
use App\Service\Collab\CollabServerClient;
use App\Service\Exam\ExamRecall;
use App\Service\Feature\FeatureFlags;
use App\Service\VtkService\VtkServiceSignature;
use DateTimeImmutable;
use DateTimeZone;
use Doctrine\ORM\EntityManagerInterface;
use PHPUnit\Framework\Attributes\DataProvider;
use Symfony\Component\HttpClient\MockHttpClient;
use Symfony\Component\HttpClient\Response\MockResponse;
use Zenstruck\Browser\KernelBrowser;

/**
 * "Wat vroegen ze?": vtk.be adding the questions a member remembers to an exam. The collab server
 * is a stand-in that does what the real one does (collab/src/internal.ts): skip the ids it has,
 * store the rest, then answer.
 */
class VtkAppExamQuestionsTest extends ApiTestCase
{
    /** @var array<string, list<array<string, mixed>>> document name => its questions */
    private array $documents = [];
    /** @var list<array<string, mixed>> */
    private array $appends = [];
    private int $collabStatus = 200;

    private function browserWithCollab(): KernelBrowser
    {
        $browser = $this->browser();
        $browser->client()->disableReboot();
        $container = self::getContainer();
        $mock = new MockHttpClient(
            function (string $method, string $url, array $options) use ($container): MockResponse {
                if (1 !== preg_match('~/internal/documents/([^/]+)/append$~', $url, $match) || 200 !== $this->collabStatus) {
                    return new MockResponse('', ['http_code' => 200 === $this->collabStatus ? 204 : $this->collabStatus]);
                }
                $body = json_decode($options['body'], true);
                $this->appends[] = $body;
                $name = $match[1];
                $present = array_column(array_column($this->documents[$name] ?? [], 'attrs'), 'id');
                $added = [];
                foreach ($body['nodes'] as $node) {
                    if (!in_array($node['attrs']['id'], $present, true)) {
                        $added[] = $node['attrs']['id'];
                        $this->documents[$name][] = $node;
                    }
                }
                $container->get(CollabDocumentStore::class)->store(
                    $name,
                    'state',
                    ['type' => 'doc', 'content' => $this->documents[$name]],
                    ['sittings' => [$body['day']]],
                    [(int) $body['userId']]
                );

                return new MockResponse((string) json_encode(['added' => $added]));
            }
        );
        $container->set(
            CollabServerClient::class,
            new CollabServerClient($mock, $container->get(CollabRequestSignature::class), 'http://collab.test')
        );

        return $browser;
    }

    /**
     * @param array<string, mixed>|null $json
     *
     * @return array<string, mixed>
     */
    private function asVtk(KernelBrowser $browser, string $method, string $path, ?array $json = null, int $status = 200, string $sub = 'student-1'): array
    {
        $identity = (string) json_encode(['sub' => $sub, 'email' => $sub . '@student.kuleuven.be', 'name' => 'Ada ' . $sub]);
        $user = rtrim(strtr(base64_encode($identity), '+/', '-_'), '=');
        $body = null === $json ? '' : (string) json_encode($json);
        $timestamp = time();
        $signature = self::getContainer()->get(VtkServiceSignature::class)
            ->sign($method, (string) parse_url($path, PHP_URL_PATH), $timestamp, $user, $body);
        $browser->request(
            $method,
            $path,
            [
                'headers' => [
                    VtkServiceSignature::HEADER_USER => $user,
                    VtkServiceSignature::HEADER_TIMESTAMP => (string) $timestamp,
                    VtkServiceSignature::HEADER_SIGNATURE => $signature,
                ],
                'body' => $body,
            ]
        )->assertStatus($status);

        return json_decode($browser->content(), true) ?? [];
    }

    private static function today(): string
    {
        return (new DateTimeImmutable('now', new DateTimeZone('Europe/Brussels')))->format('Y-m-d');
    }

    /** @return list<array{text: string, removed: bool, confirmations: int}> */
    private function stored(): array
    {
        $entityManager = self::getContainer()->get(EntityManagerInterface::class);
        $entityManager->clear();

        return array_map(
            static fn (ExamQuestion $question): array => [
                'text' => $question->getText(),
                'removed' => $question->isRemoved(),
                'confirmations' => $entityManager->getRepository(ExamQuestionConfirmation::class)->count(['question' => $question]),
            ],
            $entityManager->getRepository(ExamQuestion::class)->findBy([], ['position' => 'ASC'])
        );
    }

    public function testStartsTheReconstructionOfACourseWithoutOneAndAddsTheQuestions(): void
    {
        self::enableFeature(Feature::EXAM_RECONSTRUCTIONS);
        $course = CourseFactory::createOne();
        $browser = $this->browserWithCollab();
        $path = '/api/vtk_app/courses/' . $course->getId() . '/exam-questions';

        $before = $this->asVtk($browser, 'GET', $path . '?date=' . self::today());
        $this->assertSame(['exam' => null, 'questions' => [], 'total' => 0], $before);

        $answer = $this->asVtk(
            $browser,
            'POST',
            $path,
            [
            'date' => self::today(),
            'questions' => ['Bewijs dat $x^2 \geq 0$', '<b>Teken</b> het schema', '  bewijs dat $x^2 \geq 0$. '],
            ]
        );
        $this->assertSame(2, $answer['added']);
        $this->assertSame(0, $answer['known']);

        $exam = self::getContainer()->get(EntityManagerInterface::class)->getRepository(Exam::class)->findOneBy([]);
        $this->assertSame($exam->getId(), $answer['exam']['id']);
        [$year, $period] = ExamRecall::periodOf(new DateTimeImmutable(self::today()));
        $this->assertSame([$year, $period, $course->getId()], [$exam->getAcademicYear(), $exam->getPeriod(), $exam->getCourse()->getId()]);
        $this->assertTrue($exam->isEditable());

        $this->assertSame(
            [
                ['text' => 'Bewijs dat $x^2 \geq 0$', 'removed' => false, 'confirmations' => 1],
                ['text' => '<b>Teken</b> het schema', 'removed' => false, 'confirmations' => 1],
            ],
            $this->stored()
        );
        $after = $this->asVtk($browser, 'GET', $path . '?date=' . self::today(), null, 200, 'student-2');
        $this->assertSame(['Bewijs dat $x^2 \geq 0$', '<b>Teken</b> het schema'], $after['questions']);
        $this->assertSame(2, $after['total']);
    }

    public function testASecondStudentAndASecondTryAddNothingTwice(): void
    {
        self::enableFeature(Feature::EXAM_RECONSTRUCTIONS);
        $path = '/api/vtk_app/courses/' . CourseFactory::createOne()->getId() . '/exam-questions';
        $browser = $this->browserWithCollab();
        $send = fn (string $sub, string ...$questions): array => $this->asVtk(
            $browser,
            'POST',
            $path,
            ['date' => self::today(), 'questions' => $questions],
            200,
            $sub
        );

        $this->assertSame(1, $send('student-1', 'Leg de wet van Ohm uit')['added']);
        // The same request again (a double tap, or an answer that got lost).
        $again = $send('student-1', 'Leg de wet van Ohm uit');
        $this->assertSame([0, 1], [$again['added'], $again['known']]);
        // Someone else remembers it too, and one more.
        $other = $send('student-2', 'leg de wet  van ohm uit.', 'Bereken de stroom door R2');
        $this->assertSame([1, 1], [$other['added'], $other['known']]);

        $this->assertSame(
            [
                ['text' => 'Leg de wet van Ohm uit', 'removed' => false, 'confirmations' => 2],
                ['text' => 'Bereken de stroom door R2', 'removed' => false, 'confirmations' => 1],
            ],
            $this->stored()
        );
        // Two students sending the same text at once get the same uid, so the live document, where
        // a uid is only once, decides.
        $this->assertCount(2, $this->appends);
        $this->assertSame(1, self::getContainer()->get(EntityManagerInterface::class)->getRepository(Exam::class)->count());
    }

    public function testSaysSoWhenTheCollabServerIsAwayAndWorksOnTheNextTry(): void
    {
        self::enableFeature(Feature::EXAM_RECONSTRUCTIONS);
        $path = '/api/vtk_app/courses/' . CourseFactory::createOne()->getId() . '/exam-questions';
        $browser = $this->browserWithCollab();
        $body = ['date' => self::today(), 'questions' => ['Leg de wet van Ohm uit']];

        $this->collabStatus = 500;
        $this->assertSame('unavailable', $this->asVtk($browser, 'POST', $path, $body, 503)['code']);
        $this->assertSame([], $this->stored());

        $this->collabStatus = 409;
        $this->assertSame('locked', $this->asVtk($browser, 'POST', $path, $body, 409)['code']);

        $this->collabStatus = 200;
        $this->assertSame(1, $this->asVtk($browser, 'POST', $path, $body)['added']);
    }

    public function testALockedReconstructionAndASwitchedOffFeature(): void
    {
        $path = '/api/vtk_app/courses/' . CourseFactory::createOne()->getId() . '/exam-questions';
        $browser = $this->browserWithCollab();
        $body = ['date' => self::today(), 'questions' => ['Leg de wet van Ohm uit']];
        $this->assertSame('unavailable', $this->asVtk($browser, 'POST', $path, $body, 503)['code']);
        $this->assertSame('unavailable', $this->asVtk($browser, 'GET', $path . '?date=' . self::today(), null, 503)['code']);

        $entityManager = self::getContainer()->get(EntityManagerInterface::class);
        self::enableFeature(Feature::EXAM_RECONSTRUCTIONS);
        self::getContainer()->get(FeatureFlags::class)->reset();
        $this->asVtk($browser, 'POST', $path, $body);
        $exam = $entityManager->getRepository(Exam::class)->findOneBy([]);
        $exam->setEditableUntil(new DateTimeImmutable('-1 minute'));
        $entityManager->flush();
        $this->assertSame('locked', $this->asVtk($browser, 'POST', $path, $body, 409)['code']);
    }

    public function testRefusesWhatIsNotARecentExamOrNotQuestions(): void
    {
        self::enableFeature(Feature::EXAM_RECONSTRUCTIONS);
        $id = CourseFactory::createOne()->getId();
        $path = '/api/vtk_app/courses/' . $id . '/exam-questions';
        $browser = $this->browserWithCollab();
        $today = new DateTimeImmutable('today', new DateTimeZone('Europe/Brussels'));

        $dates = [$today->modify('+1 day')->format('Y-m-d'), $today->modify('-31 days')->format('Y-m-d'), '2026-02-31', 'gisteren', '', null, ['x']];
        foreach ($dates as $date) {
            $this->assertSame('date', $this->asVtk($browser, 'POST', $path, ['date' => $date, 'questions' => ['Vraag een']], 422)['code']);
        }
        $lists = [null, [], 'tekst', ['  '], [5], [str_repeat('a', 2001)], array_fill(0, 16, 'Vraag')];
        foreach ($lists as $questions) {
            $this->assertSame('questions', $this->asVtk($browser, 'POST', $path, ['date' => self::today(), 'questions' => $questions], 422)['code']);
        }
        $this->asVtk($browser, 'POST', '/api/vtk_app/courses/999999/exam-questions', ['date' => self::today(), 'questions' => ['Vraag']], 404);
        $this->assertSame([], $this->appends);

        // A long question with a formula and every character people type goes through whole.
        $long = str_repeat('é', 1990) . ' $\alpha$';
        $this->asVtk($browser, 'POST', $path, ['date' => self::today(), 'questions' => [$long]]);
        $this->assertSame($long, $this->stored()[0]['text']);
    }

    /** @return iterable<array{string, string, string}> */
    public static function days(): iterable
    {
        yield ['2027-01-11', '2026 - 2027', 'january'];
        yield ['2026-11-04', '2026 - 2027', 'january'];
        yield ['2027-02-02', '2026 - 2027', 'january'];
        yield ['2027-04-20', '2026 - 2027', 'june'];
        yield ['2027-06-30', '2026 - 2027', 'june'];
        yield ['2027-08-20', '2026 - 2027', 'august'];
        yield ['2027-09-10', '2026 - 2027', 'august'];
    }

    #[DataProvider('days')]
    public function testPeriodOfADay(string $day, string $year, string $period): void
    {
        [$foundYear, $foundPeriod] = ExamRecall::periodOf(new DateTimeImmutable($day));
        $this->assertSame([$year, $period], [$foundYear, $foundPeriod->value]);
    }
}
