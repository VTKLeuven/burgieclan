<?php

namespace App\Tests\Service;

use App\Entity\Document;
use App\Factory\DocumentFactory;
use App\Message\GenerateDocumentPreview;
use App\MessageHandler\GenerateDocumentPreviewHandler;
use App\Repository\DocumentRepository;
use App\Service\DocumentPreview\ConversionFailedException;
use App\Service\DocumentPreview\DocumentPreviewStore;
use App\Service\DocumentPreview\GotenbergConverter;
use App\Tests\Api\ApiTestCase;
use Doctrine\ORM\EntityManagerInterface;
use League\Flysystem\FilesystemOperator;
use Psr\Log\NullLogger;
use Symfony\Component\Console\Tester\CommandTester;
use Symfony\Bundle\FrameworkBundle\Console\Application;
use Symfony\Component\HttpClient\MockHttpClient;
use Symfony\Component\HttpClient\Response\MockResponse;
use Symfony\Component\HttpFoundation\File\UploadedFile;
use Symfony\Component\Messenger\Envelope;
use Symfony\Component\Messenger\Event\WorkerMessageFailedEvent;
use Symfony\Component\Messenger\Stamp\RedeliveryStamp;
use Symfony\Component\Messenger\Transport\InMemory\InMemoryTransport;
use Symfony\Contracts\EventDispatcher\EventDispatcherInterface;

use function Zenstruck\Foundry\Persistence\refresh;
use function Zenstruck\Foundry\Persistence\save;

/**
 * PDF copies of office documents: queued on upload, made by the worker, handed out by
 * /api/documents/{id}/file-url?format=pdf, removed with their file.
 */
class DocumentPreviewTest extends ApiTestCase
{
    private const PDF = "%PDF-1.7\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF";

    /** @var string[] stored file names to remove from data/documents afterwards */
    private array $storedFiles = [];

    protected function tearDown(): void
    {
        foreach ($this->storedFiles as $name) {
            @unlink($this->documentsDir() . '/' . $name);
            self::getContainer()->get(DocumentPreviewStore::class)->delete($name);
        }
        $this->storedFiles = [];
        parent::tearDown();
    }

    public function testUploadingAnOfficeFileQueuesItsConversion(): void
    {
        $document = $this->uploadDocument('summary.docx');

        $this->assertSame(Document::PREVIEW_PENDING, $document->getPreviewStatus());
        $sent = $this->transport()->getSent();
        $this->assertCount(1, $sent);
        $message = $sent[0]->getMessage();
        $this->assertInstanceOf(GenerateDocumentPreview::class, $message);
        $this->assertSame($document->getId(), $message->documentId);
        $this->assertSame($document->getFileName(), $message->fileName);
    }

    public function testOtherFilesGetNoPreviewStatus(): void
    {
        $document = $this->uploadDocument('thesis.pdf', self::PDF);

        $this->assertNull($document->getPreviewStatus());
        $this->assertCount(0, $this->transport()->getSent());
    }

    public function testTheWorkerStoresThePdf(): void
    {
        $document = $this->uploadDocument('summary.docx');
        $requests = [];
        $handler = $this->handler(
            function (string $method, string $url) use (&$requests): MockResponse {
                $requests[] = [$method, $url];

                return new MockResponse(self::PDF, ['http_code' => 200]);
            }
        );

        $handler($this->transport()->getSent()[0]->getMessage());

        $this->assertSame([['POST', 'http://gotenberg.test/forms/libreoffice/convert']], $requests);
        refresh($document);
        $this->assertSame(Document::PREVIEW_READY, $document->getPreviewStatus());
        $this->assertSame(self::PDF, $this->previewContents((string) $document->getFileName()));
    }

    public function testAFileTheConverterRefusesIsMarkedFailed(): void
    {
        $document = $this->uploadDocument('broken.docx');
        $handler = $this->handler(fn() => new MockResponse('LibreOffice failed', ['http_code' => 400]));

        $handler($this->transport()->getSent()[0]->getMessage());

        refresh($document);
        $this->assertSame(Document::PREVIEW_FAILED, $document->getPreviewStatus());
        $this->assertNull($this->previewContents((string) $document->getFileName()));
    }

