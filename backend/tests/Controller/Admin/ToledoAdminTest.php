<?php

namespace App\Tests\Controller\Admin;

use App\Entity\Document;
use App\Entity\ToledoItem;
use App\Entity\User;
use App\Factory\CourseFactory;
use App\Factory\DocumentCommentFactory;
use App\Factory\DocumentFactory;
use App\Factory\UserFactory;
use App\Service\DocumentPreview\DocumentPreviewStore;
use App\Service\PresignedUrlGenerator;
use App\Service\StorageRangeReader;
use App\Service\Toledo\ToledoDocumentMover;
use App\Service\Toledo\ToledoFileStore;
use DateTimeImmutable;
use Doctrine\ORM\EntityManagerInterface;
use Doctrine\ORM\Events;
use League\Flysystem\Config;
use League\Flysystem\FilesystemOperator;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\TestWith;
use Psr\Log\NullLogger;
use RuntimeException;
use Symfony\Bundle\FrameworkBundle\KernelBrowser;
use Symfony\Bundle\FrameworkBundle\Test\WebTestCase;
use Symfony\Component\HttpFoundation\UriSigner;
use Symfony\Component\Routing\Generator\UrlGeneratorInterface;
use Zenstruck\Foundry\Test\Factories;
use Zenstruck\Foundry\Test\ResetDatabase;

use function Zenstruck\Foundry\force;

/**
 * Moving documents to the Toledo tab, and moderating what is there.
 */
class ToledoAdminTest extends WebTestCase
{
    use Factories;
    use ResetDatabase;

    private const DOCUMENTS = __DIR__ . '/../../../data/documents/';

    /** @var list<string> */
    private array $files = [];

    protected function tearDown(): void
    {
        array_map(static fn (string $path): bool => @unlink($path), $this->files);
        parent::tearDown();
    }

    private function moderator(): KernelBrowser
    {
        $client = static::createClient();
        $client->loginUser(UserFactory::createOne(['roles' => [User::ROLE_MODERATOR]]));

        return $client;
    }

    /**
     * @param array<string, mixed> $attributes
     */
    private function document(string $fileName, array $attributes = []): Document
    {
        file_put_contents(self::DOCUMENTS . $fileName, 'Les van ' . $fileName);
        $this->files[] = self::DOCUMENTS . $fileName;

        return DocumentFactory::createOne($attributes + ['file_name' => $fileName, 'under_review' => false]);
    }

    /**
     * @param list<int|null> $ids
     */
    private function batch(KernelBrowser $client, string $page, string $action, string $entity, array $ids): void
    {
        $crawler = $client->request('GET', 'https://localhost' . $page);
        self::assertResponseIsSuccessful();
        $button = $crawler->filter('[data-action-name="' . $action . '"]');
        self::assertCount(1, $button);

        $client->request(
            'POST',
            (string) $button->attr('data-action-url'),
            [
                'batchActionName' => $action,
                'entityFqcn' => $entity,
                'batchActionCsrfToken' => $button->attr('data-action-csrf-token'),
                'batchActionEntityIds' => array_map(strval(...), $ids),
            ]
        );
        self::assertResponseRedirects();
    }

    /** @return iterable<string, array{string, bool}> */
    public static function pages(): iterable
    {
        yield 'documents' => ['/admin/document', false];
        yield 'pending documents' => ['/admin/document-pending', true];
    }

