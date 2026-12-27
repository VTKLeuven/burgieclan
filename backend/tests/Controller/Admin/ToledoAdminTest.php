<?php

namespace App\Tests\Controller\Admin;

use App\Entity\Document;
use App\Entity\ToledoItem;
use App\Entity\User;
use App\Factory\CourseFactory;
use App\Factory\DocumentCommentFactory;
use App\Factory\DocumentFactory;
use App\Factory\UserFactory;
use DateTimeImmutable;
use Doctrine\ORM\EntityManagerInterface;
use PHPUnit\Framework\Attributes\DataProvider;
use Symfony\Bundle\FrameworkBundle\KernelBrowser;
use Symfony\Bundle\FrameworkBundle\Test\WebTestCase;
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
        self::assertStringEqualsFile($path, 'Les van toledo-test-move.pdf');
        self::assertFileDoesNotExist(self::DOCUMENTS . 'toledo-test-move.pdf');
        self::assertFileExists(self::DOCUMENTS . 'toledo-test-keep.pdf');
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

        $crawler = $client->request('GET', 'https://localhost/admin/toledo-item');
        self::assertResponseIsSuccessful();
        self::assertCount(1, $crawler->filter('a[href="https://example.com/map"]'));
        self::assertCount(1, $crawler->filter('a[href="/admin/toledo-file/' . $file->getFileName() . '"]'));

        $client->request('GET', 'https://localhost/admin/toledo-file/' . $file->getFileName());
        self::assertResponseIsSuccessful();

        $client->request('GET', 'https://localhost/admin/toledo-item/' . $linkId . '/edit');
        self::assertResponseIsSuccessful();
        $client->submitForm('Save changes', ['ToledoItem[title]' => 'Nieuwe titel']);
        self::assertResponseRedirects();

        $this->batch($client, '/admin/toledo-item', 'batchDelete', ToledoItem::class, [$fileId]);
        $entityManager = static::getContainer()->get(EntityManagerInterface::class);
        $entityManager->clear();
        self::assertNull($entityManager->find(ToledoItem::class, $fileId));
        self::assertSame('Nieuwe titel', $entityManager->find(ToledoItem::class, $linkId)?->getTitle());
        self::assertFileDoesNotExist($path);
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
