<?php

namespace App\Tests\Api;

use App\Factory\CommentCategoryFactory;
use App\Factory\CourseCommentFactory;
use App\Factory\CourseFactory;
use App\Factory\DocumentFactory;
use App\Factory\UserFactory;
use App\Service\CoursePartsPruner;
use Doctrine\ORM\EntityManagerInterface;
use Zenstruck\Browser\HttpOptions;

class CourseCommentResourceTest extends ApiTestCase
{
    public function testGetCollectionOfCourseComments(): void
    {
        CourseCommentFactory::createMany(
            5,
            [
                'anonymous' => false
            ]
        );
        $json = $this->browser()
            ->get(
                '/api/course_comments',
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertStatus(200)
            ->assertJson()
            ->assertJsonMatches('"hydra:totalItems"', 5)
            ->assertJsonMatches('length("hydra:member")', 5)
            ->json();

        $this->assertEqualsCanonicalizing(
            [
                '@id',
                '@type',
                'content',
                'anonymous',
                'course',
                'category',
                'parts',
                'creator',
                'createdAt',
                'updatedAt',
            ],
            array_keys($json->decoded()['hydra:member'][0])
        );
    }

    public function testGetOneCourseComment(): void
    {
        $comment = CourseCommentFactory::createOne();

        $this->browser()
            ->get(
                '/api/course_comments/' . $comment->getId(),
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertStatus(200)
            ->assertJson()
            ->assertJsonMatches('"@id"', '/api/course_comments/' . $comment->getId());
    }

    public function testGetCourseCommentFilterByContent(): void
    {
        $comment1 = CourseCommentFactory::createOne(
            [
                'content' => 'comment1',
            ]
        );

        $comment2 = CourseCommentFactory::createOne(
            [
                'content' => 'comment2',
            ]
        );

        $comment3 = CourseCommentFactory::createOne(
            [
                'content' => 'comment3',
            ]
        );

        CourseCommentFactory::createMany(5);

        $this->browser()
            ->get(
                '/api/course_comments?content=comment2',
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertStatus(200)
            ->assertJson()
            ->assertJsonMatches('"hydra:totalItems"', 1)
            ->assertJsonMatches('length("hydra:member")', 1)
            ->get(
                '/api/course_comments?content=comment',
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

    public function testGetCourseCommentFilterByAnonymous(): void
    {
        CourseCommentFactory::createMany(
            3,
            [
                'anonymous' => true,
            ]
        );
        CourseCommentFactory::createMany(
            5,
            [
                'anonymous' => false,
            ]
        );

        $this->browser()
            ->get(
                '/api/course_comments?anonymous=true',
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertStatus(200)
            ->assertJson()
            ->assertJsonMatches('"hydra:totalItems"', 3)
            ->assertJsonMatches('length("hydra:member")', 3)
            ->get(
                '/api/course_comments?anonymous=false',
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertStatus(200)
            ->assertJson()
            ->assertJsonMatches('"hydra:totalItems"', 5)
            ->assertJsonMatches('length("hydra:member")', 5);
    }

    public function testGetCourseCommentFilterByCreator(): void
    {
        $user1 = UserFactory::createOne();
        $user2 = UserFactory::createOne();
        CourseCommentFactory::createMany(
            1,
            [
                'creator' => $user1,
                'anonymous' => false,
            ]
        );
        CourseCommentFactory::createMany(
            2,
            [
                'creator' => $user2,
                'anonymous' => false,
            ]
        );
        CourseCommentFactory::createMany(
            5,
            [
                'creator' => UserFactory::createOne(),
                'anonymous' => false,
            ]
        );

        $this->browser()
            ->get(
                '/api/course_comments?creator=/api/users/' . $user1->getId(),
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
                '/api/course_comments?creator[]=/api/users/' . $user1->getId() .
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
                '/api/course_comments',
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

    public function testPostToCreateCourseComment(): void
    {
        $user = UserFactory::createOne(['plainPassword' => 'password']);
        $course = CourseFactory::createOne();
        $category = CommentCategoryFactory::createOne();

        $this->browser()
            ->post(
                '/api/course_comments',
                [
                    'json' => [],
                    'headers' => [
                        'Content-Type' => 'application/ld+json',
                        'Authorization' => 'Bearer ' . $this->getToken($user->getUsername(), 'password')
                    ],
                ]
            )
            ->assertStatus(422)
            ->post(
                '/api/course_comments',
                [
                    'json' => [
                        'content' => 'The content of this comment',
                        'anonymous' => true,
                        'course' => '/api/courses/' . $course->getId(),
                        'category' => '/api/comment_categories/' . $category->getId(),
                    ],
                    'headers' => [
                        'Content-Type' => 'application/ld+json',
                        'Authorization' => 'Bearer ' . $this->token
                    ]
                ]
            )
            ->assertStatus(201)
            ->assertJsonMatches('content', 'The content of this comment');
    }

    public function testPatchToUpdateCourseComment()
    {
        $creator = UserFactory::createOne(
            [
                'username' => 'creator',
                'plainPassword' => 'password'
            ]
        );
        $otherUser = UserFactory::createOne(
            [
                'username' => 'other user',
                'plainPassword' => 'password'
            ]
        );

        $creatorTokenResponse = $this->browser()
            ->post(
                '/api/auth/login',
                HttpOptions::json(
                    [
                        'username' => $creator->getUsername(),
                        'password' => 'password',
                    ]
                )
            )
            ->json()
            ->decoded();
        $creatorToken = $creatorTokenResponse['token'];

        $otherUserTokenResponse = $this->browser()
            ->post(
                '/api/auth/login',
                HttpOptions::json(
                    [
                        'username' => $otherUser->getUsername(),
                        'password' => 'password',
                    ]
                )
            )
            ->json()
            ->decoded();
        $otherToken = $otherUserTokenResponse['token'];

        $comment = CourseCommentFactory::createOne(
            [
                'creator' => $creator,
            ]
        );

        $this->browser()
            ->patch(
                '/api/course_comments/' . $comment->getId(),
                [
                    'json' => [
                        'content' => 'Some new content',
                    ],
                    'headers' => [
                        'Content-Type' => 'application/merge-patch+json',
                        'Authorization' => 'Bearer ' . $creatorToken
                    ]
                ]
            )
            ->assertStatus(200)
            ->assertJsonMatches('content', 'Some new content');

        $this->browser()
            ->patch(
                '/api/course_comments/' . $comment->getId(),
                [
                    'json' => [
                        'content' => 'Some new content',
                    ],
                    'headers' => [
                        'Content-Type' => 'application/merge-patch+json',
                        'Authorization' => 'Bearer ' . $otherToken
                    ]
                ]
            )
            ->assertStatus(403);
    }

    public function testDeleteCourseComment()
    {
        $creator = UserFactory::createOne(
            [
                'username' => 'creator',
                'plainPassword' => 'password'
            ]
        );
        $otherUser = UserFactory::createOne(
            [
                'username' => 'other user',
                'plainPassword' => 'password'
            ]
        );

        $creatorTokenResponse = $this->browser()
            ->post(
                '/api/auth/login',
                HttpOptions::json(
                    [
                        'username' => $creator->getUsername(),
                        'password' => 'password',
                    ]
                )
            )
            ->json()
            ->decoded();
        $creatorToken = $creatorTokenResponse['token'];

        $otherUserTokenResponse = $this->browser()
            ->post(
                '/api/auth/login',
                HttpOptions::json(
                    [
                        'username' => $otherUser->getUsername(),
                        'password' => 'password',
                    ]
                )
            )
            ->json()
            ->decoded();
        $otherToken = $otherUserTokenResponse['token'];

        $comment = CourseCommentFactory::createOne(
            [
                'creator' => $creator,
            ]
        );
        $commentId = $comment->getId();

        $this->browser()
            ->get(
                '/api/course_comments/' . $commentId,
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $creatorToken
                    ]
                ]
            )
            ->assertStatus(200);

        $this->browser()
            ->delete(
                '/api/course_comments/' . $commentId,
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $otherToken
                    ]
                ]
            )
            ->assertStatus(403);

        $this->browser()
            ->delete(
                '/api/course_comments/' . $commentId,
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $creatorToken
                    ]
                ]
            )
            ->assertStatus(204);

        $this->browser()
            ->get(
                '/api/course_comments/' . $commentId,
                [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $creatorToken
                    ]
                ]
            )
            ->assertStatus(404);
    }

    public function testFilterByCreatorExcludesAnonymousCourseComments(): void
    {
        $targetUser = UserFactory::createOne(['fullName' => 'Comment Targetsson']);
        $publicComment = CourseCommentFactory::createOne(
            [
            'creator' => $targetUser,
            'anonymous' => false,
            ]
        );
        CourseCommentFactory::createOne(
            [
            'creator' => $targetUser,
            'anonymous' => true,
            ]
        );

        $this->browser()
            ->get(
                '/api/course_comments?creator=/api/users/' . $targetUser->getId(),
                ['headers' => ['Authorization' => 'Bearer ' . $this->token]]
            )
            ->assertStatus(200)
            ->assertJsonMatches('"hydra:totalItems"', 1)
            ->assertJsonMatches('"hydra:member"[0]."@id"', '/api/course_comments/' . $publicComment->getId());

        $this->browser()
            ->get(
                '/api/course_comments?creator.fullName=Targetsson',
                ['headers' => ['Authorization' => 'Bearer ' . $this->token]]
            )
            ->assertStatus(200)
            ->assertJsonMatches('"hydra:totalItems"', 1)
            ->assertJsonMatches('"hydra:member"[0]."@id"', '/api/course_comments/' . $publicComment->getId());
    }

    /**
     * The course page puts the edited comment back in its row from this response: without the
     * name, a signed comment would show as anonymous after an edit.
     */
    public function testPatchResponseNamesTheCreatorButAnonymousCommentsStayAnonymous(): void
    {
        $creator = UserFactory::createOne(['fullName' => 'Edith Editor', 'plainPassword' => 'password']);
        $comment = CourseCommentFactory::createOne(['creator' => $creator, 'anonymous' => false]);
        $anonymous = CourseCommentFactory::createOne(['creator' => $creator, 'anonymous' => true]);

        $this->browser()
            ->patch(
                '/api/course_comments/' . $comment->getId(),
                [
                    'json' => ['content' => 'Edited'],
                    'headers' => [
                        'Content-Type' => 'application/merge-patch+json',
                        'Authorization' => 'Bearer ' . $this->getToken($creator->getUsername(), 'password'),
                    ],
                ]
            )
            ->assertStatus(200)
            ->assertJsonMatches('creator.fullName', 'Edith Editor');

        $this->browser()
            ->get(
                '/api/course_comments/' . $anonymous->getId(),
                ['headers' => ['Authorization' => 'Bearer ' . $this->token]]
            )
            ->assertStatus(200)
            ->assertJsonMatches('creator', null);
    }

    public function testCourseCommentPartsCreateUpdateAndValidation(): void
    {
        $creator = UserFactory::createOne(['plainPassword' => 'password']);
        $creatorToken = $this->getToken($creator->getUsername(), 'password');
        $course = CourseFactory::createOne(
            [
                'parts' => ['Combustion Engines', 'Pneumatic and Hydraulic Drive Systems'],
            ]
        );
        $category = CommentCategoryFactory::createOne();

        // Reject invalid part on create.
        $this->browser()
            ->post(
                '/api/course_comments',
                [
                    'json' => [
                        'content' => 'Invalid part comment',
                        'anonymous' => false,
                        'course' => '/api/courses/' . $course->getId(),
                        'category' => '/api/comment_categories/' . $category->getId(),
                        'parts' => ['Nonexistent Part'],
                    ],
                    'headers' => [
                        'Content-Type' => 'application/ld+json',
                        'Authorization' => 'Bearer ' . $creatorToken,
                    ],
                ]
            )
            ->assertStatus(422);

        // Create with valid part (deduplicated & trimmed).
        $created = $this->browser()
            ->post(
                '/api/course_comments',
                [
                    'json' => [
                        'content' => 'Great combustion lectures',
                        'anonymous' => false,
                        'course' => '/api/courses/' . $course->getId(),
                        'category' => '/api/comment_categories/' . $category->getId(),
                        'parts' => [' Combustion Engines ', 'Combustion Engines'],
                    ],
                    'headers' => [
                        'Content-Type' => 'application/ld+json',
                        'Authorization' => 'Bearer ' . $creatorToken,
                    ],
                ]
            )
            ->assertStatus(201)
            ->assertJsonMatches('parts', ['Combustion Engines'])
            ->json()
            ->decoded();

        $commentIri = $created['@id'];

        // Embedded on the course endpoint as well.
        $this->browser()
            ->get(
                '/api/courses/' . $course->getId(),
                ['headers' => ['Authorization' => 'Bearer ' . $this->token]]
            )
            ->assertStatus(200)
            ->assertJsonMatches('courseComments[0].parts', ['Combustion Engines']);

        // PATCH without parts preserves existing parts.
        $this->browser()
            ->patch(
                $commentIri,
                [
                    'json' => ['content' => 'Updated text only'],
                    'headers' => [
                        'Content-Type' => 'application/merge-patch+json',
                        'Authorization' => 'Bearer ' . $creatorToken,
                    ],
                ]
            )
            ->assertStatus(200)
            ->assertJsonMatches('content', 'Updated text only')
            ->assertJsonMatches('parts', ['Combustion Engines']);

        // PATCH updating parts to both parts (whole course).
        $this->browser()
            ->patch(
                $commentIri,
                [
                    'json' => [
                        'parts' => ['Combustion Engines', 'Pneumatic and Hydraulic Drive Systems'],
                    ],
                    'headers' => [
                        'Content-Type' => 'application/merge-patch+json',
                        'Authorization' => 'Bearer ' . $creatorToken,
                    ],
                ]
            )
            ->assertStatus(200)
            ->assertJsonMatches('parts', ['Combustion Engines', 'Pneumatic and Hydraulic Drive Systems']);

        // PATCH clearing parts back to empty.
        $this->browser()
            ->patch(
                $commentIri,
                [
                    'json' => ['parts' => []],
                    'headers' => [
                        'Content-Type' => 'application/merge-patch+json',
                        'Authorization' => 'Bearer ' . $creatorToken,
                    ],
                ]
            )
            ->assertStatus(200)
            ->assertJsonMatches('parts', []);

        // PATCH rejects invalid part with 422.
        $this->browser()
            ->patch(
                $commentIri,
                [
                    'json' => ['parts' => ['Bogus']],
                    'headers' => [
                        'Content-Type' => 'application/merge-patch+json',
                        'Authorization' => 'Bearer ' . $creatorToken,
                    ],
                ]
            )
            ->assertStatus(422);

        // PATCH with non-string element rejects with 422 instead of silently coercing.
        $this->browser()
            ->patch(
                $commentIri,
                [
                    'json' => ['parts' => [123]],
                    'headers' => [
                        'Content-Type' => 'application/merge-patch+json',
                        'Authorization' => 'Bearer ' . $creatorToken,
                    ],
                ]
            )
            ->assertStatus(422);

        // PATCH with parts: null clears cleanly instead of returning 400.
        $this->browser()
            ->patch(
                $commentIri,
                [
                    'json' => ['parts' => null],
                    'headers' => [
                        'Content-Type' => 'application/merge-patch+json',
                        'Authorization' => 'Bearer ' . $creatorToken,
                    ],
                ]
            )
            ->assertStatus(200)
            ->assertJsonMatches('parts', []);
    }

    public function testCoursePartsPrunerRemovesOrphanedDocumentAndCommentParts(): void
    {
        $part1 = 'Continuümmechanica en sterkteleer';
        $part2 = 'Dynamica';
        $course = CourseFactory::createOne(
            [
                'parts' => [$part1, $part2],
            ]
        );
        $comment = CourseCommentFactory::createOne(
            [
                'course' => $course,
                'parts' => [$part1, $part2],
            ]
        );
        $doc = DocumentFactory::createOne(
            [
                'course' => $course,
                'parts' => [$part2],
            ]
        );

        /** @var EntityManagerInterface $em */
        $em = self::getContainer()->get(EntityManagerInterface::class);
        $managedCourse = $em->find(\App\Entity\Course::class, $course->getId());
        assert($managedCourse !== null);
        $managedCourse->setParts([$part1]);
        $em->flush();

        /** @var CoursePartsPruner $pruner */
        $pruner = self::getContainer()->get(CoursePartsPruner::class);
        $pruner->pruneForCourse($managedCourse);

        $em->clear();
        $reloadedComment = $em->find(\App\Entity\CourseComment::class, $comment->getId());
        $reloadedDoc = $em->find(\App\Entity\Document::class, $doc->getId());

        $this->assertNotNull($reloadedComment);
        $this->assertNotNull($reloadedDoc);
        $this->assertSame([$part1], $reloadedComment->getParts());
        $this->assertSame([], $reloadedDoc->getParts());
    }

    public function testPatchCourseCommentSelfHealsOrphanedPartsWhenContentEdited(): void
    {
        $creator = UserFactory::createOne(
            [
                'username' => 'orphan_comment_creator',
                'plainPassword' => 'password',
            ]
        );
        $creatorToken = $this->browser()
            ->post(
                '/api/auth/login',
                HttpOptions::json(
                    [
                        'username' => $creator->getUsername(),
                        'password' => 'password',
                    ]
                )
            )
            ->json()
            ->decoded()['token'];

        $course = CourseFactory::createOne(['parts' => ['Deel 1', 'Deel 2']]);
        $comment = CourseCommentFactory::createOne(
            [
                'creator' => $creator,
                'course' => $course,
                'content' => 'Initial text',
                'parts' => ['Deel 1', 'Deel 2'],
            ]
        );

        // Simulate course part removal outside EasyAdmin (leaving stale 'Deel 2' on the comment).
        /** @var EntityManagerInterface $em */
        $em = self::getContainer()->get(EntityManagerInterface::class);
        $managedCourse = $em->find(\App\Entity\Course::class, $course->getId());
        assert($managedCourse !== null);
        $managedCourse->setParts(['Deel 1']);
        $em->flush();

        // Editing content without sending parts succeeds and drops the orphaned part.
        $this->browser()
            ->patch(
                '/api/course_comments/' . $comment->getId(),
                [
                    'json' => ['content' => 'Fixed typo'],
                    'headers' => [
                        'Content-Type' => 'application/merge-patch+json',
                        'Authorization' => 'Bearer ' . $creatorToken,
                    ],
                ]
            )
            ->assertStatus(200)
            ->assertJsonMatches('content', 'Fixed typo')
            ->assertJsonMatches('parts', ['Deel 1']);

        // Explicitly submitting a brand-new unknown part is still rejected with 422.
        $this->browser()
            ->patch(
                '/api/course_comments/' . $comment->getId(),
                [
                    'json' => ['parts' => ['Unknown Part']],
                    'headers' => [
                        'Content-Type' => 'application/merge-patch+json',
                        'Authorization' => 'Bearer ' . $creatorToken,
                    ],
                ]
            )
            ->assertStatus(422);
    }
}