    #[DataProvider('pages')]
    public function testMoveToToledo(string $page, bool $underReview): void
    {
        $client = $this->moderator();
        $course = CourseFactory::createOne();
        $document = $this->document(
            'toledo-test-move.pdf',
            ['name' => 'Slides les 1', 'course' => $course, 'under_review' => $underReview, 'createdAt' => force(new DateTimeImmutable('2026-12-24 10:00'))]
        );
        DocumentCommentFactory::createOne(['document' => $document]);
        $kept = $this->document('toledo-test-keep.pdf', ['under_review' => $underReview]);
        [$movedId, $keptId] = [$document->getId(), $kept->getId()];

        $this->batch($client, $page, 'batchMoveToToledo', Document::class, [$movedId]);

        $entityManager = static::getContainer()->get(EntityManagerInterface::class);
        $entityManager->clear();
        self::assertNull($entityManager->find(Document::class, $movedId));
        self::assertNotNull($entityManager->find(Document::class, $keptId));
        $items = $entityManager->getRepository(ToledoItem::class)->findAll();
        self::assertCount(1, $items);
        $this->files[] = $path = self::DOCUMENTS . 'toledo/' . $items[0]->getFileName();
        self::assertSame('Slides les 1', $items[0]->getTitle());
        self::assertSame($course->getId(), $items[0]->getCourse()?->getId());
        self::assertSame('2026-12-24', $items[0]->getCreatedAt()->format('Y-m-d'));
        // Approved on the regular site is approved here; a pending document still has to be reviewed.
        self::assertSame(!$underReview, $items[0]->isReviewed());
        self::assertStringEqualsFile($path, 'Les van toledo-test-move.pdf');
        self::assertFileDoesNotExist(self::DOCUMENTS . 'toledo-test-move.pdf');
        self::assertFileExists(self::DOCUMENTS . 'toledo-test-keep.pdf');
    }

    public function testAPendingDocumentMovesWithItsOwnButton(): void
    {
        $client = $this->moderator();
        $document = $this->document('toledo-test-row.pdf', ['name' => 'Slides les 2', 'under_review' => true]);
        $id = $document->getId();

        $crawler = $client->request('GET', 'https://localhost/admin/document-pending?sort[createdAt]=DESC');
        // Icons only, with the name on hover.
        foreach (['Approve', 'Move to Toledo', 'Edit', 'Delete'] as $name) {
            self::assertSame('', trim($crawler->filter('td.actions [title="' . $name . '"]')->text()));
        }
        $form = $crawler->filter('td.actions button[title="Move to Toledo"]')->form();

        $client->request('POST', $form->getUri(), ['_token' => 'wrong']);
        self::assertNotNull(static::getContainer()->get(EntityManagerInterface::class)->find(Document::class, $id));

        $client->request('POST', $form->getUri(), $form->getPhpValues(), server: ['HTTP_REFERER' => 'https://localhost/admin/document-pending?page=2']);
        self::assertResponseRedirects('/admin/document-pending?page=2');
        $entityManager = static::getContainer()->get(EntityManagerInterface::class);
        $entityManager->clear();
        self::assertNull($entityManager->find(Document::class, $id));
        $item = $entityManager->getRepository(ToledoItem::class)->findOneBy(['title' => 'Slides les 2']);
        self::assertNotNull($item);
        $this->files[] = self::DOCUMENTS . 'toledo/' . $item->getFileName();
        self::assertFalse($item->isReviewed());
    }

    public function testAFileSharedByTwoDocumentsStays(): void
    {
        $client = $this->moderator();
        $document = $this->document('toledo-test-shared.pdf');
        $this->document('toledo-test-shared.pdf');
        $id = $document->getId();

        $this->batch($client, '/admin/document', 'batchMoveToToledo', Document::class, [$id]);

        self::assertNotNull(static::getContainer()->get(EntityManagerInterface::class)->find(Document::class, $id));
        self::assertFileExists(self::DOCUMENTS . 'toledo-test-shared.pdf');
    }

