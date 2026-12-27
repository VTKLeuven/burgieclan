<?php

namespace App\Tests\Controller\Admin;

use App\Entity\Course;
use App\Entity\Document;
use App\Entity\ToledoItem;
use App\Entity\User;
use App\Factory\CourseFactory;
use App\Factory\UserFactory;
use App\Message\GenerateToledoPreview;
use App\MessageHandler\GenerateToledoPreviewHandler;
use App\Repository\ToledoItemRepository;
use App\Service\DocumentPreview\ConversionFailedException;
use App\Service\DocumentPreview\GotenbergConverter;
use App\Service\StorageRangeReader;
use App\Service\Toledo\ToledoFileStore;
use Doctrine\ORM\EntityManagerInterface;
use PHPUnit\Framework\Attributes\TestWith;
use Psr\Log\NullLogger;
use RuntimeException;
use Symfony\Bundle\FrameworkBundle\KernelBrowser;
use Symfony\Bundle\FrameworkBundle\Test\WebTestCase;
use Symfony\Component\HttpClient\MockHttpClient;
use Symfony\Component\HttpClient\Response\MockResponse;
use Symfony\Component\Messenger\Envelope;
use Symfony\Component\Messenger\Event\WorkerMessageFailedEvent;
use Symfony\Component\Messenger\Stamp\RedeliveryStamp;
use Symfony\Component\Messenger\Transport\InMemory\InMemoryTransport;
use Symfony\Contracts\EventDispatcher\EventDispatcherInterface;
use Zenstruck\Foundry\Test\Factories;
use Zenstruck\Foundry\Test\ResetDatabase;

/**
 * The full-screen review of the Toledo tab: who gets which item, and what a decision does.
 */
class ToledoReviewTest extends WebTestCase
{
    use Factories;
    use ResetDatabase;

    private KernelBrowser $client;

    private Course $course;

    private User $moderator;

    private string $token;

    protected function setUp(): void
    {
        $this->client = static::createClient();
        $this->course = CourseFactory::createOne(['code' => 'H01A0B', 'name' => 'Analyse']);
        $this->moderator = UserFactory::createOne(['roles' => [User::ROLE_MODERATOR]]);
        $this->logIn($this->moderator);
    }

    protected function tearDown(): void
    {
        $store = static::getContainer()->get(ToledoFileStore::class);
        $names = $this->entityManager()->getConnection()
            ->fetchFirstColumn('SELECT file_name FROM toledo_item WHERE file_name IS NOT NULL');
        array_walk($names, static fn (string $name) => $store->delete($name));
        parent::tearDown();
    }

    private function entityManager(): EntityManagerInterface
    {
        return static::getContainer()->get(EntityManagerInterface::class);
    }

    private function logIn(User $user): void
    {
        $this->client->loginUser($user);
        $crawler = $this->client->request('GET', 'https://localhost/admin/toledo-review');
        self::assertResponseIsSuccessful();
        $this->token = (string) $crawler->filter('body')->attr('data-token');
    }

    /** @return list<int> ids, oldest first */
    private function links(int $count): array
    {
        $ids = [];
        for ($i = 1; $i <= $count; $i++) {
            $item = ToledoItem::link($this->course, 'Link ' . $i, 'https://example.com/' . $i);
            $this->entityManager()->persist($item);
            $this->entityManager()->flush();
            $ids[] = (int) $item->getId();
        }

        return $ids;
    }

    private function file(string $extension, string $contents): ToledoItem
    {
        $course = $this->entityManager()->find(Course::class, $this->course->getId());
        self::assertNotNull($course);
        $item = ToledoItem::file($course, 'Slides', $extension, strlen($contents), hash('sha256', $contents));
        $this->entityManager()->persist($item);
        $this->entityManager()->flush();
        static::getContainer()->get('default.storage')->write('toledo/' . $item->getFileName(), $contents);

        return $item;
    }

