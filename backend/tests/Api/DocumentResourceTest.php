<?php

namespace App\Tests\Api;

use App\Factory\CourseFactory;
use App\Factory\DocumentCategoryFactory;
use App\Factory\DocumentFactory;
use App\Factory\TagFactory;
use App\Factory\UserFactory;
use PHPUnit\Framework\Attributes\DataProvider;
use Symfony\Component\HttpFoundation\File\UploadedFile;
use Zenstruck\Browser\HttpOptions;

use function Zenstruck\Foundry\Persistence\refresh;
use function Zenstruck\Foundry\Persistence\save;

class DocumentResourceTest extends ApiTestCase
{
    public function testGetCollectionOfDocuments(): void
    {
        DocumentFactory::createMany(
            5,
            [
                'anonymous' => false,
            ]
        );
        $json = $this->browser()
            ->get(
                '/api/documents',
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertJson()
            ->assertJsonMatches('"hydra:totalItems"', 5)
            ->assertJsonMatches('length("hydra:member")', 5)
            ->json();

        $this->assertEqualsCanonicalizing(
            [
                '@id',
                '@type',
                'name',
                'course',
                'category',
                'year',
                'under_review',
                'anonymous',
                'ai_generated',
                'canDelete',
                'outdated',
                'contentUrl',
                'mimetype',
                'filename',
                'downloadCount',
                'creator',
                'createdAt',
                'updatedAt',
                'tags',
                'parts',
            ],
            array_keys($json->decoded()['hydra:member'][0])
        );
    }

    public function testNamesSortTheWayPeopleCount(): void
    {
        foreach (['Oefenzitting 10', 'Oefenzitting 2', 'Oefenzitting 1', 'Oefenzitting 11'] as $name) {
            DocumentFactory::createOne(['name' => $name, 'under_review' => false]);
        }

        $documents = $this->browser()
            ->get('/api/documents?order[name]=asc', ['headers' => ['Authorization' => 'Bearer ' . $this->token]])
            ->assertSuccessful()
            ->json()->decoded()['hydra:member'];

        $this->assertSame(['Oefenzitting 1', 'Oefenzitting 2', 'Oefenzitting 10', 'Oefenzitting 11'], array_column($documents, 'name'));
    }

    public function testDocumentsMadeWithAiCanBeListedLast(): void
    {
        DocumentFactory::createOne(['name' => 'A voorbeeldexamen', 'ai_generated' => true, 'under_review' => false]);
        DocumentFactory::createOne(['name' => 'B januari 2024', 'under_review' => false]);

        $documents = $this->browser()
            ->get('/api/documents?order[ai_generated]=asc&order[name]=asc', ['headers' => ['Authorization' => 'Bearer ' . $this->token]])
            ->assertSuccessful()
            ->json()->decoded()['hydra:member'];

        $this->assertSame([false, true], array_column($documents, 'ai_generated'));
        $this->assertSame('B januari 2024', $documents[0]['name']);
    }

    public function testGetCollectionOfAnonymousDocuments(): void
    {
        DocumentFactory::createMany(
            5,
            [
                'anonymous' => true,
            ]
        );
        $json = $this->browser()
            ->get(
                '/api/documents',
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertJson()
            ->assertJsonMatches('"hydra:totalItems"', 5)
            ->assertJsonMatches('length("hydra:member")', 5)
            ->json();
        $this->assertEqualsCanonicalizing(
            [
                '@id',
                '@type',
                'name',
                'course',
                'category',
                'year',
                'under_review',
                'anonymous',
                'ai_generated',
                'canDelete',
                'outdated',
                'contentUrl',
                'mimetype',
                'filename',
                'downloadCount',
                'createdAt',
                'updatedAt',
                'tags',
                'parts',
            ],
            array_keys($json->decoded()['hydra:member'][0])
        ); // Notice that creator is not included in the response.
    }

    public function testGetCollectionCanDeferFileMetadata(): void
    {
        $document = DocumentFactory::createOne(['anonymous' => false]);

        $json = $this->browser()
            ->get(
                '/api/documents?includeFileMetadata=false',
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertStatus(200)
            ->assertJson()
            ->json()->decoded();

        $matchingDocuments = array_values(
            array_filter(
                $json['hydra:member'],
                fn(array $item): bool => $item['@id'] === '/api/documents/' . $document->getId()
            )
        );
        $responseDocument = $matchingDocuments[0];

        $this->assertSame($document->getName(), $responseDocument['name']);

        // What deferring actually saves is the filesystem work: resolving a path, sniffing a
        // MIME type and reading a size, once per row. The content URL is a string built from
        // the stored filename, so it stays - a row needs it to offer "open in the browser".
        $this->assertNotNull($responseDocument['contentUrl'] ?? null);
        $this->assertNull($responseDocument['mimetype'] ?? null);
        $this->assertNull($responseDocument['filename'] ?? null);
        $this->assertNull($responseDocument['fileSize'] ?? null);
    }

    public function testGetOneDocument(): void
    {
        $document = DocumentFactory::createOne(
            [
                'anonymous' => false,
                'under_review' => false,
            ]
        );

        $this->browser()
            ->get(
                '/api/documents/' . $document->getId(),
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertJson()
            ->assertJsonMatches('"@id"', '/api/documents/' . $document->getId())
            ->assertJsonMatches('anonymous', false);
    }

    public function testGetOneAnonymousDocument(): void
    {
        $document = DocumentFactory::createOne(
            [
                'anonymous' => true,
                'under_review' => false,
            ]
        );

        $this->browser()
            ->get(
                '/api/documents/' . $document->getId(),
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertJson()
            ->assertJsonMatches('"@id"', '/api/documents/' . $document->getId())
            ->assertJsonMatches('anonymous', true)
            ->assertJsonMatches('creator', null);
    }

    public function testGetDocumentFilterByName(): void
    {
        $document1 = DocumentFactory::createOne(
            [
                'name' => 'document1',
            ]
        );

        $document2 = DocumentFactory::createOne(
            [
                'name' => 'document2',
            ]
        );

        $document3 = DocumentFactory::createOne(
            [
                'name' => 'document3',
            ]
        );

        DocumentFactory::createMany(5);

        $this->browser()
            ->get(
                '/api/documents?name=document2',
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertJson()
            ->assertJsonMatches('"hydra:totalItems"', 1)
            ->assertJsonMatches('length("hydra:member")', 1)
            ->get(
                '/api/documents?name=document',
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertJson()
            ->assertJsonMatches('"hydra:totalItems"', 3)
            ->assertJsonMatches('length("hydra:member")', 3);
    }

    public function testGetDocumentFilterByUnderReview(): void
    {
        DocumentFactory::createMany(
            3,
            [
                'under_review' => true,
            ]
        );
        DocumentFactory::createMany(
            5,
            [
                'under_review' => false,
            ]
        );

        $this->browser()
            ->get(
                '/api/documents?under_review=true',
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertJson()
            ->assertJsonMatches('"hydra:totalItems"', 3)
            ->assertJsonMatches('length("hydra:member")', 3)
            ->get(
                '/api/documents?under_review=false',
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertJson()
            ->assertJsonMatches('"hydra:totalItems"', 5)
            ->assertJsonMatches('length("hydra:member")', 5);
    }

    public function testGetDocumentFilterByCourse(): void
    {
        $course1 = CourseFactory::createOne();
        $course2 = CourseFactory::createOne();
        DocumentFactory::createMany(
            1,
            [
                'course' => $course1,
            ]
        );
        DocumentFactory::createMany(
            2,
            [
                'course' => $course2,
            ]
        );
        DocumentFactory::createMany(
            5,
            [
                'course' => CourseFactory::createOne(),
            ]
        );

        $this->browser()
            ->get(
                '/api/documents?course=/api/courses/' . $course1->getId(),
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertJson()
            ->assertJsonMatches('"hydra:totalItems"', 1)
            ->assertJsonMatches('length("hydra:member")', 1)
            ->get(
                '/api/documents?course[]=/api/courses/' . $course1->getId() .
                    '&course[]=/api/courses/' . $course2->getId(),
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertJson()
            ->assertJsonMatches('"hydra:totalItems"', 3)
            ->assertJsonMatches('length("hydra:member")', 3)
            ->get(
                '/api/documents',
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertJson()
            ->assertJsonMatches('"hydra:totalItems"', 8)
            ->assertJsonMatches('length("hydra:member")', 8);
    }

    public function testGetDocumentFilterByCategory(): void
    {
        $category1 = DocumentCategoryFactory::createOne();
        $category2 = DocumentCategoryFactory::createOne();
        DocumentFactory::createMany(
            1,
            [
                'category' => $category1,
            ]
        );
        DocumentFactory::createMany(
            2,
            [
                'category' => $category2,
            ]
        );
        DocumentFactory::createMany(
            5,
            [
                'category' => DocumentCategoryFactory::createOne(),
            ]
        );

        $this->browser()
            ->get(
                '/api/documents?category=/api/document_categories/' . $category1->getId(),
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertJson()
            ->assertJsonMatches('"hydra:totalItems"', 1)
            ->assertJsonMatches('length("hydra:member")', 1)
            ->get(
                '/api/documents?category[]=/api/document_categories/' . $category1->getId() .
                    '&category[]=/api/document_categories/' . $category2->getId(),
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertJson()
            ->assertJsonMatches('"hydra:totalItems"', 3)
            ->assertJsonMatches('length("hydra:member")', 3)
            ->get(
                '/api/documents',
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertJson()
            ->assertJsonMatches('"hydra:totalItems"', 8)
            ->assertJsonMatches('length("hydra:member")', 8);
    }

    public function testGetDocumentFilterByCreator(): void
    {
        $user1 = UserFactory::createOne();
        $user2 = UserFactory::createOne();
        DocumentFactory::createMany(
            1,
            [
                'creator' => $user1,
                'anonymous' => false,
                'under_review' => false, // Only non-under-review documents are returned (except if the user is the creator)
            ]
        );
        DocumentFactory::createMany(
            2,
            [
                'creator' => $user2,
                'anonymous' => false,
                'under_review' => false,
            ]
        );
        DocumentFactory::createMany(
            5,
            [
                'creator' => UserFactory::createOne(),
                'anonymous' => false,
                'under_review' => false,
            ]
        );

        $this->browser()
            ->get(
                '/api/documents?creator=/api/users/' . $user1->getId(),
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertJson()
            ->assertJsonMatches('"hydra:totalItems"', 1)
            ->assertJsonMatches('length("hydra:member")', 1)
            ->get(
                '/api/documents?creator[]=/api/users/' . $user1->getId() .
                    '&creator[]=/api/users/' . $user2->getId(),
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertJson()
            ->assertJsonMatches('"hydra:totalItems"', 3)
            ->assertJsonMatches('length("hydra:member")', 3)
            ->get(
                '/api/documents',
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertJson()
            ->assertJsonMatches('"hydra:totalItems"', 8)
            ->assertJsonMatches('length("hydra:member")', 8);
    }

    public function testGetDocumentFilterByYear(): void
    {
        DocumentFactory::createMany(
            1,
            [
                'year' => '2024 - 2025',
            ]
        );
        DocumentFactory::createMany(
            1,
            [
                'year' => '2025 - 2026',
            ]
        );
        DocumentFactory::createMany(
            5,
            [
                'year' => '2026 - 2027',
            ]
        );

        $this->browser()
            ->get(
                '/api/documents?year=2024 - 2025',
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertJson()
            ->assertJsonMatches('"hydra:totalItems"', 1)
            ->assertJsonMatches('length("hydra:member")', 1)
            ->get(
                '/api/documents?year=24',
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertJson()
            ->assertJsonMatches('"hydra:totalItems"', 1)
            ->assertJsonMatches('length("hydra:member")', 1)
            ->get(
                '/api/documents?year=25',
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertJson()
            ->assertJsonMatches('"hydra:totalItems"', 2)
            ->assertJsonMatches('length("hydra:member")', 2)
            ->get(
                '/api/documents?year=26',
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertJson()
            ->assertJsonMatches('"hydra:totalItems"', 6)
            ->assertJsonMatches('length("hydra:member")', 6);
    }

    public function testPostToCreateDocument(): void
    {
        $course = CourseFactory::createOne();
        $category = DocumentCategoryFactory::createOne();

        // Create copy of file in system tmp directory
        $filePath = tempnam(sys_get_temp_dir(), uniqid());
        $img = file_get_contents(__DIR__ . '/../../public/image-for-test.png');
        file_put_contents($filePath, $img);
        $file = new UploadedFile($filePath, 'image-for-test.png');

        $json = $this->browser()
            ->post(
                '/api/documents',
                [
                    'headers' => [
                        'Content-Type' => 'multipart/form-data',
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertStatus(400)
            ->post(
                '/api/documents',
                [
                    'headers' => [
                        'Content-Type' => 'multipart/form-data',
                        'Authorization' => 'Bearer ' . $this->token
                    ],
                    'body' => [
                        'name' => 'Document name',
                        'course' => '/api/courses/' . $course->getId(),
                        'category' => '/api/document_categories/' . $category->getId(),
                        'under_review' => true,
                        'anonymous' => true,
                    ],
                    'files' => [
                        'file' => $file,
                    ],
                ]
            )
            ->assertStatus(201)
            ->assertJsonMatches('name', 'Document name')
            ->json();

        $contentUrl = $json->decoded()['contentUrl'] ?? null;
        if ($contentUrl) {
            $array = explode('/', $contentUrl);
            $filename = end($array);
            $target = __DIR__ . '/../../data/documents/' . $filename;
            if (is_file($target)) {
                unlink($target);
            }
        }
    }

    /**
     * Test that an anonymous document does not have a creator field in the GET-response
     * (it should always have one just when GET is called when anonymous, it should give
     * no creator field (deleted inside DocumentApiProvider)).
     */
    public function testAnonymousDocumentDoesNotHaveCreator(): void
    {
        $document = DocumentFactory::createOne(
            [
                'anonymous' => true,
                'under_review' => false,
                'creator' => UserFactory::createOne(),
            ]
        );

        $json = $this->browser()
            ->get(
                '/api/documents/' . $document->getId(),
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertJson()
            ->assertJsonMatches('"@id"', '/api/documents/' . $document->getId())
            ->json();

        $this->assertArrayNotHasKey('creator', $json->decoded());

        // Check that if the creator is set to non-anonymous later on, the creator is given in the GET-response.
        refresh($document);
        $document->setAnonymous(false);
        save($document);

        $json = $this->browser()
            ->get(
                '/api/documents/' . $document->getId(),
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertJson()
            ->assertJsonMatches('"@id"', '/api/documents/' . $document->getId())
            ->json();

        $this->assertArrayHasKey('creator', $json->decoded());
    }

    public function testGetDocumentReturnsCorrectMimeType(): void
    {
        // Create a temporary file with minimal PDF content
        $tempFile = tempnam(sys_get_temp_dir(), 'test_') . '.pdf';
        $pdfContent = "%PDF-1.7\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF";
        file_put_contents($tempFile, $pdfContent);

        // Create an actual uploaded file
        $uploadedFile = new UploadedFile(
            $tempFile,
            'test.pdf',
            'application/pdf',
            null,
            true
        );

        // Create document through normal upload process
        $document = DocumentFactory::new()->withoutPersisting()->create(['under_review' => false]);
        $document->setFile($uploadedFile);
        save($document);

        $this->browser()
            ->get(
                '/api/documents/' . $document->getId(),
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertJson()
            ->assertJsonMatches('mimetype', 'application/pdf');

        // Safe cleanup of temp file
        if (file_exists($tempFile)) {
            unlink($tempFile);
        }

        // Also cleanup the uploaded file from the data/documents directory
        $filename = $document->getFileName();
        if ($filename) {
            $uploadedPath = __DIR__ . '/../../data/documents/' . $filename;
            if (file_exists($uploadedPath)) {
                unlink($uploadedPath);
            }
        }
    }

    public function testGetCollectionReturnsCorrectMimeTypes(): void
    {
        // Create temp files
        $pdfTempFile = tempnam(sys_get_temp_dir(), 'test_') . '.pdf';
        $txtTempFile = tempnam(sys_get_temp_dir(), 'test_') . '.txt';

        // Create minimal valid PDF content
        $pdfContent = "%PDF-1.7\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF";
        file_put_contents($pdfTempFile, $pdfContent);
        file_put_contents($txtTempFile, 'Text content');

        // Create actual uploaded files
        $pdfFile = new UploadedFile(
            $pdfTempFile,
            'document.pdf',
            'application/pdf',
            null,
            true
        );

        $txtFile = new UploadedFile(
            $txtTempFile,
            'notes.txt',
            'text/plain',
            null,
            true
        );

        // Create documents with actual files
        $pdfDocument = DocumentFactory::new()->withoutPersisting()->create();
        $pdfDocument->setFile($pdfFile);
        save($pdfDocument);

        $txtDocument = DocumentFactory::new()->withoutPersisting()->create();
        $txtDocument->setFile($txtFile);
        save($txtDocument);

        $json = $this->browser()
            ->get(
                '/api/documents',
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertJson()
            ->json();

        $documents = $json->decoded()['hydra:member'];

        // Find our test documents
        $pdfResponse = null;
        $txtResponse = null;
        foreach ($documents as $doc) {
            if ($doc['@id'] === '/api/documents/' . $pdfDocument->getId()) {
                $pdfResponse = $doc;
            }
            if ($doc['@id'] === '/api/documents/' . $txtDocument->getId()) {
                $txtResponse = $doc;
            }
        }

        // Assert mime types
        $this->assertNotNull($pdfResponse, 'PDF document not found in collection');
        $this->assertNotNull($txtResponse, 'Text document not found in collection');
        $this->assertEquals('application/pdf', $pdfResponse['mimetype']);
        $this->assertEquals('text/plain', $txtResponse['mimetype']);

        // Safe cleanup of temp files
        if (file_exists($pdfTempFile)) {
            unlink($pdfTempFile);
        }
        if (file_exists($txtTempFile)) {
            unlink($txtTempFile);
        }

        // Cleanup uploaded files from the data/documents directory
        foreach ($documents as $doc) {
            if (!empty($doc['filename'])) {
                $uploadedPath = __DIR__ . '/../../data/documents/' . $doc['filename'];
                if (file_exists($uploadedPath)) {
                    unlink($uploadedPath);
                }
            }
        }
    }

    /**
     * Test that a non-anonymous document has a creator field in the GET-response.
     */
    public function testNonAnonymousDocumentHasCreator(): void
    {
        $document = DocumentFactory::createOne(
            [
                'anonymous' => false,
                'under_review' => false,
            ]
        );

        $json = $this->browser()
            ->get(
                '/api/documents/' . $document->getId(),
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertJson()
            ->assertJsonMatches('"@id"', '/api/documents/' . $document->getId())
            ->json();

        $this->assertArrayHasKey('creator', $json->decoded());

        // Check that if the creator is set to anonymous later on, no creator field is given on GET.
        refresh($document);
        $document->setAnonymous(true);
        save($document);

        $json = $this->browser()
            ->get(
                '/api/documents/' . $document->getId(),
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertJson()
            ->assertJsonMatches('"@id"', '/api/documents/' . $document->getId())
            ->json();

        $this->assertArrayNotHasKey('creator', $json->decoded());
    }

    public function testGetDocumentFilterByTags(): void
    {
        // Create specific tags we can reference later
        $tagPython = TagFactory::createOne(['name' => 'python']);
        $tagJavascript = TagFactory::createOne(['name' => 'javascript']);
        $tagPHP = TagFactory::createOne(['name' => 'php']);

        // Create documents with different tag combinations
        DocumentFactory::createOne(
            [
                'tags' => [$tagPython],
                'under_review' => false,
            ]
        );

        DocumentFactory::createOne(
            [
                'tags' => [$tagJavascript],
                'under_review' => false,
            ]
        );

        DocumentFactory::createOne(
            [
                'tags' => [$tagPHP],
                'under_review' => false,
            ]
        );

        DocumentFactory::createOne(
            [
                'tags' => [$tagPython, $tagJavascript],
                'under_review' => false,
            ]
        );

        DocumentFactory::createOne(
            [
                'tags' => [$tagJavascript, $tagPHP, $tagPython],
                'under_review' => false,
            ]
        );

        // Create documents without tags
        DocumentFactory::createMany(
            3,
            [
                'tags' => [],
                'under_review' => false,
            ]
        );

        // Test filtering by single tag name (exact match)
        $this->browser()
            ->get(
                '/api/documents?tags.name=python',
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertJson()
            ->assertJsonMatches('"hydra:totalItems"', 3)
            ->assertJsonMatches('length("hydra:member")', 3);

        // Test filtering by partial tag name (using ipartial strategy)
        $this->browser()
            ->get(
                '/api/documents?tags.name=py',
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertJson()
            ->assertJsonMatches('"hydra:totalItems"', 3)
            ->assertJsonMatches('length("hydra:member")', 3);

        // Test filtering by multiple tag names
        $this->browser()
            ->get(
                '/api/documents?tags.name[]=python&tags.name[]=javascript',
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertJson()
            ->assertJsonMatches('"hydra:totalItems"', 2)
            ->assertJsonMatches('length("hydra:member")', 2);

        // Test filtering by tag IRI
        $this->browser()
            ->get(
                '/api/documents?tags=/api/tags/' . $tagPHP->getId(),
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertJson()
            ->assertJsonMatches('"hydra:totalItems"', 2)
            ->assertJsonMatches('length("hydra:member")', 2);

        // Test filtering by multiple tag IRIs
        $this->browser()
            ->get(
                '/api/documents?tags[]=/api/tags/' . $tagPython->getId() .
                    '&tags[]=/api/tags/' . $tagPHP->getId(),
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertJson()
            ->assertJsonMatches('"hydra:totalItems"', 1)
            ->assertJsonMatches('length("hydra:member")', 1);

        // Verify total count without filters
        $this->browser()
            ->get(
                '/api/documents',
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertJson()
            ->assertJsonMatches('"hydra:totalItems"', 8)
            ->assertJsonMatches('length("hydra:member")', 8);
    }

    public function testCreateDocumentWithTags(): void
    {
        $course = CourseFactory::createOne();
        $category = DocumentCategoryFactory::createOne();

        $existingTag = TagFactory::createOne(['name' => 'Existing Tag']);

        // Create copy of file in system tmp directory
        $filePath = tempnam(sys_get_temp_dir(), uniqid());
        $img = file_get_contents(__DIR__ . '/../../public/image-for-test.png');
        file_put_contents($filePath, $img);
        $file = new UploadedFile($filePath, 'image-for-test.png');

        // Create document with tags
        $json = $this->browser()
            ->post(
                '/api/documents',
                [
                    'headers' => [
                        'Content-Type' => 'multipart/form-data',
                        'Authorization' => 'Bearer ' . $this->token
                    ],
                    'body' => [
                        'name' => 'Document with tags',
                        'course' => '/api/courses/' . $course->getId(),
                        'category' => '/api/document_categories/' . $category->getId(),
                        'anonymous' => false,
                        'tags' => ['/api/tags/' . $existingTag->getId()],
                    ],
                    'files' => [
                        'file' => $file,
                    ],
                ]
            )
            ->assertStatus(201)
            ->assertJsonMatches('name', 'Document with tags')
            ->assertJsonMatches('length("tags")', 1)
            ->json()->decoded();

        $documentIRI = $json['@id'];

        // Verify the tag association in the document
        $response = $this->browser()
            ->get(
                $documentIRI,
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertStatus(200)
            ->assertJson()
            ->json()->decoded();

        $tagIRIs = array_map(
            function ($tag) {
                return $tag['@id'];
            },
            $response['tags']
        );
        $this->assertContains('/api/tags/' . $existingTag->getId(), $tagIRIs);

        // An embedded tag must carry its name, not just its IRI - the frontend renders
        // the name as a chip. Mapping a tag at MAX_DEPTH 0 skips populate() and leaves
        // this null while every IRI assertion above still passes.
        $tagNames = array_map(
            function ($tag) {
                return $tag['name'] ?? null;
            },
            $response['tags']
        );
        $this->assertContains($existingTag->getName(), $tagNames);

        // Also verify the document is findable by that tag. TagApi does not expose
        // its documents - a tag can hold tens of thousands of them - so the
        // supported direction is the documents collection filtered by tag.
        $filtered = $this->browser()
            ->get(
                '/api/documents?tags[]=/api/tags/' . $existingTag->getId(),
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertStatus(200)
            ->assertJson()
            ->json()->decoded();

        $documentIRIsForTag = array_map(
            function ($doc) {
                return $doc['@id'];
            },
            $filtered['member'] ?? $filtered['hydra:member'] ?? []
        );
        $this->assertContains($documentIRI, $documentIRIsForTag);

        // Clean up the file
        $contentUrl = $json['contentUrl'] ?? null;
        if ($contentUrl) {
            $array = explode('/', $contentUrl);
            $filename = end($array);
            $target = __DIR__ . '/../../data/documents/' . $filename;
            if (is_file($target)) {
                unlink($target);
            }
        }
    }

    public function testCreateDocumentWithMultipleTags(): void
    {
        $course = CourseFactory::createOne();
        $category = DocumentCategoryFactory::createOne();

        $tag1 = TagFactory::createOne(['name' => 'Tag One']);
        $tag2 = TagFactory::createOne(['name' => 'Tag Two']);

        // Create copy of file in system tmp directory
        $filePath = tempnam(sys_get_temp_dir(), uniqid());
        $img = file_get_contents(__DIR__ . '/../../public/image-for-test.png');
        file_put_contents($filePath, $img);
        $file = new UploadedFile($filePath, 'image-for-test.png');

        // Create document with multiple tags
        $json = $this->browser()
            ->post(
                '/api/documents',
                [
                    'headers' => [
                        'Content-Type' => 'multipart/form-data',
                        'Authorization' => 'Bearer ' . $this->token
                    ],
                    'body' => [
                        'name' => 'Document with multiple tags',
                        'course' => '/api/courses/' . $course->getId(),
                        'category' => '/api/document_categories/' . $category->getId(),
                        'anonymous' => false,
                        // Use array of tags
                        'tags' => [
                            '/api/tags/' . $tag1->getId(),
                            '/api/tags/' . $tag2->getId()
                        ],
                    ],
                    'files' => [
                        'file' => $file,
                    ],
                ]
            )
            ->assertStatus(201)
            ->assertJsonMatches('name', 'Document with multiple tags')
            ->assertJsonMatches('length("tags")', 2)
            ->json()->decoded();

        $documentIRI = $json['@id'];

        // Verify the tag associations in the document
        $response = $this->browser()
            ->get(
                $documentIRI,
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertStatus(200)
            ->assertJson()
            ->json()->decoded();

        $tagIRIs = array_map(
            function ($tag) {
                return $tag['@id'];
            },
            $response['tags']
        );

        $this->assertContains('/api/tags/' . $tag1->getId(), $tagIRIs);
        $this->assertContains('/api/tags/' . $tag2->getId(), $tagIRIs);

        // Clean up the file
        $contentUrl = $json['contentUrl'] ?? null;
        if ($contentUrl) {
            $array = explode('/', $contentUrl);
            $filename = end($array);
            $target = __DIR__ . '/../../data/documents/' . $filename;
            if (is_file($target)) {
                unlink($target);
            }
        }
    }

    public function testUploadMatlabFile(): void
    {
        $course = CourseFactory::createOne();
        $category = DocumentCategoryFactory::createOne();

        // Create temporary matlab script file (.m)
        $filePath = tempnam(sys_get_temp_dir(), 'matlab_') . '.m';
        file_put_contents($filePath, "function y = square(x)\n  y = x^2;\nend\n");
        $file = new UploadedFile($filePath, 'square.m', 'text/x-matlab', null, true);

        $json = $this->browser()
            ->post(
                '/api/documents',
                [
                    'headers' => [
                        'Content-Type' => 'multipart/form-data',
                        'Authorization' => 'Bearer ' . $this->token
                    ],
                    'body' => [
                        'name' => 'Matlab Script',
                        'course' => '/api/courses/' . $course->getId(),
                        'category' => '/api/document_categories/' . $category->getId(),
                        'anonymous' => false,
                    ],
                    'files' => [
                        'file' => $file,
                    ],
                ]
            )
            ->assertStatus(201)
            ->assertJsonMatches('name', 'Matlab Script')
            ->json()->decoded();

        $documentIRI = $json['@id'];

        // Verify GET returns document with correct name and filename
        $document = $this->browser()
            ->get(
                $documentIRI,
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertStatus(200)
            ->json()->decoded();

        $this->assertEquals('Matlab Script', $document['name']);
        $this->assertStringEndsWith('.m', $document['filename']);

        // Clean up
        if (file_exists($filePath)) {
            unlink($filePath);
        }
        $contentUrl = $document['contentUrl'] ?? null;
        if ($contentUrl) {
            $array = explode('/', $contentUrl);
            $filename = end($array);
            $target = __DIR__ . '/../../data/documents/' . $filename;
            if (is_file($target)) {
                unlink($target);
            }
        }
    }

    public function testUploadCadFile(): void
    {
        $course = CourseFactory::createOne();
        $category = DocumentCategoryFactory::createOne();

        // Create temporary STEP CAD file (.step)
        $filePath = tempnam(sys_get_temp_dir(), 'cad_') . '.step';
        $stepContent = "ISO-10303-21;\nHEADER;\n" .
            "FILE_DESCRIPTION(('STEP test file'),'2;1');\n" .
            "ENDSEC;\nEND-ISO-10303-21;\n";
        file_put_contents($filePath, $stepContent);
        $file = new UploadedFile($filePath, 'bracket.step', 'model/step', null, true);

        $json = $this->browser()
            ->post(
                '/api/documents',
                [
                    'headers' => [
                        'Content-Type' => 'multipart/form-data',
                        'Authorization' => 'Bearer ' . $this->token
                    ],
                    'body' => [
                        'name' => 'CAD Bracket STEP',
                        'course' => '/api/courses/' . $course->getId(),
                        'category' => '/api/document_categories/' . $category->getId(),
                        'anonymous' => false,
                    ],
                    'files' => [
                        'file' => $file,
                    ],
                ]
            )
            ->assertStatus(201)
            ->assertJsonMatches('name', 'CAD Bracket STEP')
            ->json()->decoded();

        $documentIRI = $json['@id'];

        // Verify GET returns document with correct name and filename
        $document = $this->browser()
            ->get(
                $documentIRI,
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertStatus(200)
            ->json()->decoded();

        $this->assertEquals('CAD Bracket STEP', $document['name']);
        $this->assertStringEndsWith('.step', $document['filename']);

        // Clean up
        if (file_exists($filePath)) {
            unlink($filePath);
        }
        $contentUrl = $document['contentUrl'] ?? null;
        if ($contentUrl) {
            $array = explode('/', $contentUrl);
            $filename = end($array);
            $target = __DIR__ . '/../../data/documents/' . $filename;
            if (is_file($target)) {
                unlink($target);
            }
        }
    }

    /**
     * Creates a throwaway file in the upload directory so a delete test can assert the file
     * is cleaned up without touching one of the shared fixture files DocumentFactory picks
     * from by default.
     */
    private function createUploadedFixtureFile(string $filename): string
    {
        $path = __DIR__ . '/../../data/documents/' . $filename;
        file_put_contents($path, 'test content');

        return $path;
    }

    private function loginAs(string $username): string
    {
        $response = $this->browser()
            ->post(
                '/api/auth/login',
                HttpOptions::json(
                    [
                        'username' => $username,
                        'password' => 'password',
                    ]
                )
            )
            ->json()
            ->decoded();

        return $response['token'];
    }

    public function testDeletePendingDocumentAsCreator(): void
    {
        $creator = UserFactory::createOne(
            [
                'username' => 'pending-doc-creator',
                'plainPassword' => 'password',
            ]
        );
        $creatorToken = $this->loginAs($creator->getUsername());

        $filePath = $this->createUploadedFixtureFile('delete-pending-document-test.txt');
        $document = DocumentFactory::createOne(
            [
                'creator' => $creator,
                'under_review' => true,
                'anonymous' => false,
                'file_name' => basename($filePath),
            ]
        );
        $documentId = $document->getId();

        $this->browser()
            ->delete(
                '/api/documents/' . $documentId,
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $creatorToken
                    ]
                ]
            )
            ->assertStatus(204);

        $this->browser()
            ->get(
                '/api/documents/' . $documentId,
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $creatorToken
                    ]
                ]
            )
            ->assertStatus(404);

        $this->assertFileDoesNotExist($filePath);
    }

    public function testDeleteAnonymousPendingDocumentAsCreator(): void
    {
        $creator = UserFactory::createOne(
            [
                'username' => 'anonymous-doc-creator',
                'plainPassword' => 'password',
            ]
        );
        $creatorToken = $this->loginAs($creator->getUsername());

        $filePath = $this->createUploadedFixtureFile('delete-anonymous-document-test.txt');
        $document = DocumentFactory::createOne(
            [
                'creator' => $creator,
                'under_review' => true,
                'anonymous' => true,
                'file_name' => basename($filePath),
            ]
        );

        $this->browser()
            ->delete(
                '/api/documents/' . $document->getId(),
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $creatorToken
                    ]
                ]
            )
            ->assertStatus(204);

        $this->assertFileDoesNotExist($filePath);
    }

    public function testCannotDeletePendingDocumentOfAnotherUser(): void
    {
        $creator = UserFactory::createOne(
            [
                'username' => 'other-pending-doc-creator',
                'plainPassword' => 'password',
            ]
        );
        $otherUser = UserFactory::createOne(
            [
                'username' => 'unrelated-user',
                'plainPassword' => 'password',
            ]
        );
        $otherToken = $this->loginAs($otherUser->getUsername());

        $filePath = $this->createUploadedFixtureFile('delete-foreign-document-test.txt');
        $document = DocumentFactory::createOne(
            [
                'creator' => $creator,
                'under_review' => true,
                'anonymous' => false,
                'file_name' => basename($filePath),
            ]
        );

        $this->browser()
            ->delete(
                '/api/documents/' . $document->getId(),
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $otherToken
                    ]
                ]
            )
            ->assertStatus(403);

        $this->assertFileExists($filePath);
        unlink($filePath);
    }

    public function testCannotDeleteApprovedDocument(): void
    {
        $creator = UserFactory::createOne(
            [
                'username' => 'approved-doc-creator',
                'plainPassword' => 'password',
            ]
        );
        $creatorToken = $this->loginAs($creator->getUsername());

        $filePath = $this->createUploadedFixtureFile('delete-approved-document-test.txt');
        $document = DocumentFactory::createOne(
            [
                'creator' => $creator,
                'under_review' => false,
                'anonymous' => false,
                'file_name' => basename($filePath),
            ]
        );

        $this->browser()
            ->delete(
                '/api/documents/' . $document->getId(),
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $creatorToken
                    ]
                ]
            )
            ->assertStatus(403);

        $this->assertFileExists($filePath);
        unlink($filePath);
    }

    public function testDeleteDocumentRequiresAuthentication(): void
    {
        $filePath = $this->createUploadedFixtureFile('delete-unauthenticated-document-test.txt');
        $document = DocumentFactory::createOne(
            [
                'under_review' => true,
                'anonymous' => false,
                'file_name' => basename($filePath),
            ]
        );

        $this->browser()
            ->delete('/api/documents/' . $document->getId())
            ->assertStatus(401);

        $this->assertFileExists($filePath);
        unlink($filePath);
    }

    public function testCanDeleteFlagTracksOwnershipAndReviewState(): void
    {
        $creator = UserFactory::createOne(
            [
                'username' => 'can-delete-flag-creator',
                'plainPassword' => 'password',
            ]
        );
        $creatorToken = $this->loginAs($creator->getUsername());

        // Anonymous on purpose: the response strips `creator` for those, which is exactly why
        // the client needs a flag rather than comparing creator ids itself.
        $ownPending = DocumentFactory::createOne(
            [
                'creator' => $creator,
                'under_review' => true,
                'anonymous' => true,
            ]
        );
        $ownApproved = DocumentFactory::createOne(
            [
                'creator' => $creator,
                'under_review' => false,
                'anonymous' => false,
            ]
        );
        // An explicit second user: DocumentFactory defaults its creator to a random existing
        // one, which can well be $creator.
        $foreignPending = DocumentFactory::createOne(
            [
                'creator' => UserFactory::createOne(['username' => 'can-delete-flag-other']),
                'under_review' => true,
                'anonymous' => false,
            ]
        );

        $this->browser()
            ->get(
                '/api/documents/' . $ownPending->getId(),
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $creatorToken
                    ]
                ]
            )
            ->assertJsonMatches('canDelete', true)
            ->get(
                '/api/documents/' . $ownApproved->getId(),
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $creatorToken
                    ]
                ]
            )
            ->assertJsonMatches('canDelete', false)
            ->get(
                '/api/documents/' . $foreignPending->getId(),
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $creatorToken
                    ]
                ]
            )
            ->assertStatus(404);
    }

    /**
     * `course[]` returns the documents of any of the listed courses as one paged list: a
     * category page shows a course together with its identical courses that way.
     */
    public function testGetCollectionFilteredByListOfCourses(): void
    {
        $course = CourseFactory::createOne();
        $twin = CourseFactory::createOne();
        $other = CourseFactory::createOne();
        DocumentFactory::createMany(2, ['course' => $course, 'anonymous' => false]);
        DocumentFactory::createOne(['course' => $twin, 'anonymous' => false]);
        DocumentFactory::createOne(['course' => $other, 'anonymous' => false]);

        $this->browser()
            ->get(
                '/api/documents?course[]=/api/courses/' . $course->getId()
                    . '&course[]=/api/courses/' . $twin->getId(),
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertStatus(200)
            ->assertJsonMatches('"hydra:totalItems"', 3);
    }

    /**
     * "Newest year first" is the default order of every document list. Postgres sorts NULL first
     * on DESC, which would put the undated files above the newest exams.
     */
    public function testOrderByYearPutsDocumentsWithoutYearLast(): void
    {
        $course = CourseFactory::createOne();
        DocumentFactory::createOne(['course' => $course, 'year' => null, 'name' => 'undated']);
        DocumentFactory::createOne(['course' => $course, 'year' => '2023 - 2024', 'name' => 'older']);
        DocumentFactory::createOne(['course' => $course, 'year' => '2024 - 2025', 'name' => 'newer']);

        $expectedByDirection = [
            'desc' => ['newer', 'older', 'undated'],
            'asc' => ['older', 'newer', 'undated'],
        ];
        foreach ($expectedByDirection as $direction => $expected) {
            $json = $this->browser()
                ->get(
                    '/api/documents?course=/api/courses/' . $course->getId() . '&order[year]=' . $direction,
                    [
                        'headers' => [
                            'Authorization' => 'Bearer ' . $this->token
                        ]
                    ]
                )
                ->assertStatus(200)
                ->json()->decoded();

            $this->assertSame($expected, array_column($json['hydra:member'], 'name'), "order[year]=$direction");
        }
    }

    /** A file migrated onto two identical courses is recognisable as the same file. */
    public function testGetDocumentExposesSeafileFileId(): void
    {
        $document = DocumentFactory::createOne(['seafileFileId' => str_repeat('ab', 20)]);

        $this->browser()
            ->get(
                '/api/documents/' . $document->getId(),
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertStatus(200)
            ->assertJsonMatches('seafileFileId', str_repeat('ab', 20));
    }

    public function testPostToCreateDocumentWithParts(): void
    {
        $course = CourseFactory::createOne(['parts' => ['Deel 1', 'Deel 2']]);
        $category = DocumentCategoryFactory::createOne();

        $filePath = tempnam(sys_get_temp_dir(), uniqid());
        $img = file_get_contents(__DIR__ . '/../../public/image-for-test.png');
        file_put_contents($filePath, $img);
        $file = new UploadedFile($filePath, 'image-for-test.png');

        $json = $this->browser()
            ->post(
                '/api/documents',
                [
                    'headers' => [
                        'Content-Type' => 'multipart/form-data',
                        'Authorization' => 'Bearer ' . $this->token,
                    ],
                    'body' => [
                        'name' => 'Summary with parts',
                        'course' => '/api/courses/' . $course->getId(),
                        'category' => '/api/document_categories/' . $category->getId(),
                        'anonymous' => 'true',
                        'parts' => ['Deel 1', 'Deel 2'],
                    ],
                    'files' => [
                        'file' => $file,
                    ],
                ]
            )
            ->assertStatus(201)
            ->assertJsonMatches('parts', ['Deel 1', 'Deel 2'])
            ->json();

        $createdId = $json->decoded()['@id'];
        $this->browser()
            ->get(
                $createdId,
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token,
                    ],
                ]
            )
            ->assertStatus(200)
            ->assertJsonMatches('parts', ['Deel 1', 'Deel 2']);

        $contentUrl = $json->decoded()['contentUrl'] ?? null;
        if ($contentUrl) {
            $array = explode('/', $contentUrl);
            $filename = end($array);
            $target = __DIR__ . '/../../data/documents/' . $filename;
            if (is_file($target)) {
                unlink($target);
            }
        }
    }

    public function testPostToCreateDocumentRejectsInvalidPart(): void
    {
        $course = CourseFactory::createOne(['parts' => ['Deel 1']]);
        $category = DocumentCategoryFactory::createOne();

        $filePath = tempnam(sys_get_temp_dir(), uniqid());
        $img = file_get_contents(__DIR__ . '/../../public/image-for-test.png');
        file_put_contents($filePath, $img);
        $file = new UploadedFile($filePath, 'image-for-test.png');

        $this->browser()
            ->post(
                '/api/documents',
                [
                    'headers' => [
                        'Content-Type' => 'multipart/form-data',
                        'Authorization' => 'Bearer ' . $this->token,
                    ],
                    'body' => [
                        'name' => 'Invalid part doc',
                        'course' => '/api/courses/' . $course->getId(),
                        'category' => '/api/document_categories/' . $category->getId(),
                        'anonymous' => 'true',
                        'parts' => ['Nonexistent part'],
                    ],
                    'files' => [
                        'file' => $file,
                    ],
                ]
            )
            ->assertStatus(422);

        if (is_file($filePath)) {
            unlink($filePath);
        }
    }

    #[DataProvider('provideDisallowedUploads')]
    public function testPostToCreateDocumentRejectsDisallowedFiles(
        string $originalName,
        string $content,
        string $clientMime,
    ): void {
        $course = CourseFactory::createOne();
        $category = DocumentCategoryFactory::createOne();

        $filePath = tempnam(sys_get_temp_dir(), 'upload_reject_');
        file_put_contents($filePath, $content);
        $file = new UploadedFile($filePath, $originalName, $clientMime, null, true);

        $this->browser()
            ->post(
                '/api/documents',
                [
                    'headers' => [
                        'Content-Type' => 'multipart/form-data',
                        'Authorization' => 'Bearer ' . $this->token,
                    ],
                    'body' => [
                        'name' => 'Disallowed Upload',
                        'course' => '/api/courses/' . $course->getId(),
                        'category' => '/api/document_categories/' . $category->getId(),
                        'anonymous' => 'true',
                    ],
                    'files' => [
                        'file' => $file,
                    ],
                ]
            )
            ->assertStatus(400);

        if (is_file($filePath)) {
            unlink($filePath);
        }
    }

    public function testFilterDocumentsByPartIncludingDiacriticsAndPagination(): void
    {
        $part1 = 'Continuümmechanica en sterkteleer';
        $part2 = 'Dynamica';
        $course = CourseFactory::createOne(
            [
                'parts' => [$part1, $part2],
            ]
        );
        $category = DocumentCategoryFactory::createOne();

        $doc1 = DocumentFactory::createOne(
            [
                'course' => $course,
                'category' => $category,
                'underReview' => false,
                'parts' => [$part1],
                'name' => 'Sterkteleer notes',
            ]
        );
        $doc2 = DocumentFactory::createOne(
            [
                'course' => $course,
                'category' => $category,
                'underReview' => false,
                'parts' => [$part1, $part2],
                'name' => 'Full course exam',
            ]
        );
        DocumentFactory::createOne(
            [
                'course' => $course,
                'category' => $category,
                'underReview' => false,
                'parts' => [$part2],
                'name' => 'Dynamica slides',
            ]
        );
        DocumentFactory::createOne(
            [
                'course' => $course,
                'category' => $category,
                'underReview' => false,
                'parts' => [],
                'name' => 'Untagged legacy file',
            ]
        );

        // Filtering by a non-ASCII part matches both single-part and full-course docs,
        // excludes other-part and untagged docs, and paginates accurately on the server.
        $this->browser()
            ->get(
                '/api/documents?course=/api/courses/' . $course->getId()
                . '&part=' . rawurlencode($part1)
                . '&itemsPerPage=1&page=1&order[name]=asc',
                ['headers' => ['Authorization' => 'Bearer ' . $this->token]]
            )
            ->assertStatus(200)
            ->assertJsonMatches('"hydra:totalItems"', 2)
            ->assertJsonMatches('length("hydra:member")', 1)
            ->assertJsonMatches('"hydra:member"[0]."@id"', '/api/documents/' . $doc2->getId())
            ->get(
                '/api/documents?course=/api/courses/' . $course->getId()
                . '&part=' . rawurlencode($part1)
                . '&itemsPerPage=1&page=2&order[name]=asc',
                ['headers' => ['Authorization' => 'Bearer ' . $this->token]]
            )
            ->assertStatus(200)
            ->assertJsonMatches('"hydra:totalItems"', 2)
            ->assertJsonMatches('length("hydra:member")', 1)
            ->assertJsonMatches('"hydra:member"[0]."@id"', '/api/documents/' . $doc1->getId());
    }

    /**
     * @return iterable<string, array{string, string, string}>
     */
    public static function provideDisallowedUploads(): iterable
    {
        yield 'html file' => [
            'exploit.html',
            '<!DOCTYPE html><html><script>alert(1)</script></html>',
            'text/html',
        ];
        yield 'svg file' => [
            'vector.svg',
            '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>',
            'image/svg+xml',
        ];
        yield 'javascript file' => [
            'script.js',
            'alert(1);',
            'application/javascript',
        ];
        yield 'php file' => [
            'shell.php',
            '<?php echo "hi";',
            'application/x-php',
        ];
        yield 'html disguised as txt' => [
            'notes.txt',
            '<!DOCTYPE html><html><body><script>alert(1)</script></body></html>',
            'text/plain',
        ];
    }

    public function testPostToCreateDocumentAcceptsUppercaseAllowedExtension(): void
    {
        $course = CourseFactory::createOne();
        $category = DocumentCategoryFactory::createOne();

        $filePath = tempnam(sys_get_temp_dir(), 'upload_pdf_');
        file_put_contents($filePath, "%PDF-1.7\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF");
        $file = new UploadedFile($filePath, 'LECTURE.PDF', 'application/pdf', null, true);

        $json = $this->browser()
            ->post(
                '/api/documents',
                [
                    'headers' => [
                        'Content-Type' => 'multipart/form-data',
                        'Authorization' => 'Bearer ' . $this->token,
                    ],
                    'body' => [
                        'name' => 'Uppercase PDF',
                        'course' => '/api/courses/' . $course->getId(),
                        'category' => '/api/document_categories/' . $category->getId(),
                        'anonymous' => 'true',
                    ],
                    'files' => [
                        'file' => $file,
                    ],
                ]
            )
            ->assertStatus(201)
            ->json();

        if (is_file($filePath)) {
            unlink($filePath);
        }
        $contentUrl = $json->decoded()['contentUrl'] ?? null;
        if ($contentUrl) {
            $array = explode('/', $contentUrl);
            $filename = end($array);
            $target = __DIR__ . '/../../data/documents/' . $filename;
            if (is_file($target)) {
                unlink($target);
            }
        }
    }

    public function testFilterByCreatorExcludesAnonymousDocuments(): void
    {
        $targetUser = UserFactory::createOne(['fullName' => 'Alice Targetsson']);
        $publicDoc = DocumentFactory::createOne(
            [
            'creator' => $targetUser,
            'anonymous' => false,
            'under_review' => false,
            ]
        );
        DocumentFactory::createOne(
            [
            'creator' => $targetUser,
            'anonymous' => true,
            'under_review' => false,
            ]
        );

        // Filtering by creator IRI only returns the non-anonymous document
        $this->browser()
            ->get(
                '/api/documents?creator=/api/users/' . $targetUser->getId(),
                ['headers' => ['Authorization' => 'Bearer ' . $this->token]]
            )
            ->assertStatus(200)
            ->assertJsonMatches('"hydra:totalItems"', 1)
            ->assertJsonMatches('"hydra:member"[0]."@id"', '/api/documents/' . $publicDoc->getId());

        // Filtering by creator.fullName also excludes anonymous documents
        $this->browser()
            ->get(
                '/api/documents?creator.fullName=Targetsson',
                ['headers' => ['Authorization' => 'Bearer ' . $this->token]]
            )
            ->assertStatus(200)
            ->assertJsonMatches('"hydra:totalItems"', 1)
            ->assertJsonMatches('"hydra:member"[0]."@id"', '/api/documents/' . $publicDoc->getId());
    }

    public function testUnderReviewDocumentItemAccess(): void
    {
        $creator = UserFactory::createOne(
            [
            'username' => 'pending-item-creator',
            'plainPassword' => 'password',
            ]
        );
        $creatorToken = $this->loginAs($creator->getUsername());

        $moderator = UserFactory::createOne(
            [
            'username' => 'pending-item-moderator',
            'plainPassword' => 'password',
            'roles' => [\App\Entity\User::ROLE_MODERATOR],
            ]
        );
        $moderatorToken = $this->loginAs($moderator->getUsername());

        $pendingDoc = DocumentFactory::createOne(
            [
            'creator' => $creator,
            'under_review' => true,
            'anonymous' => false,
            ]
        );

        // Regular user cannot view another user's pending document
        $this->browser()
            ->get(
                '/api/documents/' . $pendingDoc->getId(),
                ['headers' => ['Authorization' => 'Bearer ' . $this->token]]
            )
            ->assertStatus(404);

        // Creator can view their own pending document
        $this->browser()
            ->get(
                '/api/documents/' . $pendingDoc->getId(),
                ['headers' => ['Authorization' => 'Bearer ' . $creatorToken]]
            )
            ->assertStatus(200)
            ->assertJsonMatches('"@id"', '/api/documents/' . $pendingDoc->getId());

        // Moderator can view any pending document
        $this->browser()
            ->get(
                '/api/documents/' . $pendingDoc->getId(),
                ['headers' => ['Authorization' => 'Bearer ' . $moderatorToken]]
            )
            ->assertStatus(200)
            ->assertJsonMatches('"@id"', '/api/documents/' . $pendingDoc->getId());
    }
}