    /**
     * The originals are deleted after the commit, and storage can fail there: by then the copies
     * are the only files left.
     */
    public function testAFailureAfterTheCommitKeepsTheCopies(): void
    {
        $document = $this->document('toledo-test-late-failure.pdf');
        $id = $document->getId();
        $entityManager = static::getContainer()->get(EntityManagerInterface::class);
        $failing = new class {
            public function postFlush(): void
            {
                throw new RuntimeException('Storage is down');
            }
        };
        $entityManager->getEventManager()->addEventListener(Events::postFlush, $failing);

        try {
            $result = static::getContainer()->get(ToledoDocumentMover::class)->move([$entityManager->find(Document::class, $id)]);
        } finally {
            $entityManager->getEventManager()->removeEventListener(Events::postFlush, $failing);
        }

        $entityManager->clear();
        self::assertSame(['moved' => 1, 'failed' => []], $result);
        self::assertNull($entityManager->find(Document::class, $id));
        $item = $entityManager->getRepository(ToledoItem::class)->findOneBy([]);
        $this->files[] = $path = self::DOCUMENTS . 'toledo/' . $item->getFileName();
        self::assertStringEqualsFile($path, 'Les van toledo-test-late-failure.pdf');
    }

    /** The admin accepts any file, so a document's stored name can end in anything, or nothing. */
    #[TestWith(['toledo-test-none', null, 'Notities'])]
    #[TestWith(['toledo-test-odd.c++', 'c', 'Notities.c'])]
    public function testAnOddExtensionStillOpens(string $fileName, ?string $extension, string $downloadName): void
    {
        $client = $this->moderator();
        $document = $this->document($fileName, ['name' => 'Notities']);

        $this->batch($client, '/admin/document', 'batchMoveToToledo', Document::class, [$document->getId()]);

        $item = static::getContainer()->get(EntityManagerInterface::class)->getRepository(ToledoItem::class)->findOneBy([]);
        $this->files[] = self::DOCUMENTS . 'toledo/' . $item->getFileName();
        self::assertSame($extension, $item->getExtension());
        self::assertSame($downloadName, ToledoFileStore::downloadName($item));
        $client->request('GET', 'https://localhost/admin/toledo-item');
        self::assertResponseIsSuccessful();
        $client->request('GET', 'https://localhost/admin/toledo-file/' . $item->getFileName());
        self::assertResponseIsSuccessful();
    }

    /** Reading the ACL of the original first fails on S3-compatible stores without GetObjectAcl. */
    public function testCopyingDoesNotReadTheVisibility(): void
    {
        $item = ToledoItem::file(CourseFactory::createOne(), 'Slides', 'pdf', 5);
        $storage = $this->createMock(FilesystemOperator::class);
        $storage->expects(self::once())->method('copy')
            ->with('origineel.pdf', 'toledo/' . $item->getFileName(), [Config::OPTION_RETAIN_VISIBILITY => false]);
        $store = new ToledoFileStore(
            $storage,
            static::getContainer()->get(PresignedUrlGenerator::class),
            new UriSigner('test'),
            $this->createStub(UrlGeneratorInterface::class),
            new NullLogger(),
            static::getContainer()->get(DocumentPreviewStore::class),
            $this->createStub(FilesystemOperator::class),
            static::getContainer()->get(StorageRangeReader::class),
        );

        $store->copyDocument('origineel.pdf', $item);
    }

    public function testModeratorsListOpenEditAndDeleteItems(): void
    {
        $client = $this->moderator();
        $entityManager = static::getContainer()->get(EntityManagerInterface::class);
        $course = CourseFactory::createOne();
        $file = ToledoItem::file($course, 'Slides', 'txt', 5, 'hash');
        $link = ToledoItem::link($course, 'Drive', 'https://example.com/map');
        $entityManager->persist($file);
        $entityManager->persist($link);
        $entityManager->flush();
        $path = self::DOCUMENTS . 'toledo/' . $file->getFileName();
        @mkdir(dirname($path));
        file_put_contents($path, 'Les 1');
        $this->files[] = $path;
        [$fileId, $linkId] = [$file->getId(), $link->getId()];

        $crawler = $client->request('GET', 'https://localhost/admin/toledo-item-pending');
        self::assertResponseIsSuccessful();
        self::assertCount(1, $crawler->filter('a[href="https://example.com/map"]'));
        self::assertCount(1, $crawler->filter('a[href="/admin/toledo-file/' . $file->getFileName() . '"]'));

        $client->request('GET', 'https://localhost/admin/toledo-file/' . $file->getFileName());
        self::assertResponseIsSuccessful();

        $client->request('GET', 'https://localhost/admin/toledo-item-pending/' . $linkId . '/edit');
        self::assertResponseIsSuccessful();
        $client->submitForm('Save changes', ['ToledoItem[title]' => 'Nieuwe titel']);
        self::assertResponseRedirects();

        $this->batch($client, '/admin/toledo-item-pending', 'batchDelete', ToledoItem::class, [$fileId]);
        $entityManager = static::getContainer()->get(EntityManagerInterface::class);
        $entityManager->clear();
        self::assertNull($entityManager->find(ToledoItem::class, $fileId));
        self::assertSame('Nieuwe titel', $entityManager->find(ToledoItem::class, $linkId)?->getTitle());
        self::assertFileDoesNotExist($path);
    }

