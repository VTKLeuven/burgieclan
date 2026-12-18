<?php

namespace App\Tests\Api;

use App\Constants\OutdatedReason;
use App\Entity\Document;
use App\Entity\DocumentOutdatedFlag;
use App\Entity\User;
use App\Factory\DocumentFactory;
use App\Factory\DocumentOutdatedFlagFactory;
use App\Factory\UserFactory;
use Doctrine\ORM\EntityManagerInterface;
use Zenstruck\Browser\KernelBrowser;

class DocumentOutdatedFlagTest extends ApiTestCase
{
    public function testFlagChangeAndTakeBack(): void
    {
        $document = DocumentFactory::createOne(['under_review' => false]);
        $url = $this->url($document);

        $this->send($this->token, 'GET', $url)
            ->assertStatus(200)
            ->assertJsonMatches('count', 0)
            ->assertJsonMatches('threshold', DocumentOutdatedFlag::THRESHOLD)
            ->assertJsonMatches('outdated', false)
            ->assertJsonMatches('currentUserFlag', null);

        $this->send($this->token, 'POST', $url, ['reason' => 'professor', 'note' => 'Nu prof. Peeters'])
            ->assertStatus(200)
            ->assertJsonMatches('count', 1)
            ->assertJsonMatches('currentUserFlag.reason', 'professor')
            ->assertJsonMatches('currentUserFlag.note', 'Nu prof. Peeters')
            ->assertJsonMatches('notes', ['Nu prof. Peeters']);

        // Flagging again changes the reason; it does not count twice.
        $this->send($this->token, 'POST', $url, ['reason' => 'material'])
            ->assertStatus(200)
            ->assertJsonMatches('count', 1)
            ->assertJsonMatches('currentUserFlag.reason', 'material')
            ->assertJsonMatches('currentUserFlag.note', null)
            ->assertJsonMatches('reasons', [['reason' => 'material', 'count' => 1]]);

        $this->send($this->token, 'DELETE', $url)
            ->assertStatus(200)
            ->assertJsonMatches('count', 0)
            ->assertJsonMatches('currentUserFlag', null);

        // Taking back a flag you do not have is not an error.
        $this->send($this->token, 'DELETE', $url)->assertStatus(200)->assertJsonMatches('count', 0);
    }

    public function testRequiresLogin(): void
    {
        $document = DocumentFactory::createOne(['under_review' => false]);

        $this->browser()->get($this->url($document))->assertStatus(401);
        $this->browser()->post($this->url($document), ['json' => ['reason' => 'other']])->assertStatus(401);
    }

    public function testRejectsBadInput(): void
    {
        $url = $this->url(DocumentFactory::createOne(['under_review' => false]));

        $this->send($this->token, 'POST', $url, [])->assertStatus(400);
        $this->send($this->token, 'POST', $url, ['reason' => 'boring'])->assertStatus(400);
        $this->send($this->token, 'POST', $url, ['reason' => 'other', 'note' => ['x']])->assertStatus(400);
        $this->send(
            $this->token,
            'POST',
            $url,
            [
            'reason' => 'other',
            'note' => str_repeat('a', DocumentOutdatedFlag::NOTE_MAX_LENGTH + 1),
            ]
        )->assertStatus(400);
        $this->send($this->token, 'GET', $url)->assertJsonMatches('count', 0);
    }

    public function testNoteIsStoredAsOneLineOfPlainText(): void
    {
        $url = $this->url(DocumentFactory::createOne(['under_review' => false]));

        $this->send($this->token, 'POST', $url, ['reason' => 'other', 'note' => "  <b>a</b>\n\tb\u{0000}c  "])
            ->assertStatus(200)
            ->assertJsonMatches('currentUserFlag.note', '<b>a</b> b c');

        // Only whitespace is no note at all.
        $this->send($this->token, 'POST', $url, ['reason' => 'other', 'note' => " \n "])
            ->assertJsonMatches('currentUserFlag.note', null)
            ->assertJsonMatches('notes', []);
    }