    public function testAConverterThatIsDownIsRetriedAndOnlyThenMarkedFailed(): void
    {
        $document = $this->uploadDocument('summary.pptx');
        $message = $this->transport()->getSent()[0]->getMessage();
        $handler = $this->handler(fn() => new MockResponse('busy', ['http_code' => 503]));

        try {
            $handler($message);
            $this->fail('A busy converter must make the message fail, so Messenger retries it.');
        } catch (ConversionFailedException $e) {
            $this->assertFalse($e->permanent);
        }
        refresh($document);
        $this->assertSame(Document::PREVIEW_PENDING, $document->getPreviewStatus());

        // Out of retries.
        self::getContainer()->get(EventDispatcherInterface::class)->dispatch(
            new WorkerMessageFailedEvent(new Envelope($message, [new RedeliveryStamp(2)]), 'async', $e)
        );
        refresh($document);
        $this->assertSame(Document::PREVIEW_FAILED, $document->getPreviewStatus());
    }

    public function testAConversionForAReplacedFileIsDropped(): void
    {
        $document = $this->uploadDocument('summary.docx');
        $message = new GenerateDocumentPreview((int) $document->getId(), 'some-earlier-file.docx');
        $handler = $this->handler(
            function (): MockResponse {
                $this->fail('Nothing should be converted.');
            }
        );

        $handler($message);

        refresh($document);
        $this->assertSame(Document::PREVIEW_PENDING, $document->getPreviewStatus());
    }

    public function testFileUrlHandsOutThePdfOnceItIsReady(): void
    {
        $document = $this->uploadDocument('summary.docx', name: 'Samenvatting H3');
        $headers = ['headers' => ['Authorization' => 'Bearer ' . $this->token]];
        $fileUrl = '/api/documents/' . $document->getId() . '/file-url?format=pdf&inline=1';

        // Taken before the first request: the browser reboots the kernel, and the in-memory queue with it.
        $message = $this->transport()->getSent()[0]->getMessage();

        $this->browser()->get($fileUrl, $headers)->assertStatus(404);

        $this->handler(fn() => new MockResponse(self::PDF))($message);

        $url = $this->browser()->get($fileUrl, $headers)->assertStatus(200)->json()->decoded()['url'];
        $this->assertStringStartsWith('/files/signed/' . $document->getFileName() . '/pdf?', $url);

        $this->browser()
            ->get($url)
            ->assertStatus(200)
            ->assertHeaderContains('Content-Type', 'application/pdf')
            ->assertHeaderContains('Content-Disposition', 'inline')
            ->assertHeaderContains('Content-Disposition', "filename*=utf-8''Samenvatting%20H3.pdf");

        // Signed for the copy, so it does not open the original, nor another document's copy.
        $this->browser()->get(str_replace('/pdf?', '?', $url))->assertStatus(403);
        $this->browser()->get('/files/signed/' . $document->getFileName() . '/pdf')->assertStatus(403);
    }

    public function testCookieRouteServesTheCopy(): void
    {
        $document = $this->uploadDocument('summary.docx');
        $this->handler(fn() => new MockResponse(self::PDF))($this->transport()->getSent()[0]->getMessage());

        // Followed through the redirect: on local storage it lands on the signed route.
        $this->browser()
            ->get(
                '/files/download/' . $document->getFileName() . '/pdf',
                [
                'headers' => ['Authorization' => 'Bearer ' . $this->token],
                ]
            )
            ->assertStatus(200)
            ->assertHeaderContains('Content-Type', 'application/pdf')
            ->assertHeaderContains('Content-Disposition', 'attachment');

        // Like the original, it needs a login.
        $this->browser()->get('/files/download/' . $document->getFileName() . '/pdf')->assertStatus(401);
    }