    /**
     * @param array<string, mixed> $body
     *
     * @return array<string, mixed>
     */
    private function post(string $path, array $body = [], int $status = 200): array
    {
        $this->client->request(
            'POST',
            'https://localhost/admin/toledo-review' . $path,
            server: ['HTTP_X_CSRF_TOKEN' => $this->token, 'CONTENT_TYPE' => 'application/json'],
            content: (string) json_encode($body)
        );
        self::assertResponseStatusCodeSame($status);

        return json_decode((string) $this->client->getResponse()->getContent(), true) ?? [];
    }

    /**
     * @param list<int> $skip
     *
     * @return list<int>
     *
     * @phpstan-impure
     */
    private function claim(array $skip = []): array
    {
        return array_column($this->post('/claim', ['skip' => $skip])['items'], 'id');
    }

    private function expireClaims(): void
    {
        $this->entityManager()->getConnection()->executeStatement("UPDATE toledo_item SET claimed_until = '2020-01-01'");
    }

    private function item(int $id): ?ToledoItem
    {
        $this->entityManager()->clear();

        return $this->entityManager()->find(ToledoItem::class, $id);
    }

    public function testTwoModeratorsNeverGetTheSameItem(): void
    {
        $ids = $this->links(6);

        self::assertSame(array_slice($ids, 0, 4), $this->claim());
        // Asking again renews the same ones.
        self::assertSame(array_slice($ids, 0, 4), $this->claim());

        $this->logIn(UserFactory::createOne(['roles' => [User::ROLE_MODERATOR]]));
        $answer = $this->post('/claim');
        self::assertSame(array_slice($ids, 4), array_column($answer['items'], 'id'));
        self::assertSame(6, $answer['waiting']);
        self::assertSame(1, $answer['others']);
    }

    public function testADecisionMakesRoomForTheNextItem(): void
    {
        $ids = $this->links(6);
        $this->claim();

        $this->post('/items/' . $ids[0] . '/approve', status: 204);
        $this->post('/items/' . $ids[1] . '/delete', status: 204);

        $approved = $this->item($ids[0]);
        self::assertTrue($approved?->isReviewed());
        self::assertSame($this->moderator->getId(), $approved->getReviewer()?->getId());
        self::assertNull($this->item($ids[1]));
        self::assertSame(array_slice($ids, 2), $this->claim());
    }

    public function testOfFilesWithTheSameNameAndSizeOneIsReviewed(): void
    {
        $storage = static::getContainer()->get('default.storage');
        $exists = static fn (ToledoItem $item): bool => $storage->fileExists('toledo/' . $item->getFileName());
        [$first, $second, $larger, $otherType] = [
            $this->file('pdf', 'aaaa'), $this->file('pdf', 'bbbb'), $this->file('pdf', 'ccccc'), $this->file('png', 'dddd'),
        ];
        $kept = [$first->getId(), $larger->getId(), $otherType->getId()];

        self::assertSame($kept, $this->claim());
        self::assertNull($this->item((int) $second->getId()));
        self::assertSame([true, false], [$exists($first), $exists($second)]);

        // Once one is reviewed, that one stays, also when an older copy turns up.
        $this->post('/items/' . $larger->getId() . '/approve', status: 204);
        $late = $this->file('pdf', 'eeeee');
        self::assertNotContains($late->getId(), $this->claim());
        self::assertNull($this->item((int) $late->getId()));
        self::assertNotNull($this->item((int) $larger->getId()));
    }

    public function testAnotherModeratorsItemCannotBeDecidedOn(): void
    {
        [$id] = $this->links(1);
        $this->claim();
        $this->logIn(UserFactory::createOne(['roles' => [User::ROLE_MODERATOR]]));

        $this->post('/items/' . $id . '/delete', status: 409);
        self::assertNotNull($this->item($id));

        // Left behind by whoever had it: free after a while.
        $this->expireClaims();
        self::assertSame([$id], $this->claim());
        $this->post('/items/' . $id . '/approve', status: 204);
        $this->post('/items/' . $id . '/delete', status: 409);
        self::assertNotNull($this->item($id));
        $this->post('/items/999999/approve', status: 409);
    }

