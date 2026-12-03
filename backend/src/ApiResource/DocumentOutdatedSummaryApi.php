<?php

namespace App\ApiResource;

use ApiPlatform\Metadata\ApiProperty;
use ApiPlatform\Metadata\ApiResource;
use ApiPlatform\Metadata\Delete;
use ApiPlatform\Metadata\Get;
use ApiPlatform\Metadata\Post;
use ApiPlatform\OpenApi\Model\Operation;
use ApiPlatform\OpenApi\Model\Parameter;
use ApiPlatform\OpenApi\Model\RequestBody;
use App\Controller\Api\DocumentOutdatedFlagController;
use ArrayObject;

/**
 * The outdated flags on one document, as the site shows them: how many, why, and whether the
 * person asking flagged it. Never who flagged.
 *
 * All three operations answer with this summary, so the page can redraw from the reply. The
 * controller builds and serializes it itself; there is no entity behind it (see
 * App\Entity\DocumentOutdatedFlag for the rows it summarises).
 */
#[ApiResource(
    shortName: 'DocumentOutdatedFlags',
    operations: [
        new Get(
            uriTemplate: '/documents/{id}/outdated_flags',
            controller: DocumentOutdatedFlagController::class,
            security: 'is_granted("ROLE_USER")',
            read: false,
            openapi: new Operation(
                summary: 'The outdated flags on a document',
                parameters: [
                    new Parameter(
                        name: 'id',
                        in: 'path',
                        required: true,
                        schema: ['type' => 'integer'],
                        description: 'Document ID',
                    ),
                ],
            ),
        ),
        new Post(
            uriTemplate: '/documents/{id}/outdated_flags',
            controller: DocumentOutdatedFlagController::class,
            security: 'is_granted("ROLE_USER")',
            read: false,
            deserialize: false,
            validate: false,
            write: false,
            openapi: new Operation(
                summary: 'Flag a document as outdated, or change your reason',
                parameters: [
                    new Parameter(
                        name: 'id',
                        in: 'path',
                        required: true,
                        schema: ['type' => 'integer'],
                        description: 'Document ID',
                    ),
                ],
                requestBody: new RequestBody(
                    content: new ArrayObject(
                        [
                        'application/json' => [
                            'schema' => [
                                'type' => 'object',
                                'required' => ['reason'],
                                'properties' => [
                                    'reason' => [
                                        'type' => 'string',
                                        'enum' => ['professor', 'material', 'content', 'other'],
                                    ],
                                    'note' => ['type' => 'string', 'maxLength' => 200, 'nullable' => true],
                                ],
                            ],
                        ],
                        ]
                    ),
                ),
            ),
        ),
        new Delete(
            uriTemplate: '/documents/{id}/outdated_flags',
            controller: DocumentOutdatedFlagController::class,
            security: 'is_granted("ROLE_USER")',
            read: false,
            write: false,
            openapi: new Operation(
                summary: 'Take back your outdated flag on a document',
                parameters: [
                    new Parameter(
                        name: 'id',
                        in: 'path',
                        required: true,
                        schema: ['type' => 'integer'],
                        description: 'Document ID',
                    ),
                ],
            ),
        ),
    ],
)]
class DocumentOutdatedSummaryApi
{
    #[ApiProperty(identifier: true, description: 'Document ID')]
    public ?int $id = null;

    #[ApiProperty(description: 'How many people flagged the document as outdated')]
    public int $count = 0;

    #[ApiProperty(description: 'From how many flags on the document is shown as outdated')]
    public int $threshold = 0;

    #[ApiProperty(description: 'Whether the document is shown as outdated (count >= threshold)')]
    public bool $outdated = false;

    /**
     * @var array<int, array{reason: string, count: int}>
     */
    #[ApiProperty(description: 'Each reason given, with how often, most given first')]
    public array $reasons = [];

    /**
     * @var string[]
     */
    #[ApiProperty(description: 'The notes people added, newest first, without their authors')]
    public array $notes = [];

    /**
     * @var array{reason: string, note: ?string}|null
     */
    #[ApiProperty(description: 'The flag of the person asking, or null')]
    public ?array $currentUserFlag = null;
}
