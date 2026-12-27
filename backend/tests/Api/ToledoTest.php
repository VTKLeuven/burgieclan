<?php

namespace App\Tests\Api;

use App\Constants\Feature;
use App\Entity\Course;
use App\Entity\ToledoItem;
use App\Factory\CourseFactory;
use App\Repository\ToledoItemRepository;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Component\HttpFoundation\File\UploadedFile;
use Zenstruck\Browser\HttpOptions;
use Zenstruck\Browser\KernelBrowser;

/**
 * The temporary Toledo tab: students share files and links per course, anonymously and without
 * review, as long as an admin has it switched on.
 */
class ToledoTest extends ApiTestCase
{
    private const FOLDER = __DIR__ . '/../../data/documents/toledo/';

    /** @var list<string> */
    private array $tempFiles = [];

    protected function setUp(): void
    {
        parent::setUp();
        self::enableFeature(Feature::TOLEDO);
    }

    protected function tearDown(): void
    {
        foreach (self::getContainer()->get(ToledoItemRepository::class)->findAll() as $item) {
            if (null !== $item->getFileName()) {
                @unlink(self::FOLDER . $item->getFileName());
            }
        }
        array_map(static fn (string $path): bool => @unlink($path), $this->tempFiles);
        parent::tearDown();
    }

    private function auth(): HttpOptions
    {
        return HttpOptions::create()->withHeader('Authorization', 'Bearer ' . $this->token);
    }

    private function upload(Course $course, string $name, string $contents): KernelBrowser
    {
        $path = (string) tempnam(sys_get_temp_dir(), 'toledo');
        file_put_contents($path, $contents);
        $this->tempFiles[] = $path;

        return $this->browser()->post(
            '/api/toledo/files',
            $this->auth()->withBody(['course' => (string) $course->getId()])->withFiles(['file' => new UploadedFile($path, $name, null, null, true)])
        );
    }

    private function link(Course $course, mixed $url, string $title = ''): KernelBrowser
    {
        return $this->browser()->post(
            '/api/toledo/links',
            HttpOptions::json(['course' => $course->getId(), 'url' => $url, 'title' => $title])->withHeader('Authorization', 'Bearer ' . $this->token)
        );
    }

    /** The first bytes of an MP4, enough for finfo to call it a video. */
    private static function mp4(): string
    {
        return "\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00mp42isom" . str_repeat("\x00", 64);
    }

    public function testNothingExistsWhileSwitchedOff(): void
    {
        $entityManager = self::getContainer()->get(EntityManagerInterface::class);
        $entityManager->createQuery('UPDATE App\Entity\FeatureFlag f SET f.enabled = false')->execute();
        $course = CourseFactory::createOne();

        $this->browser()->get('/api/toledo', $this->auth())->assertStatus(404);
        $this->browser()->get('/api/toledo/courses/' . $course->getId(), $this->auth())->assertStatus(404);
        $this->link($course, 'https://example.com/slides')->assertStatus(404);
        $this->upload($course, 'slides.txt', 'Les 1')->assertStatus(404);
    }

    public function testRequiresALogin(): void
    {
        $this->browser()->get('/api/toledo')->assertStatus(401);
    }

    public function testSharedFileShowsAtOnceAndDownloadsUnderItsName(): void
    {
        $course = CourseFactory::createOne();
        $this->upload($course, 'Les 1.txt', 'De inhoud')->assertStatus(201);

        $courses = $this->browser()->get('/api/toledo', $this->auth())->assertStatus(200)->json()->decoded()['courses'];
        $this->assertCount(1, $courses);
        $this->assertSame([$course->getId(), 1, 0], [$courses[0]['id'], $courses[0]['files'], $courses[0]['links']]);

        $detail = $this->browser()->get('/api/toledo/courses/' . $course->getId(), $this->auth())->assertStatus(200)->json()->decoded();
        $this->assertCount(1, $detail['items']);
        $item = $detail['items'][0];
        // Exactly these: nothing in the answer may point at who shared it.
        $this->assertSame(['id', 'title', 'url', 'extension', 'size', 'addedOn'], array_keys($item));
        $this->assertSame(['Les 1', 'txt', 9], [$item['title'], $item['extension'], $item['size']]);

        $url = $this->browser()->get('/api/toledo/items/' . $item['id'] . '/file-url', $this->auth())->assertStatus(200)->json()->decoded()['url'];
        $this->browser()->get($url)
            ->assertStatus(200)
            ->assertHeaderContains('Content-Type', 'text/plain')
            ->assertHeaderContains('Content-Disposition', "filename*=utf-8''Les%201.txt");
        $this->browser()->get(strtok($url, '?'))->assertStatus(403);
    }

