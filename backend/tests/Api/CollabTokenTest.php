<?php

namespace App\Tests\Api;

use App\Constants\Feature;
use App\Entity\User;
use App\Factory\ExamFactory;
use App\Factory\UserFactory;
use App\Service\Collab\CollabTokenIssuer;
use DateTimeImmutable;
use Lcobucci\JWT\Encoding\JoseEncoder;
use Lcobucci\JWT\Signer\Hmac\Sha256;
use Lcobucci\JWT\Signer\Key\InMemory;
use Lcobucci\JWT\Token\DataSet;
use Lcobucci\JWT\Token\Parser;
use Lcobucci\JWT\UnencryptedToken;
use Lcobucci\JWT\Validation\Constraint\PermittedFor;
use Lcobucci\JWT\Validation\Constraint\SignedWith;
use Lcobucci\JWT\Validation\Validator;
use Zenstruck\Browser\KernelBrowser;

class CollabTokenTest extends ApiTestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        // Off by default; FeatureFlagTest covers the switched-off side.
        self::enableFeature(Feature::EXAM_RECONSTRUCTIONS);
    }

    private const SECRET = 'test-collab-secret-0123456789abcdef0123456789';

    public function testRequiresLogin(): void
    {
        $this->browser()
            ->post('/api/collab/token', ['json' => ['document' => 'collab-test']])
            ->assertStatus(401);
    }

    public function testRegularUserCannotOpenTheTestDocument(): void
    {
        $this->requestToken($this->token, 'collab-test')->assertStatus(403);
    }

    public function testModeratorGetsAnEditTokenForTheTestDocument(): void
    {
        $attributes = [
            'plainPassword' => 'password',
            'roles' => [User::ROLE_MODERATOR],
            'fullName' => 'Mona Moderator',
        ];
        $moderator = UserFactory::createOne($attributes);
        $jwt = $this->getToken($moderator->getUsername(), 'password');

        $response = $this->requestToken($jwt, 'collab-test')
            ->assertStatus(200)
            ->json()
            ->decoded();

        $this->assertSame('edit', $response['mode']);

        $token = (new Parser(new JoseEncoder()))->parse($response['token']);
        $this->assertInstanceOf(UnencryptedToken::class, $token);

        $this->assertTrue(
            (new Validator())->validate(
                $token,
                new SignedWith(new Sha256(), InMemory::plainText(self::SECRET)),
                new PermittedFor(CollabTokenIssuer::AUDIENCE),
            )
        );

        $claims = $token->claims();
        $this->assertSame((string) $moderator->getId(), $claims->get('sub'));
        $this->assertSame('collab-test', $claims->get('doc'));
        $this->assertSame('edit', $claims->get('mode'));
        $this->assertSame('Mona Moderator', $claims->get('name'));

        $expiresAt = $claims->get('exp');
        $this->assertInstanceOf(DateTimeImmutable::class, $expiresAt);
        $this->assertGreaterThan(new DateTimeImmutable('+9 minutes'), $expiresAt);
        $this->assertLessThanOrEqual(new DateTimeImmutable('+10 minutes'), $expiresAt);
    }

    public function testAdminCountsAsModerator(): void
    {
        $admin = UserFactory::createOne(['plainPassword' => 'password', 'roles' => [User::ROLE_ADMIN]]);

        $this->requestToken($this->getToken($admin->getUsername(), 'password'), 'collab-test')
            ->assertStatus(200);
    }

    public function testUnknownDocumentIsDenied(): void
    {
        $moderator = UserFactory::createOne(['plainPassword' => 'password', 'roles' => [User::ROLE_MODERATOR]]);
        $jwt = $this->getToken($moderator->getUsername(), 'password');

        $this->requestToken($jwt, 'exam-999999')->assertStatus(403);
        $this->requestToken($jwt, 'something-else')->assertStatus(403);
    }

    public function testEveryoneMayEditAnOpenExam(): void
    {
        $exam = ExamFactory::createOne(['editableUntil' => new DateTimeImmutable('+3 days')]);

        $response = $this->requestToken($this->token, $exam->getDocumentName())
            ->assertStatus(200)
            ->json()
            ->decoded();

        $this->assertSame('edit', $response['mode']);

        // The lock moment travels along, so a connection opened before it cannot keep editing.
        $claims = $this->claims($response['token']);
        $this->assertSame('edit', $claims->get('mode'));
        $this->assertSame($exam->getEditableUntil()->getTimestamp(), $claims->get('until'));
    }

    public function testALockedExamCanOnlyBeViewed(): void
    {
        $exam = ExamFactory::createOne(['editableUntil' => new DateTimeImmutable('-1 minute')]);

        $response = $this->requestToken($this->token, $exam->getDocumentName())
            ->assertStatus(200)
            ->json()
            ->decoded();

        $this->assertSame('view', $response['mode']);
        $this->assertFalse($this->claims($response['token'])->has('until'));
    }

    public function testAnonymousStudentsGetAPseudonymPerExam(): void
    {
        $student = UserFactory::createOne(
            [
            'plainPassword' => 'password',
            'fullName' => 'Sam Student',
            'defaultAnonymous' => true,
            ]
        );
        $jwt = $this->getToken($student->getUsername(), 'password');

        $first = ExamFactory::createOne();
        $name = $this->nameIn($jwt, $first->getDocumentName());

        $this->assertStringStartsWith('Anonieme ', $name);
        $this->assertStringNotContainsString('Sam', $name);
        // Stable: the same pseudonym every time this student opens this exam.
        $this->assertSame($name, $this->nameIn($jwt, $first->getDocumentName()));

        $pseudonyms = [];
        foreach (ExamFactory::createMany(6) as $exam) {
            $pseudonyms[] = $this->nameIn($jwt, $exam->getDocumentName());
        }
        // Different exams, different animals (six equal ones by chance is 1 in 70^5).
        $this->assertGreaterThan(1, count(array_unique($pseudonyms)));
    }

    public function testStudentsWhoAreNotAnonymousShowUnderTheirName(): void
    {
        $student = UserFactory::createOne(
            [
            'plainPassword' => 'password',
            'fullName' => 'Sam Student',
            'defaultAnonymous' => false,
            ]
        );

        $jwt = $this->getToken($student->getUsername(), 'password');

        $this->assertSame('Sam Student', $this->nameIn($jwt, ExamFactory::createOne()->getDocumentName()));
    }

    public function testAnonymousCanBeOverriddenPerExamWithoutChangingAccountDefault(): void
    {
        $named = UserFactory::createOne(
            [
            'plainPassword' => 'password',
            'fullName' => 'Nina Named',
            'defaultAnonymous' => false,
            ]
        );
        $anon = UserFactory::createOne(
            [
            'plainPassword' => 'password',
            'fullName' => 'Alex Anon',
            'defaultAnonymous' => true,
            ]
        );
        $namedJwt = $this->getToken($named->getUsername(), 'password');
        $anonJwt = $this->getToken($anon->getUsername(), 'password');
        $exam = ExamFactory::createOne();
        $document = $exam->getDocumentName();

        // A normally-named user can go anonymous for just this exam.
        $forcedAnon = $this->nameIn($namedJwt, $document, true);
        $this->assertStringStartsWith('Anonieme ', $forcedAnon);
        $this->assertSame('Nina Named', $this->nameIn($namedJwt, $document));

        // A normally-anonymous user can show their real name for just this exam.
        $this->assertSame('Alex Anon', $this->nameIn($anonJwt, $document, false));
        $this->assertStringStartsWith('Anonieme ', $this->nameIn($anonJwt, $document));

        // Non-boolean anonymous values are rejected.
        $this->browser()
            ->post(
                '/api/collab/token',
                [
                    'headers' => ['Authorization' => 'Bearer ' . $namedJwt],
                    'json' => ['document' => $document, 'anonymous' => 'yes'],
                ]
            )
            ->assertStatus(400);
    }

    private function nameIn(string $jwt, string $document, ?bool $anonymous = null): string
    {
        $response = $this->requestToken($jwt, $document, $anonymous)->assertStatus(200)->json()->decoded();

        return (string) $this->claims($response['token'])->get('name');
    }

    private function claims(string $token): DataSet
    {
        $parsed = (new Parser(new JoseEncoder()))->parse($token);
        $this->assertInstanceOf(UnencryptedToken::class, $parsed);

        return $parsed->claims();
    }

    public function testInvalidDocumentNameIsRejected(): void
    {
        foreach (['', 'Collab-Test', '../etc/passwd', str_repeat('a', 101)] as $name) {
            $this->requestToken($this->token, $name)->assertStatus(400);
        }

        $notJson = [
            'headers' => ['Authorization' => 'Bearer ' . $this->token],
            'body' => 'not json',
        ];
        $this->browser()->post('/api/collab/token', $notJson)->assertStatus(400);
    }

    private function requestToken(string $jwt, string $document, ?bool $anonymous = null): KernelBrowser
    {
        $json = ['document' => $document];
        if (null !== $anonymous) {
            $json['anonymous'] = $anonymous;
        }
        $options = [
            'headers' => ['Authorization' => 'Bearer ' . $jwt],
            'json' => $json,
        ];

        return $this->browser()->post('/api/collab/token', $options);
    }
}