    public function testOutdatedFromTheThresholdOnWithoutNamingAnyone(): void
    {
        // Explicit unique names: DocumentFactory::word() can generate a 1-letter word ("a"),
        // which DocumentRepository::extractSearchTerms() ignores, making /api/search return [].
        $document = DocumentFactory::createOne(['under_review' => false, 'name' => 'OutdatedFlagTargetDocument']);
        $other = DocumentFactory::createOne(
            [
            'under_review' => false,
            'course' => $document->getCourse(),
            'name' => 'OutdatedFlagSiblingDocument',
            ]
        );
        DocumentOutdatedFlagFactory::createMany(2, ['document' => $document, 'reason' => OutdatedReason::PROFESSOR]);
        DocumentOutdatedFlagFactory::createOne(['document' => $document, 'reason' => OutdatedReason::CONTENT]);
        DocumentOutdatedFlagFactory::createOne(
            [
            'document' => $document,
            'reason' => OutdatedReason::OTHER,
            'note' => 'Hoofdstuk 3 is weg',
            ]
        );
        DocumentOutdatedFlagFactory::createOne(['document' => $other]);

        $this->send($this->token, 'GET', $this->url($document))->assertJsonMatches('outdated', false);
        $this->assertOutdatedInApi($document, false);

        $json = $this->send($this->token, 'POST', $this->url($document), ['reason' => 'professor'])
            ->assertStatus(200)
            ->assertJsonMatches('count', DocumentOutdatedFlag::THRESHOLD)
            ->assertJsonMatches('outdated', true)
            ->assertJsonMatches('notes', ['Hoofdstuk 3 is weg'])
            ->json()
            ->decoded();

        $this->assertSame(
            [
                ['reason' => 'professor', 'count' => 3],
                ['reason' => 'content', 'count' => 1],
                ['reason' => 'other', 'count' => 1],
            ],
            $json['reasons']
        );
        $this->assertSame(
            ['id', 'count', 'threshold', 'outdated', 'reasons', 'notes', 'currentUserFlag'],
            array_keys($json)
        );

        $this->assertOutdatedInApi($document, true);
        $this->assertOutdatedInApi($other, false);
    }

    public function testDocumentsUnderReviewCannotBeFlagged(): void
    {
        $someoneElses = DocumentFactory::createOne(['under_review' => true, 'creator' => UserFactory::new()]);
        $this->send($this->token, 'GET', $this->url($someoneElses))->assertStatus(404);
        $this->send($this->token, 'POST', $this->url($someoneElses), ['reason' => 'other'])->assertStatus(404);

        $user = UserFactory::createOne(['plainPassword' => 'password']);
        $mine = DocumentFactory::createOne(['under_review' => true, 'creator' => $user]);
        $token = $this->getToken($user->getUsername(), 'password');
        $this->send($token, 'POST', $this->url($mine), ['reason' => 'other'])->assertStatus(409);
    }

    public function testReplacingTheFileClearsTheFlags(): void
    {
        $document = DocumentFactory::createOne(['under_review' => false, 'file_name' => 'old.pdf']);
        DocumentOutdatedFlagFactory::createMany(DocumentOutdatedFlag::THRESHOLD, ['document' => $document]);

        $entityManager = self::getContainer()->get(EntityManagerInterface::class);
        $entity = $entityManager->find(Document::class, $document->getId());
        $entity->setName('Renamed');
        $entityManager->flush();
        $this->assertSame(DocumentOutdatedFlag::THRESHOLD, $this->flagCount($document));

        $entity->setFileName('new.pdf');
        $entityManager->flush();
        $this->assertSame(0, $this->flagCount($document));
    }