    public function testNoUploaderIsStored(): void
    {
        $columns = self::getContainer()->get(EntityManagerInterface::class)->getConnection()
            ->fetchFirstColumn("SELECT column_name FROM information_schema.columns WHERE table_name = 'toledo_item'");
        sort($columns);

        // reviewer_id is the moderator who approved it, never who shared it.
        $this->assertSame(
            [
                'claimed_until', 'content_hash', 'course_id', 'created_at', 'file_name', 'file_size', 'id',
                'preview_queued_at', 'preview_status', 'reviewed_at', 'reviewer_id', 'title', 'updated_at', 'url',
            ],
            $columns
        );
    }

    public function testTheSameFileIsListedOncePerCourse(): void
    {
        [$course, $other] = CourseFactory::createMany(2);
        $this->upload($course, 'slides.txt', 'Les 1')->assertStatus(201);
        $this->upload($course, 'andere naam.txt', 'Les 1')->assertStatus(200)->assertJsonMatches('duplicate', true);
        $this->upload($other, 'slides.txt', 'Les 1')->assertStatus(201);

        $this->assertCount(2, self::getContainer()->get(ToledoItemRepository::class)->findAll());
    }

    public function testAFileWithTheSameNameAndSizeIsDroppedWithoutSayingSo(): void
    {
        [$course, $other] = CourseFactory::createMany(2);
        $first = $this->upload($course, 'slides.txt', 'Les 1')->assertStatus(201)->json()->decoded();
        $second = $this->upload($course, 'slides.txt', 'Les 2')->assertStatus(201)->json()->decoded();
        $this->assertSame($first, $second);
        // Also when the contents are the same.
        $this->upload($course, 'slides.txt', 'Les 1')->assertStatus(201)->assertJsonMatches('duplicate', false);
        $items = self::getContainer()->get(ToledoItemRepository::class);
        $this->assertCount(1, $items->findAll());
        $this->assertCount(
            1,
            array_filter(
                $items->findAll(),
                static fn (ToledoItem $item): bool => is_file(self::FOLDER . $item->getFileName())
            )
        );

        // Another size, name, extension or course is another file.
        $this->upload($course, 'slides.txt', 'Les 10')->assertStatus(201);
        $this->upload($course, 'Slides.txt', 'Les 3')->assertStatus(201);
        $this->upload($course, 'slides.md', 'Les 4')->assertStatus(201);
        $this->upload($other, 'slides.txt', 'Les 5')->assertStatus(201);
        $this->assertCount(5, $items->findAll());
    }

    public function testVideosAreOnlyRefusedWhileBlocked(): void
    {
        $course = CourseFactory::createOne();
        $this->upload($course, 'opname.mp4', self::mp4())->assertStatus(201);
        $this->upload($course, 'opname.mov', self::mp4() . '2')->assertStatus(201);

        self::enableFeature(Feature::TOLEDO_BLOCK_VIDEOS);
        $this->upload($course, 'les.mp4', self::mp4() . '3')->assertStatus(422)->assertJsonMatches('reason', 'video');
        $this->upload($course, 'les.mkv', 'x')->assertStatus(422)->assertJsonMatches('reason', 'video');
        // Renamed, but still a video.
        $this->upload($course, 'les.pdf', self::mp4() . '4')->assertStatus(422)->assertJsonMatches('reason', 'video');
        $this->upload($course, 'les.txt', 'Geen video')->assertStatus(201);
        $this->link($course, 'https://www.youtube.com/watch?v=abc')->assertStatus(201);
    }

    public function testUnsafeFilesAreRefused(): void
    {
        $course = CourseFactory::createOne();
        $this->upload($course, 'pagina.html', '<html><script>alert(1)</script></html>')->assertStatus(422)->assertJsonMatches('reason', 'file');
        $this->upload($course, 'pagina.txt', '<!DOCTYPE html><html><script>alert(1)</script></html>')->assertStatus(422);
    }