    public function testACopySharedByMigratedDocumentsIsServedForTheReadyOne(): void
    {
        // The Seafile import can put one stored file on several documents.
        DocumentFactory::createOne(
            [
            'file_name' => 'shared-notes-1.docx',
            'preview_status' => Document::PREVIEW_PENDING,
            'under_review' => false,
            ]
        );
        $ready = DocumentFactory::createOne(
            [
            'file_name' => 'shared-notes-1.docx',
            'preview_status' => Document::PREVIEW_READY,
            'under_review' => false,
            ]
        );
        $this->storedFiles[] = 'shared-notes-1.docx';
        /** @var FilesystemOperator $storage */
        $storage = self::getContainer()->get('previews.storage');
        $storage->write(DocumentPreviewStore::nameFor('shared-notes-1.docx'), self::PDF);

        $url = $this->browser()
            ->get(
                '/api/documents/' . $ready->getId() . '/file-url?format=pdf',
                [
                'headers' => ['Authorization' => 'Bearer ' . $this->token],
                ]
            )
            ->assertStatus(200)
            ->json()
            ->decoded()['url'];

        $this->browser()->get($url)->assertStatus(200)->assertHeaderContains('Content-Type', 'application/pdf');
    }

    public function testDeletingOneSharedDocumentKeepsTheCopyForTheOther(): void
    {
        $first = $this->uploadDocument('shared-notes.docx');
        $fileName = (string) $first->getFileName();
        $this->handler(fn() => new MockResponse(self::PDF))($this->transport()->getSent()[0]->getMessage());

        $second = DocumentFactory::createOne(
            [
                'file_name' => $fileName,
                'preview_status' => Document::PREVIEW_READY,
                'under_review' => false,
            ]
        );
        $this->assertNotNull($this->previewContents($fileName));

        $entityManager = self::getContainer()->get(EntityManagerInterface::class);
        $entityManager->remove($entityManager->find(Document::class, $first->getId()));
        $entityManager->flush();

        // Still referenced by the twin: the PDF copy stays put.
        $this->assertNotNull($this->previewContents($fileName));

        $entityManager->remove($entityManager->find(Document::class, $second->getId()));
        $entityManager->flush();

        // No document uses it anymore: now it is cleaned up.
        $this->assertNull($this->previewContents($fileName));
    }

    public function testSharedFileReusesExistingCopyWithoutReconverting(): void
    {
        $fileName = 'shared-reused-1.docx';
        $this->storedFiles[] = $fileName;
        /** @var FilesystemOperator $storage */
        $storage = self::getContainer()->get('previews.storage');
        $storage->write(DocumentPreviewStore::nameFor($fileName), self::PDF);

        $pending = DocumentFactory::createOne(
            [
                'file_name' => $fileName,
                'preview_status' => Document::PREVIEW_PENDING,
                'under_review' => false,
            ]
        );

        $handler = $this->handler(
            function (): MockResponse {
                $this->fail('Existing PDF copy should be reused without calling Gotenberg.');
            }
        );
        $handler(new GenerateDocumentPreview((int) $pending->getId(), $fileName));

        refresh($pending);
        $this->assertSame(Document::PREVIEW_READY, $pending->getPreviewStatus());
    }

    public function testDownloadingThePdfCopyCountsAsADownloadButPreviewingDoesNot(): void
    {
        $document = $this->uploadDocument('summary.docx');
        $this->handler(fn() => new MockResponse(self::PDF))($this->transport()->getSent()[0]->getMessage());
        $auth = ['headers' => ['Authorization' => 'Bearer ' . $this->token]];

        // Inline preview link does not count.
        $inlineUrl = $this->browser()
            ->get('/api/documents/' . $document->getId() . '/file-url?format=pdf&inline=1', $auth)
            ->assertStatus(200)
            ->json()
            ->decoded()['url'];
        $this->browser()->get($inlineUrl)->assertStatus(200);
        $this->browser()
            ->get('/files/download/' . $document->getFileName() . '/pdf?inline=1', $auth)
            ->assertStatus(200);

        // "Download as PDF" counts once; following the signed link does not count again.
        $downloadUrl = $this->browser()
            ->get('/api/documents/' . $document->getId() . '/file-url?format=pdf', $auth)
            ->assertStatus(200)
            ->json()
            ->decoded()['url'];
        $this->browser()->get($downloadUrl)->assertStatus(200);

        // Direct cookie/bearer PDF download counts too.
        $this->browser()->get('/files/download/' . $document->getFileName() . '/pdf', $auth)->assertStatus(200);

        $this->browser()
            ->get('/api/documents/' . $document->getId(), $auth)
            ->assertStatus(200)
            ->assertJsonMatches('downloadCount', 2);
    }

