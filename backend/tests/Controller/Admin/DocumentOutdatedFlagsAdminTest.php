<?php

namespace App\Tests\Controller\Admin;

use App\Entity\DocumentOutdatedFlag;
use App\Entity\User;
use App\Factory\DocumentFactory;
use App\Factory\DocumentOutdatedFlagFactory;
use App\Factory\UserFactory;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Bundle\FrameworkBundle\KernelBrowser;
use Symfony\Bundle\FrameworkBundle\Test\WebTestCase;
use Zenstruck\Foundry\Test\ResetDatabase;

/**
 * Outdated flags in the admin: the count on the documents list, the "Outdated" filter, the list
 * of flags with who flagged, and "Clear outdated flags" on a document.
 */
class DocumentOutdatedFlagsAdminTest extends WebTestCase
{
    use ResetDatabase;

    private function moderatorClient(): KernelBrowser
    {
        $client = static::createClient();
        $client->loginUser(UserFactory::createOne(['roles' => [User::ROLE_MODERATOR]]));

        return $client;
    }

    public function testTheOutdatedFilterKeepsDocumentsFromTheThresholdOn(): void
    {
        $client = $this->moderatorClient();
        $outdated = DocumentFactory::createOne(['under_review' => false, 'name' => 'Oude samenvatting']);
        $flaggedOnce = DocumentFactory::createOne(['under_review' => false, 'name' => 'Recente samenvatting']);
        DocumentOutdatedFlagFactory::createMany(DocumentOutdatedFlag::THRESHOLD, ['document' => $outdated]);
        DocumentOutdatedFlagFactory::createOne(['document' => $flaggedOnce]);

        $crawler = $client->request('GET', 'https://localhost/admin/document?filters[outdatedFlags]=1');
        self::assertResponseIsSuccessful();
        self::assertStringContainsString('Oude samenvatting', $crawler->filter('table')->text());
        self::assertStringNotContainsString('Recente samenvatting', $crawler->filter('table')->text());

        $crawler = $client->request('GET', 'https://localhost/admin/document?filters[outdatedFlags]=0');
        self::assertStringNotContainsString('Oude samenvatting', $crawler->filter('table')->text());
        self::assertStringContainsString('Recente samenvatting', $crawler->filter('table')->text());
    }

    public function testTheFlagsListShowsWhoFlaggedAndWhy(): void
    {
        $client = $this->moderatorClient();
        $document = DocumentFactory::createOne(['under_review' => false]);
        $flagger = UserFactory::createOne(['fullName' => 'Fien Flagger']);
        DocumentOutdatedFlagFactory::createOne(
            [
            'document' => $document,
            'creator' => $flagger,
            'note' => 'Nieuwe prof sinds 2025',
            ]
        );
        DocumentOutdatedFlagFactory::createOne(['note' => 'Over een ander document']);

        // From the document's edit page, through its "Show outdated flags" link.
        $crawler = $client->request('GET', sprintf('https://localhost/admin/document/%d/edit', $document->getId()));
        $crawler = $client->click($crawler->filter('a.action-showOutdatedFlags')->link());
        self::assertResponseIsSuccessful();
        $table = $crawler->filter('table')->text();
        self::assertStringContainsString('Nieuwe prof sinds 2025', $table);
        self::assertStringContainsString('Fien Flagger', $table);
        self::assertStringNotContainsString('Over een ander document', $table);
    }

    public function testClearingTakesEveryFlagOffTheDocument(): void
    {
        $client = $this->moderatorClient();
        $document = DocumentFactory::createOne(['under_review' => false]);
        $other = DocumentFactory::createOne(['under_review' => false]);
        DocumentOutdatedFlagFactory::createMany(3, ['document' => $document]);
        DocumentOutdatedFlagFactory::createOne(['document' => $other]);

        $crawler = $client->request('GET', sprintf('https://localhost/admin/document/%d/edit', $document->getId()));
        self::assertResponseIsSuccessful();
        $client->submit(
            $crawler->filter('form[action*="/admin/document/outdated-flags/clear"]')
                ->selectButton('Clear outdated flags')
                ->form()
        );

        self::assertResponseRedirects();
        self::assertSame(0, $this->flagCount($document->getId()));
        self::assertSame(1, $this->flagCount($other->getId()));
    }

    public function testClearingWithoutAValidTokenChangesNothing(): void
    {
        $client = $this->moderatorClient();
        $document = DocumentFactory::createOne(['under_review' => false]);
        DocumentOutdatedFlagFactory::createMany(2, ['document' => $document]);

        $client->request(
            'POST',
            'https://localhost/admin/document/outdated-flags/clear?entityId=' . $document->getId(),
            ['_token' => 'forged']
        );
        self::assertResponseRedirects();
        self::assertSame(2, $this->flagCount($document->getId()));
    }

    private function flagCount(int $documentId): int
    {
        return static::getContainer()->get(EntityManagerInterface::class)
            ->getRepository(DocumentOutdatedFlag::class)
            ->count(['document' => $documentId]);
    }
}
