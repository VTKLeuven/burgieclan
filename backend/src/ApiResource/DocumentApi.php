<?php

namespace App\ApiResource;

use ApiPlatform\Doctrine\Common\Filter\OrderFilterInterface;
use ApiPlatform\Doctrine\Orm\Filter\BooleanFilter;
use ApiPlatform\Doctrine\Orm\Filter\OrderFilter;
use ApiPlatform\Doctrine\Orm\Filter\SearchFilter;
use ApiPlatform\Doctrine\Orm\State\Options;
use ApiPlatform\Metadata\ApiFilter;
use ApiPlatform\Metadata\ApiProperty;
use ApiPlatform\Metadata\ApiResource;
use ApiPlatform\Metadata\Delete;
use ApiPlatform\Metadata\Get;
use ApiPlatform\Metadata\GetCollection;
use ApiPlatform\Metadata\Post;
use ApiPlatform\OpenApi\Model;
use App\Constants\SerializationGroups;
use App\Controller\Api\CreateDocumentController;
use App\Entity\Document;
use App\Filter\DocumentPartFilter;
use App\Filter\TagFilter;
use App\State\DocumentApiProvider;
use App\State\EntityClassDtoStateProcessor;
use App\State\EntityClassDtoStateProvider;
use ArrayObject;
use Symfony\Component\HttpFoundation\File\File;
use Symfony\Component\Serializer\Attribute\Groups;
use Symfony\Component\Validator\Constraints as Assert;