    public function testFlaggingIsLimitedPerUserExceptForModerators(): void
    {
        $document = DocumentFactory::createOne(['under_review' => false]);
        $moderator = UserFactory::createOne(['plainPassword' => 'password', 'roles' => [User::ROLE_MODERATOR]]);
        $moderatorToken = $this->getToken($moderator->getUsername(), 'password');
        // One browser, not rebooted between requests: see ApiTestCase::getToken().
        $browser = $this->browser();
        $browser->client()->disableReboot();

        for ($i = 0; $i < 15; $i++) {
            $this->send($this->token, 'POST', $this->url($document), ['reason' => 'other'], $browser)
                ->assertStatus(200);
            $this->send($this->token, 'DELETE', $this->url($document), null, $browser)->assertStatus(200);
        }
        $response = $this->send($this->token, 'POST', $this->url($document), ['reason' => 'other'], $browser)
            ->assertStatus(429)
            ->client()
            ->getResponse();
        $this->assertGreaterThan(0, (int) $response->headers->get('Retry-After'));

        for ($i = 0; $i < 31; $i++) {
            $this->send($moderatorToken, 'POST', $this->url($document), ['reason' => 'other'], $browser)
                ->assertStatus(200);
        }
    }

    public function testConcurrentUpsertDoesNotCloseEntityManager(): void
    {
        $user = UserFactory::createOne();
        $document = DocumentFactory::createOne(['under_review' => false]);

        $entityManager = self::getContainer()->get(EntityManagerInterface::class);
        $repo = $entityManager->getRepository(DocumentOutdatedFlag::class);
        $managedUser = $entityManager->find(User::class, $user->getId());
        $managedDoc = $entityManager->find(Document::class, $document->getId());
        $this->assertNotNull($managedUser);
        $this->assertNotNull($managedDoc);

        $repo->upsert($managedUser, $managedDoc, OutdatedReason::PROFESSOR, 'First');
        $repo->upsert($managedUser, $managedDoc, OutdatedReason::MATERIAL, 'Second');

        $this->assertTrue($entityManager->isOpen());
        $flags = $repo->findBy(['document' => $managedDoc]);
        $this->assertCount(1, $flags);
        $this->assertSame(OutdatedReason::MATERIAL, $flags[0]->getReason());
        $this->assertSame('Second', $flags[0]->getNote());
    }

    private function assertOutdatedInApi(object $document, bool $outdated): void
    {
        $this->send($this->token, 'GET', '/api/documents/' . $document->getId())
            ->assertStatus(200)
            ->assertJsonMatches('outdated', $outdated);

        $members = $this->send(
            $this->token,
            'GET',
            '/api/documents?course=/api/courses/' . $document->getCourse()->getId() . '&includeFileMetadata=false'
        )->assertStatus(200)->json()->decoded()['hydra:member'];
        $row = $this->rowOf($members, $document);
        $this->assertCount(1, $row);
        $this->assertSame($outdated, $row[0]['outdated']);

        $results = $this->send($this->token, 'GET', '/api/search?searchText=' . urlencode($document->getName()))
            ->assertStatus(200)
            ->json()
            ->decoded()['documents'];
        $row = $this->rowOf($results, $document);
        $this->assertCount(1, $row);
        $this->assertSame($outdated, $row[0]['outdated']);
    }

    /** @param array<int, array<string, mixed>> $rows */
    private function rowOf(array $rows, object $document): array
    {
        $iri = '/api/documents/' . $document->getId();

        return array_values(array_filter($rows, fn(array $row): bool => $row['@id'] === $iri));
    }

    private function flagCount(object $document): int
    {
        return self::getContainer()->get(EntityManagerInterface::class)
            ->getRepository(DocumentOutdatedFlag::class)
            ->count(['document' => $document->getId()]);
    }

    private function url(object $document): string
    {
        return '/api/documents/' . $document->getId() . '/outdated_flags';
    }

    private function send(
        string $token,
        string $method,
        string $url,
        ?array $json = null,
        ?KernelBrowser $browser = null
    ): KernelBrowser {
        $options = ['headers' => ['Authorization' => 'Bearer ' . $token]];
        if (null !== $json) {
            $options['json'] = $json;
        }

        return ($browser ?? $this->browser())->request($method, $url, $options);
    }
}