    public function testLinks(): void
    {
        $course = CourseFactory::createOne();
        $this->link($course, 'https://drive.google.com/drive/folders/abc', 'Alle slides')->assertStatus(201)->assertJsonMatches('item.title', 'Alle slides');
        $this->link($course, 'https://drive.google.com/drive/folders/abc')->assertStatus(200)->assertJsonMatches('duplicate', true);
        $this->link($course, 'https://example.com/x')->assertStatus(201)->assertJsonMatches('item.title', 'example.com');

        foreach (['javascript:alert(1)', 'data:text/html,x', 'ftp://example.com/x', '//example.com', 'https://', 'https://kuleuven.be@example.com/', '', null, ['a']] as $url) {
            $this->link($course, $url)->assertStatus(422)->assertJsonMatches('reason', 'url');
        }
    }

    public function testLinksAreOnlyRefusedWhileBlocked(): void
    {
        $course = CourseFactory::createOne();
        $this->link($course, 'https://example.com/a')->assertStatus(201);

        self::enableFeature(Feature::TOLEDO_BLOCK_LINKS);
        $this->link($course, 'https://example.com/b')->assertStatus(422)->assertJsonMatches('reason', 'link');
        $this->upload($course, 'les.txt', 'Les 1')->assertStatus(201);
        // The link from before stays.
        $this->browser()->get('/api/toledo/courses/' . $course->getId(), $this->auth())
            ->assertStatus(200)
            ->assertJsonMatches('length(items)', 2);
    }

    public function testACourseIsRequired(): void
    {
        $this->browser()->post(
            '/api/toledo/links',
            HttpOptions::json(['course' => 999999999, 'url' => 'https://example.com'])->withHeader('Authorization', 'Bearer ' . $this->token)
        )->assertStatus(422)->assertJsonMatches('reason', 'course');
    }

    public function testDeletingAnItemDeletesItsFile(): void
    {
        $this->upload(CourseFactory::createOne(), 'slides.txt', 'Les 1')->assertStatus(201);
        $entityManager = self::getContainer()->get(EntityManagerInterface::class);
        $item = $entityManager->getRepository(ToledoItem::class)->findOneBy([]);
        $path = self::FOLDER . $item->getFileName();
        $this->assertFileExists($path);

        $entityManager->remove($item);
        $entityManager->flush();

        $this->assertFileDoesNotExist($path);
    }

    public function testCountsWhatIsSharedAndOpenedPerDayWithoutSayingWho(): void
    {
        $course = CourseFactory::createOne();
        $this->upload($course, 'Slides.pdf', "%PDF-1.4\nstatistics")->assertStatus(201);
        // The same file again adds nothing, so it is not an upload either.
        $this->upload($course, 'Slides.pdf', "%PDF-1.4\nstatistics")->assertStatus(201);
        $this->link($course, 'https://example.com/map')->assertStatus(201);
        $items = self::getContainer()->get(ToledoItemRepository::class);
        $file = $items->findOneBy(['url' => null]);
        $link = $items->findOneBy(['url' => 'https://example.com/map']);
        self::assertNotNull($file);
        self::assertNotNull($link);

        $this->browser()->get('/api/toledo/items/' . $file->getId() . '/file-url', $this->auth())->assertStatus(200);
        $this->browser()->get('/api/toledo/items/' . $file->getId() . '/file-url', $this->auth())->assertStatus(200);
        $this->browser()->post('/api/toledo/items/' . $link->getId() . '/opened', $this->auth())->assertStatus(204);
        // A file is counted by asking for its address, and only there.
        $this->browser()->post('/api/toledo/items/' . $file->getId() . '/opened', $this->auth())->assertStatus(404);
        $this->browser()->post('/api/toledo/items/' . $link->getId() . '/opened')->assertStatus(401);

        $connection = self::getContainer()->get(EntityManagerInterface::class)->getConnection();
        self::assertEquals(
            [
                ['item_id' => $file->getId(), 'action' => 'opened', 'is_link' => false, 'amount' => 2],
                ['item_id' => $file->getId(), 'action' => 'shared', 'is_link' => false, 'amount' => 1],
                ['item_id' => $link->getId(), 'action' => 'opened', 'is_link' => true, 'amount' => 1],
                ['item_id' => $link->getId(), 'action' => 'shared', 'is_link' => true, 'amount' => 1],
            ],
            $connection->fetchAllAssociative('SELECT item_id, action, is_link, amount FROM toledo_usage ORDER BY item_id, action')
        );
        // The tab promises to be anonymous: no column may ever point at a user or a time of day.
        self::assertEqualsCanonicalizing(
            ['id', 'item_id', 'course_id', 'is_link', 'action', 'day', 'amount'],
            $connection->fetchFirstColumn("SELECT column_name FROM information_schema.columns WHERE table_name = 'toledo_usage'")
        );
    }
}