    public function testTheTwoListsAndMovingBetweenThem(): void
    {
        $client = $this->moderator();
        $entityManager = static::getContainer()->get(EntityManagerInterface::class);
        $course = CourseFactory::createOne();
        $new = ToledoItem::link($course, 'Nog niet bekeken', 'https://example.com/nieuw');
        $reviewed = ToledoItem::link($course, 'Al goedgekeurd', 'https://example.com/oud')
            ->markReviewed(null, new DateTimeImmutable());
        $entityManager->persist($new);
        $entityManager->persist($reviewed);
        $entityManager->flush();
        [$newId, $reviewedId] = [$new->getId(), $reviewed->getId()];

        $client->request('GET', 'https://localhost/admin/toledo-item-pending');
        self::assertSelectorTextContains('table.datagrid', 'Nog niet bekeken');
        self::assertSelectorTextNotContains('table.datagrid', 'Al goedgekeurd');
        self::assertSelectorExists('a[href$="/admin/toledo-review"]');
        $client->request('GET', 'https://localhost/admin/toledo-item');
        self::assertSelectorTextContains('table.datagrid', 'Al goedgekeurd');
        self::assertSelectorTextNotContains('table.datagrid', 'Nog niet bekeken');

        $this->batch($client, '/admin/toledo-item-pending', 'batchChangeReview', ToledoItem::class, [$newId]);
        $this->batch($client, '/admin/toledo-item', 'batchChangeReview', ToledoItem::class, [$reviewedId]);

        $entityManager = static::getContainer()->get(EntityManagerInterface::class);
        $entityManager->clear();
        self::assertTrue($entityManager->find(ToledoItem::class, $newId)?->isReviewed());
        self::assertNotNull($entityManager->find(ToledoItem::class, $newId)->getReviewer());
        self::assertFalse($entityManager->find(ToledoItem::class, $reviewedId)?->isReviewed());
    }

    public function testTheMenuOpensRecentApprovedDocuments(): void
    {
        $client = $this->moderator();
        DocumentFactory::createOne(['name' => 'Oud document', 'under_review' => false, 'createdAt' => force(new DateTimeImmutable('-60 days'))]);
        DocumentFactory::createOne(['name' => 'Recent document', 'under_review' => false, 'createdAt' => force(new DateTimeImmutable('-1 day'))]);
        DocumentFactory::createOne(['name' => 'Wachtend document', 'under_review' => true, 'createdAt' => force(new DateTimeImmutable('-1 day'))]);

        $client->request('GET', 'https://localhost/admin/toledo-item');
        $client->clickLink('Move recent documents');

        self::assertResponseIsSuccessful();
        self::assertSelectorTextContains('table.datagrid', 'Recent document');
        self::assertSelectorTextNotContains('table.datagrid', 'Oud document');
        self::assertSelectorTextNotContains('table.datagrid', 'Wachtend document');
    }

    public function testStudentsCannotOpenItemsInTheAdmin(): void
    {
        $client = static::createClient();
        $client->loginUser(UserFactory::createOne(['roles' => [User::ROLE_USER]]));
        $client->request('GET', 'https://localhost/admin/toledo-item');
        self::assertResponseStatusCodeSame(403);
    }
}