    public function testASkippedItemGoesToSomeoneElse(): void
    {
        $ids = $this->links(5);
        $this->claim();

        $this->post('/release', ['ids' => [$ids[0]]], 204);
        self::assertSame(array_slice($ids, 1), $this->claim([$ids[0]]));

        $this->logIn(UserFactory::createOne(['roles' => [User::ROLE_MODERATOR]]));
        self::assertSame([$ids[0]], $this->claim());
        // Only one's own items can be let go.
        $this->post('/release', ['ids' => $ids], 204);
        self::assertSame([$ids[0]], $this->claim());
    }

    public function testOnlyWithATokenAndOnlyForModerators(): void
    {
        [$id] = $this->links(1);
        $this->token = 'wrong';
        $this->post('/claim', status: 403);
        $this->post('/release', ['ids' => [$id]], 403);
        $this->post('/items/' . $id . '/delete', status: 403);
        self::assertNotNull($this->item($id));

        $this->client->loginUser(UserFactory::createOne(['roles' => [User::ROLE_USER]]));
        $this->client->request('GET', 'https://localhost/admin/toledo-review');
        self::assertResponseStatusCodeSame(403);
        $this->post('/claim', status: 403);
    }

    public function testStudentsSeeItemsBeforeAndAfterTheReview(): void
    {
        [$id] = $this->links(1);
        $items = static::getContainer()->get(ToledoItemRepository::class);
        self::assertCount(1, $items->findByCourse($this->course));
        $this->claim();
        $this->post('/items/' . $id . '/approve', status: 204);
        self::assertCount(1, static::getContainer()->get(ToledoItemRepository::class)->findByCourse($this->course));
    }

    #[TestWith(['bytes=2-4', 206, 'cde', 'bytes 2-4/10'])]
    #[TestWith(['bytes=7-', 206, 'hij', 'bytes 7-9/10'])]
    #[TestWith(['bytes=-2', 206, 'ij', 'bytes 8-9/10'])]
    #[TestWith(['bytes=-50', 206, 'abcdefghij', 'bytes 0-9/10'])]
    #[TestWith(['bytes=5-99', 206, 'fghij', 'bytes 5-9/10'])]
    #[TestWith(['bytes=10-12', 416, '', 'bytes */10'])]
    public function testFilesAreReadInParts(string $range, int $status, string $body, string $contentRange): void
    {
        $item = $this->file('txt', 'abcdefghij');

        $this->client->request('GET', 'https://localhost/admin/toledo-file/' . $item->getFileName(), server: ['HTTP_RANGE' => $range]);

        self::assertResponseStatusCodeSame($status);
        self::assertSame($body, $this->client->getResponse()->getContent());
        self::assertResponseHeaderSame('Content-Range', $contentRange);
    }

    public function testAPartIsNeverLargerThanTheLimit(): void
    {
        $size = StorageRangeReader::MAX_BYTES + 10;
        $item = $this->file('mp4', str_repeat('x', $size));

        $this->client->request('GET', 'https://localhost/admin/toledo-file/' . $item->getFileName(), server: ['HTTP_RANGE' => 'bytes=0-']);

        self::assertResponseStatusCodeSame(206);
        self::assertResponseHeaderSame('Content-Type', 'video/mp4');
        self::assertResponseHeaderSame('Content-Range', sprintf('bytes 0-%d/%d', StorageRangeReader::MAX_BYTES - 1, $size));
    }