#[ApiResource(
    shortName: 'Document',
    operations: [
        new Get(
            normalizationContext: ['groups' => [SerializationGroups::BASE_READ, SerializationGroups::DOCUMENT_GET]],
            provider: DocumentApiProvider::class
        ),
        new GetCollection(
            openapi: new Model\Operation(
                parameters: [
                    new Model\Parameter(
                        name: 'tags.name[]',
                        in: 'query',
                        description: 'Filter by multiple tag names (partial match)',
                        required: false,
                        schema: [
                            'type' => 'array',
                            'items' => [
                                'type' => 'string'
                            ]
                        ],
                        style: 'form',
                        explode: true
                    )
                ]
            ),
            normalizationContext: ['groups' => [SerializationGroups::BASE_READ, SerializationGroups::DOCUMENT_GET]],
            provider: DocumentApiProvider::class
        ),
        new Post(
            inputFormats: ['multipart' => ['multipart/form-data']],
            controller: CreateDocumentController::class,
            openapi: new Model\Operation(
                requestBody: new Model\RequestBody(
                    content: new ArrayObject(
                        [
                            'multipart/form-data' => [
                                'schema' => [
                                    'type' => 'object',
                                    'properties' => [
                                        'name' => [
                                            'type' => 'string',
                                            'example' => "document name"
                                        ],
                                        'course' => [
                                            'type' => 'string',
                                            'format' => "iri-reference",
                                            'example' => "/api/courses/1"
                                        ],
                                        "category" => [
                                            "type" => "string",
                                            "format" => "iri-reference",
                                            "example" => "/api/document_categories/1"
                                        ],
                                        "year" => [
                                            "type" => "string",
                                            "example" => "2024 - 2025"
                                        ],
                                        'file' => [
                                            'type' => 'string',
                                            'format' => 'binary'
                                        ],
                                        'anonymous' => [
                                            'type' => 'boolean',
                                            'example' => false
                                        ],
                                        'aiGenerated' => [
                                            'type' => 'boolean',
                                            'example' => false
                                        ],
                                        'tags[]' => [
                                            'type' => 'array',
                                            'items' => [
                                                'type' => 'string',
                                                'format' => 'iri-reference',
                                            ],
                                            'example' => ['/api/tags/1', '/api/tags/2'],
                                        ],
                                        'parts[]' => [
                                            'type' => 'array',
                                            'items' => [
                                                'type' => 'string',
                                            ],
                                            'example' => ['Deel 1', 'Deel 2'],
                                        ],
                                    ]
                                ],
                                'encoding' => [
                                    'tags[]' => [
                                        'style' => 'form',
                                        'explode' => true,
                                        'allowReserved' => true
                                    ],
                                    'parts[]' => [
                                        'style' => 'form',
                                        'explode' => true,
                                        'allowReserved' => true
                                    ]
                                ]
                            ]
                        ]
                    )
                )
            ),
            validationContext: ['groups' => [SerializationGroups::DOCUMENT_CREATE]],
            normalizationContext: ['groups' => [SerializationGroups::BASE_READ, SerializationGroups::DOCUMENT_CREATE]],
            read: false,
            deserialize: false,
            validate: false,
        ),
        new Delete(
            // Withdrawing an upload that is still waiting on moderation. The security check
            // is redirected to the voters; App\Security\Voter\DocumentVoter is the one that
            // answers for DocumentApi, and it only grants this to the creator of a document
            // that is still under review.
            security: 'is_granted("DELETE", object)'
        ),
    ],
    outputFormats: ['jsonld' => ['application/ld+json']],
    provider: EntityClassDtoStateProvider::class,
    processor: EntityClassDtoStateProcessor::class,
    stateOptions: new Options(entityClass: Document::class)
)]
// Sorting by year puts documents without one last in both directions. Postgres sorts NULL
// first on DESC, and "newest year first" is the default order of every document list, so
// without this the undated files would sit on top of a course's most recent material.
#[ApiFilter(
    OrderFilter::class,
    properties: [
        'id',
        'name',
        'ai_generated',
        'year' => ['nulls_comparison' => OrderFilterInterface::NULLS_ALWAYS_LAST],
        'author',
        'createdAt',
        'updatedAt',
        'creator.fullName',
    ]
)]
#[ApiFilter(DocumentPartFilter::class, properties: ['part'])]
class DocumentApi extends NodeApi
{
    #[Assert\NotBlank]
    #[ApiFilter(SearchFilter::class, strategy: 'ipartial')]
    #[Groups(
        [
            SerializationGroups::SEARCH,
            SerializationGroups::USER,
            SerializationGroups::DOCUMENT_GET,
            SerializationGroups::DOCUMENT_CREATE,
            SerializationGroups::USER_DOCUMENT_VIEWS
        ]
    )]
    public ?string $name = null;

    #[ApiFilter(SearchFilter::class, strategy: 'exact')]
    #[Groups(
        [
            SerializationGroups::SEARCH,
            SerializationGroups::USER,
            SerializationGroups::DOCUMENT_GET,
            SerializationGroups::DOCUMENT_CREATE,
            SerializationGroups::USER_DOCUMENT_VIEWS
        ]
    )]
    public ?CourseApi $course;

    #[ApiFilter(SearchFilter::class, strategy: 'exact')]
    #[Groups(
        [
            SerializationGroups::SEARCH,
            SerializationGroups::USER,
            SerializationGroups::DOCUMENT_GET,
            SerializationGroups::DOCUMENT_CREATE,
            SerializationGroups::USER_DOCUMENT_VIEWS
        ]
    )]
    public ?DocumentCategoryApi $category = null;

    #[Assert\Length(5)]
    #[ApiFilter(SearchFilter::class, strategy: 'ipartial')]
    #[Groups([SerializationGroups::DOCUMENT_GET, SerializationGroups::DOCUMENT_CREATE])]
    public ?string $year = null;

    #[ApiFilter(SearchFilter::class, strategy: 'ipartial')]
    #[Groups([SerializationGroups::SEARCH, SerializationGroups::DOCUMENT_GET, SerializationGroups::DOCUMENT_CREATE])]
    public ?string $author = null;

    #[ApiProperty(writable: false)]
    #[ApiFilter(BooleanFilter::class)]
    #[Groups([SerializationGroups::SEARCH, SerializationGroups::DOCUMENT_GET])]
    public bool $under_review = true;

    #[ApiFilter(BooleanFilter::class)]
    #[Groups([SerializationGroups::DOCUMENT_GET])]
    public bool $anonymous = false;

    /** Made with AI: listed apart, after everything else, with a label (see Document). */
    #[ApiFilter(BooleanFilter::class)]
    #[Groups([SerializationGroups::SEARCH, SerializationGroups::DOCUMENT_GET, SerializationGroups::DOCUMENT_CREATE])]
    public bool $ai_generated = false;

    /**
     * The old Seafile file this document was migrated from, or null for an upload on the new site.
     *
     * One Seafile file can sit on several courses (identical courses in two programmes share a
     * folder), and a course page that lists its identical courses' documents too uses this to
     * show such a file once instead of twice.
     */
    #[ApiProperty(writable: false)]
    #[Groups([SerializationGroups::DOCUMENT_GET])]
    public ?string $seafileFileId = null;

    /**
     * Whether the requesting user may withdraw this upload - see App\Security\Voter\DocumentVoter,
     * which decides the same thing for the Delete operation itself.
     *
     * Filled in by App\State\DocumentApiProvider rather than the mapper, because it depends on who
     * is asking. It exists because `creator` alone cannot answer the question: an anonymous document
     * has its creator stripped from the response, and anonymous is the default for uploads, so the
     * client would never be able to recognise its own pending files.
     */
    #[ApiProperty(writable: false)]
    #[Groups([SerializationGroups::DOCUMENT_GET])]
    public bool $canDelete = false;

    /**
     * Whether at least DocumentOutdatedFlag::THRESHOLD people flagged this document as outdated.
     * The reasons are at /api/documents/{id}/outdated_flags.
     *
     * Filled in by App\State\DocumentApiProvider and SearchController with one query for the
     * whole list, not by the mapper, which would count the flags of every row separately.
     */
    #[ApiProperty(writable: false)]
    #[Groups([SerializationGroups::SEARCH, SerializationGroups::DOCUMENT_GET])]
    public bool $outdated = false;

    #[Groups([SerializationGroups::DOCUMENT_GET])]
    public ?string $contentUrl = null;

    #[ApiProperty(writable: false)]
    #[Groups([SerializationGroups::DOCUMENT_GET])]
    public ?string $mimetype = null;

    #[ApiProperty(writable: false)]
    #[Groups([SerializationGroups::DOCUMENT_GET])]
    public ?string $filename = null;

    #[ApiProperty(writable: false)]
    #[Groups([SerializationGroups::DOCUMENT_GET])]
    public ?int $fileSize = null;

    /**
     * How many times the file was downloaded (previews in the browser excluded).
     */
    #[ApiProperty(writable: false)]
    #[Groups([SerializationGroups::DOCUMENT_GET])]
    public int $downloadCount = 0;

    /**
     * The generated PDF copy of an office file: "pending" while the worker converts it, "ready"
     * once `/api/documents/{id}/file-url?format=pdf` can hand it out, "failed" when the file
     * could not be converted. Null for every other file.
     */
    #[ApiProperty(writable: false)]
    #[Groups([SerializationGroups::DOCUMENT_GET])]
    public ?string $previewStatus = null;

    #[Assert\NotNull(groups: [SerializationGroups::DOCUMENT_CREATE])]
    #[ApiProperty(readable: false)]
    public ?File $file = null;

    #[ApiProperty(writable: false)]
    #[ApiFilter(
        SearchFilter::class,
        properties: ['creator.fullName' => 'ipartial']
    )]
    #[Groups([SerializationGroups::DOCUMENT_GET])]
    public ?UserApi $creator;

    /**
     * @var TagApi[]
     */
    #[ApiFilter(TagFilter::class, properties: ['tags' => true, 'tags.name' => true])]
    #[Groups(
        [
            SerializationGroups::SEARCH,
            SerializationGroups::USER,
            SerializationGroups::DOCUMENT_GET,
            SerializationGroups::DOCUMENT_CREATE
        ]
    )]
    public array $tags = [];

    /**
     * @var string[]
     */
    #[Groups(
        [
            SerializationGroups::SEARCH,
            SerializationGroups::USER,
            SerializationGroups::DOCUMENT_GET,
            SerializationGroups::DOCUMENT_CREATE,
        ]
    )]
    public array $parts = [];
}