    public function testReplacingOrDeletingTheFileRemovesItsCopy(): void
    {
        $document = $this->uploadDocument('summary.docx');
        $this->handler(fn() => new MockResponse(self::PDF))($this->transport()->getSent()[0]->getMessage());
        $oldName = (string) $document->getFileName();
        $this->assertNotNull($this->previewContents($oldName));

        $document->setFile($this->uploadedFile('thesis.pdf', self::PDF));
        save($document);
        $this->storedFiles[] = (string) $document->getFileName();

        $this->assertNull($this->previewContents($oldName));
        $this->assertNull($document->getPreviewStatus());

        $document->setFile($this->uploadedFile('slides.odp'));
        save($document);
        $this->storedFiles[] = (string) $document->getFileName();
        $this->handler(fn() => new MockResponse(self::PDF))($this->transport()->getSent()[1]->getMessage());
        $name = (string) $document->getFileName();
        $this->assertNotNull($this->previewContents($name));

        $entityManager = self::getContainer()->get(EntityManagerInterface::class);
        $entityManager->remove($entityManager->find(Document::class, $document->getId()));
        $entityManager->flush();

        $this->assertNull($this->previewContents($name));
    }

    public function testBackfillQueuesOfficeDocumentsWithoutACopy(): void
    {
        $old = DocumentFactory::createOne(['file_name' => 'old-notes-1.docx']);
        DocumentFactory::createOne(['file_name' => 'old-sheet-1.xlsx']);
        DocumentFactory::createOne(['file_name' => 'old-thesis-1.pdf']);
        $failed = DocumentFactory::createOne(
            [
            'file_name' => 'old-slides-1.pptx',
            'preview_status' => Document::PREVIEW_FAILED,
            ]
        );

        $tester = new CommandTester((new Application(self::$kernel))->find('app:documents:generate-previews'));

        $tester->execute(['--dry-run' => true]);
        $this->assertStringContainsString('1 document(s) would be queued', $tester->getDisplay());
        $this->assertCount(0, $this->transport()->getSent());

        $tester->execute(['--failed' => true]);
        $this->assertStringContainsString('2 document(s) queued', $tester->getDisplay());
        $queued = array_map(
            static function (Envelope $envelope): int {
                $message = $envelope->getMessage();
                self::assertInstanceOf(GenerateDocumentPreview::class, $message);

                return $message->documentId;
            },
            $this->transport()->getSent(),
        );
        sort($queued);
        $this->assertSame([$old->getId(), $failed->getId()], $queued);
        refresh($old);
        $this->assertSame(Document::PREVIEW_PENDING, $old->getPreviewStatus());
    }

    private function uploadDocument(
        string $originalName,
        string $contents = 'PK office file',
        string $name = 'Test document',
    ): Document {
        $document = DocumentFactory::new()->withoutPersisting()->create(['name' => $name, 'under_review' => false]);
        $document->setFile($this->uploadedFile($originalName, $contents));
        save($document);
        $this->storedFiles[] = (string) $document->getFileName();

        return $document;
    }

    private function uploadedFile(string $originalName, string $contents = 'PK office file'): UploadedFile
    {
        $path = tempnam(sys_get_temp_dir(), 'preview_');
        file_put_contents($path, $contents);

        return new UploadedFile($path, $originalName, null, null, true);
    }

    /**
     * @param callable(string, string, array<string, mixed>): MockResponse $respond
     */
    private function handler(callable $respond): GenerateDocumentPreviewHandler
    {
        $container = self::getContainer();

        return new GenerateDocumentPreviewHandler(
            $container->get(DocumentRepository::class),
            $container->get(EntityManagerInterface::class),
            new GotenbergConverter(new MockHttpClient($respond), 'http://gotenberg.test'),
            $container->get(DocumentPreviewStore::class),
            $container->get('default.storage'),
            new NullLogger(),
        );
    }

    private function previewContents(string $fileName): ?string
    {
        /** @var FilesystemOperator $storage */
        $storage = self::getContainer()->get('previews.storage');
        $name = DocumentPreviewStore::nameFor($fileName);

        return $storage->fileExists($name) ? $storage->read($name) : null;
    }

    private function transport(): InMemoryTransport
    {
        return self::getContainer()->get('messenger.transport.async');
    }

    private function documentsDir(): string
    {
        return \dirname(__DIR__, 2) . '/data/documents';
    }
}