    public function testOfficeFilesAreConvertedForTheReviewOnly(): void
    {
        $item = $this->file('docx', 'office');
        [$id, $fileName] = [(int) $item->getId(), (string) $item->getFileName()];

        $claimed = $this->post('/claim')['items'][0];
        self::assertSame(['office', 'pending'], [$claimed['kind'], $claimed['preview']]);
        $sent = $this->transport()->getSent();
        self::assertCount(1, $sent);
        $message = $sent[0]->getMessage();
        self::assertInstanceOf(GenerateToledoPreview::class, $message);

        $this->handler(new MockResponse('%PDF-copy'))($message);

        $claimed = $this->post('/claim')['items'][0];
        self::assertSame('ready', $claimed['preview']);
        $this->client->request('GET', 'https://localhost' . $claimed['viewUrl'], server: ['HTTP_RANGE' => 'bytes=0-3']);
        self::assertSame('%PDF', $this->client->getResponse()->getContent());

        $this->post('/items/' . $id . '/approve', status: 204);
        self::assertFalse(static::getContainer()->get('previews.storage')->fileExists('toledo/' . $fileName . '.pdf'));
        self::assertTrue(static::getContainer()->get('default.storage')->fileExists('toledo/' . $fileName));
    }

    public function testDeletingAnOfficeFileDeletesItsCopy(): void
    {
        $item = $this->file('pptx', 'office');
        [$id, $fileName] = [$item->getId(), $item->getFileName()];
        $this->claim();
        $this->handler(new MockResponse('%PDF-copy'))(new GenerateToledoPreview((int) $id));
        self::assertTrue(static::getContainer()->get('previews.storage')->fileExists('toledo/' . $fileName . '.pdf'));

        $this->post('/items/' . $id . '/delete', status: 204);

        self::assertFalse(static::getContainer()->get('previews.storage')->fileExists('toledo/' . $fileName . '.pdf'));
        self::assertFalse(static::getContainer()->get('default.storage')->fileExists('toledo/' . $fileName));
    }

    public function testAConversionThatFailsIsSaid(): void
    {
        $refused = (int) $this->file('docx', 'broken')->getId();
        $down = (int) $this->file('docx', 'converter down')->getId();
        $this->claim();

        $this->handler(new MockResponse('corrupt', ['http_code' => 400]))(new GenerateToledoPreview($refused));
        self::assertSame(Document::PREVIEW_FAILED, $this->item($refused)?->getPreviewStatus());

        $message = new GenerateToledoPreview($down);
        try {
            $this->handler(new MockResponse('busy', ['http_code' => 503]))($message);
            self::fail('A converter that is down should be tried again.');
        } catch (ConversionFailedException) {
            self::assertSame(Document::PREVIEW_PENDING, $this->item($down)?->getPreviewStatus());
        }
        // Out of retries.
        static::getContainer()->get(EventDispatcherInterface::class)
            ->dispatch(new WorkerMessageFailedEvent(new Envelope($message, [new RedeliveryStamp(2)]), 'async', new RuntimeException('down')));
        self::assertSame(Document::PREVIEW_FAILED, $this->item($down)->getPreviewStatus());
    }

    public function testAConversionThatFinishesAfterTheReviewLeavesNothingBehind(): void
    {
        $item = $this->file('docx', 'office');
        [$id, $fileName] = [(int) $item->getId(), $item->getFileName()];
        $this->claim();
        $approve = function () use ($id): MockResponse {
            $this->entityManager()->getConnection()
                ->executeStatement('UPDATE toledo_item SET reviewed_at = now(), preview_status = NULL WHERE id = ?', [$id]);

            return new MockResponse('%PDF-copy');
        };

        $this->handler($approve)(new GenerateToledoPreview($id));

        self::assertFalse(static::getContainer()->get('previews.storage')->fileExists('toledo/' . $fileName . '.pdf'));
    }

    private function handler(MockResponse|callable $response): GenerateToledoPreviewHandler
    {
        $container = static::getContainer();
        $this->entityManager()->clear();

        return new GenerateToledoPreviewHandler(
            $container->get(ToledoItemRepository::class),
            $container->get(ToledoFileStore::class),
            new GotenbergConverter(new MockHttpClient($response), 'http://gotenberg.test'),
            new NullLogger(),
        );
    }

    private function transport(): InMemoryTransport
    {
        return static::getContainer()->get('messenger.transport.async');
    }
}
