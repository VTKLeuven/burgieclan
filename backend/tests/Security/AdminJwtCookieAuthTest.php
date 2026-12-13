<?php

namespace App\Tests\Security;

use App\Entity\User;
use App\Factory\UserFactory;
use Doctrine\ORM\EntityManagerInterface;
use Gesdinet\JWTRefreshTokenBundle\Generator\RefreshTokenGeneratorInterface;
use Gesdinet\JWTRefreshTokenBundle\Model\RefreshTokenManagerInterface;
use Lexik\Bundle\JWTAuthenticationBundle\Services\BlockedTokenManagerInterface;
use Lexik\Bundle\JWTAuthenticationBundle\Services\JWTTokenManagerInterface;
use Symfony\Bundle\FrameworkBundle\KernelBrowser;
use Symfony\Bundle\FrameworkBundle\Test\WebTestCase;
use Symfony\Component\BrowserKit\Cookie as BrowserCookie;
use Symfony\Component\HttpFoundation\Cookie as HttpCookie;
use Zenstruck\Foundry\Test\Factories;
use Zenstruck\Foundry\Test\ResetDatabase;

class AdminJwtCookieAuthTest extends WebTestCase
{
    use Factories;
    use ResetDatabase;

    private function frontendUrl(): string
    {
        return rtrim((string) static::getContainer()->getParameter('app.frontend_url'), '/');
    }

    private function jwtCookieName(): string
    {
        return (string) static::getContainer()->getParameter('app.auth_cookie.jwt');
    }

    private function refreshCookieName(): string
    {
        return (string) static::getContainer()->getParameter('app.auth_cookie.refresh_token');
    }

    private function createJwt(User $user): string
    {
        /** @var JWTTokenManagerInterface $jwtManager */
        $jwtManager = static::getContainer()->get(JWTTokenManagerInterface::class);

        return $jwtManager->create($user);
    }

    private function createRefreshToken(User $user, int $ttl = 3600): string
    {
        /** @var RefreshTokenGeneratorInterface $generator */
        $generator = static::getContainer()->get(RefreshTokenGeneratorInterface::class);
        /** @var RefreshTokenManagerInterface $manager */
        $manager = static::getContainer()->get(RefreshTokenManagerInterface::class);

        $token = $generator->createForUserWithTtl($user, $ttl);
        $value = (string) $token->getRefreshToken();
        $manager->save($token);

        return $value;
    }

    private function setCookie(KernelBrowser $client, string $name, string $value): void
    {
        $client->getCookieJar()->set(new BrowserCookie($name, $value, null, '/'));
    }

    private function findResponseCookie(KernelBrowser $client, string $name): ?HttpCookie
    {
        foreach ($client->getResponse()->headers->getCookies() as $cookie) {
            if ($cookie->getName() === $name) {
                return $cookie;
            }
        }

        return null;
    }

    public function testUnauthenticatedVisitorIsRedirectedToFrontendLogin(): void
    {
        $client = static::createClient();
        $client->request('GET', '/admin/document-pending?page=2');

        self::assertResponseStatusCodeSame(302);
        self::assertSame(
            $this->frontendUrl() . '/login?redirectTo=' . rawurlencode('/admin/document-pending?page=2'),
            $client->getResponse()->headers->get('Location')
        );
    }

    public function testUnauthenticatedPostFallsBackToAdminRootInRedirectTo(): void
    {
        $client = static::createClient();
        $client->request('POST', '/admin/document-pending/approve?entityId=1');

        self::assertResponseStatusCodeSame(302);
        self::assertSame(
            $this->frontendUrl() . '/login?redirectTo=' . rawurlencode('/admin'),
            $client->getResponse()->headers->get('Location')
        );
    }

    public function testUnauthenticatedSubresourceReturns401InsteadOfRedirect(): void
    {
        $client = static::createClient();
        $client->request('GET', '/admin/document-pending', [], [], ['HTTP_SEC_FETCH_DEST' => 'iframe']);

        self::assertResponseStatusCodeSame(401);
    }

    public function testLegacyAdminLoginRouteForwardsToAdminAndThenFrontendLogin(): void
    {
        $client = static::createClient();
        $client->request('GET', '/admin/login');

        self::assertResponseRedirects('/admin');
        $client->followRedirect();

        self::assertResponseStatusCodeSame(302);
        self::assertSame(
            $this->frontendUrl() . '/login?redirectTo=' . rawurlencode('/admin'),
            $client->getResponse()->headers->get('Location')
        );
    }

    public function testSignedInModeratorWithJwtCookieEntersAdminDirectly(): void
    {
        $client = static::createClient();
        $moderator = UserFactory::createOne(['roles' => [User::ROLE_MODERATOR]]);

        $this->setCookie($client, $this->jwtCookieName(), $this->createJwt($moderator));
        $client->request('GET', '/admin/document-pending');

        self::assertResponseIsSuccessful();
    }

    public function testSignedInStudentWithoutModeratorRoleGets403WithoutRedirectLoop(): void
    {
        $client = static::createClient();
        $student = UserFactory::createOne(['roles' => []]);

        $this->setCookie($client, $this->jwtCookieName(), $this->createJwt($student));
        $client->request('GET', '/admin/document-pending');

        self::assertResponseStatusCodeSame(403);
    }

    public function testRevokingRoleInDatabaseTakesEffectImmediatelyDespiteValidJwt(): void
    {
        $client = static::createClient();
        $user = UserFactory::createOne(['roles' => [User::ROLE_MODERATOR]]);
        $jwt = $this->createJwt($user);

        // Demote in DB after the JWT was minted.
        $user->setRoles([]);
        /** @var EntityManagerInterface $em */
        $em = static::getContainer()->get(EntityManagerInterface::class);
        $em->flush();

        $this->setCookie($client, $this->jwtCookieName(), $jwt);
        $client->request('GET', '/admin/document-pending');

        self::assertResponseStatusCodeSame(403);
    }

    public function testRemovingFrontendCookiesLogsModeratorOutOfAdminImmediately(): void
    {
        $client = static::createClient();
        $moderator = UserFactory::createOne(['roles' => [User::ROLE_MODERATOR]]);

        // First request establishes a Symfony session (BUR_TEST_PHPSESSID) alongside the JWT.
        $this->setCookie($client, $this->jwtCookieName(), $this->createJwt($moderator));
        $client->request('GET', '/admin/document-pending');
        self::assertResponseIsSuccessful();

        // Simulate logging out on the Next.js frontend: JWT cookie is deleted, PHP session remains.
        $client->getCookieJar()->expire($this->jwtCookieName(), '/');

        $client->request('GET', '/admin/document-pending');
        self::assertResponseStatusCodeSame(302);
        self::assertSame(
            $this->frontendUrl() . '/login?redirectTo=' . rawurlencode('/admin/document-pending'),
            $client->getResponse()->headers->get('Location')
        );
    }

    public function testBlocklistedJwtIsRejectedAndCleared(): void
    {
        $client = static::createClient();
        $moderator = UserFactory::createOne(['roles' => [User::ROLE_MODERATOR]]);
        $jwt = $this->createJwt($moderator);

        /** @var JWTTokenManagerInterface $jwtManager */
        $jwtManager = static::getContainer()->get(JWTTokenManagerInterface::class);
        /** @var BlockedTokenManagerInterface $blockedManager */
        $blockedManager = static::getContainer()->get(BlockedTokenManagerInterface::class);
        $blockedManager->add($jwtManager->parse($jwt));

        $this->setCookie($client, $this->jwtCookieName(), $jwt);
        $client->request('GET', '/admin/document-pending');

        self::assertResponseStatusCodeSame(302);
        self::assertSame(
            $this->frontendUrl() . '/login?redirectTo=' . rawurlencode('/admin/document-pending'),
            $client->getResponse()->headers->get('Location')
        );

        $clearedJwt = $this->findResponseCookie($client, $this->jwtCookieName());
        self::assertNotNull($clearedJwt);
        self::assertLessThanOrEqual(time(), $clearedJwt->getExpiresTime());
    }

    public function testValidRefreshTokenSilentlyRotatesSessionWhenJwtIsMissing(): void
    {
        $client = static::createClient();
        $moderator = UserFactory::createOne(['roles' => [User::ROLE_MODERATOR]]);
        $oldRefreshValue = $this->createRefreshToken($moderator);

        $this->setCookie($client, $this->refreshCookieName(), $oldRefreshValue);
        $client->request('GET', '/admin/document-pending');

        self::assertResponseIsSuccessful();

        $newJwtCookie = $this->findResponseCookie($client, $this->jwtCookieName());
        $newRefreshCookie = $this->findResponseCookie($client, $this->refreshCookieName());
        self::assertNotNull($newJwtCookie);
        self::assertNotNull($newRefreshCookie);
        self::assertNotEmpty((string) $newJwtCookie->getValue());
        self::assertNotEmpty((string) $newRefreshCookie->getValue());
        self::assertNotSame($oldRefreshValue, $newRefreshCookie->getValue());
        self::assertTrue($newJwtCookie->isHttpOnly());
        self::assertTrue($newRefreshCookie->isHttpOnly());
        self::assertSame('lax', $newJwtCookie->getSameSite());
        self::assertSame('lax', $newRefreshCookie->getSameSite());

        // Old single-use refresh token was revoked; new one exists in storage.
        /** @var RefreshTokenManagerInterface $refreshManager */
        $refreshManager = static::getContainer()->get(RefreshTokenManagerInterface::class);
        self::assertNull($refreshManager->get($oldRefreshValue));
        self::assertNotNull($refreshManager->get((string) $newRefreshCookie->getValue()));
    }

    public function testStudentWithRefreshTokenGets403AndStillReceivesRotatedCookies(): void
    {
        $client = static::createClient();
        $student = UserFactory::createOne(['roles' => []]);
        $oldRefreshValue = $this->createRefreshToken($student);

        $this->setCookie($client, $this->refreshCookieName(), $oldRefreshValue);
        $client->request('GET', '/admin/document-pending');

        self::assertResponseStatusCodeSame(403);

        $newJwtCookie = $this->findResponseCookie($client, $this->jwtCookieName());
        $newRefreshCookie = $this->findResponseCookie($client, $this->refreshCookieName());
        self::assertNotNull($newJwtCookie);
        self::assertNotNull($newRefreshCookie);
        self::assertNotSame($oldRefreshValue, $newRefreshCookie->getValue());
    }

    public function testExpiredRefreshTokenRedirectsToFrontendLoginAndClearsCookies(): void
    {
        $client = static::createClient();
        $moderator = UserFactory::createOne(['roles' => [User::ROLE_MODERATOR]]);
        $expiredRefreshValue = $this->createRefreshToken($moderator, -60);

        $this->setCookie($client, $this->refreshCookieName(), $expiredRefreshValue);
        $client->request('GET', '/admin/document-pending');

        self::assertResponseStatusCodeSame(302);
        self::assertSame(
            $this->frontendUrl() . '/login?redirectTo=' . rawurlencode('/admin/document-pending'),
            $client->getResponse()->headers->get('Location')
        );

        $clearedRefresh = $this->findResponseCookie($client, $this->refreshCookieName());
        self::assertNotNull($clearedRefresh);
        self::assertLessThanOrEqual(time(), $clearedRefresh->getExpiresTime());
    }

    public function testSwitchingFrontendJwtCookieSwitchesAdminUser(): void
    {
        $client = static::createClient();
        $alice = UserFactory::createOne(['username' => 'alice_mod', 'roles' => [User::ROLE_MODERATOR]]);
        $bob = UserFactory::createOne(['username' => 'bob_mod', 'roles' => [User::ROLE_MODERATOR]]);

        $this->setCookie($client, $this->jwtCookieName(), $this->createJwt($alice));
        $crawler = $client->request('GET', '/admin/document-pending');
        self::assertResponseIsSuccessful();
        self::assertStringContainsString('alice_mod', $crawler->text());

        $this->setCookie($client, $this->jwtCookieName(), $this->createJwt($bob));
        $crawler = $client->request('GET', '/admin/document-pending');
        self::assertResponseIsSuccessful();
        self::assertStringContainsString('bob_mod', $crawler->text());
    }

    public function testAdminLogoutRevokesTokensClearsCookiesAndRedirectsToFrontendLogin(): void
    {
        $client = static::createClient();
        $moderator = UserFactory::createOne(['roles' => [User::ROLE_MODERATOR]]);
        $jwt = $this->createJwt($moderator);
        $refreshValue = $this->createRefreshToken($moderator);

        $this->setCookie($client, $this->jwtCookieName(), $jwt);
        $this->setCookie($client, $this->refreshCookieName(), $refreshValue);

        $crawler = $client->request('GET', '/admin/document-pending');
        self::assertResponseIsSuccessful();

        $logoutLink = $crawler->filter('a[href*="/admin/logout"]');
        self::assertGreaterThan(0, $logoutLink->count(), 'EasyAdmin user menu must expose the logout link.');

        $client->request('GET', (string) $logoutLink->first()->attr('href'));

        self::assertResponseStatusCodeSame(302);
        self::assertSame($this->frontendUrl() . '/login', $client->getResponse()->headers->get('Location'));

        $clearedJwt = $this->findResponseCookie($client, $this->jwtCookieName());
        $clearedRefresh = $this->findResponseCookie($client, $this->refreshCookieName());
        self::assertNotNull($clearedJwt);
        self::assertNotNull($clearedRefresh);
        self::assertLessThanOrEqual(time(), $clearedJwt->getExpiresTime());
        self::assertLessThanOrEqual(time(), $clearedRefresh->getExpiresTime());

        // Refresh token was deleted from storage.
        /** @var RefreshTokenManagerInterface $refreshManager */
        $refreshManager = static::getContainer()->get(RefreshTokenManagerInterface::class);
        self::assertNull($refreshManager->get($refreshValue));

        // JWT was blocklisted by Lexik's BlockJWTListener on the same LogoutEvent.
        /** @var JWTTokenManagerInterface $jwtManager */
        $jwtManager = static::getContainer()->get(JWTTokenManagerInterface::class);
        /** @var BlockedTokenManagerInterface $blockedManager */
        $blockedManager = static::getContainer()->get(BlockedTokenManagerInterface::class);
        self::assertTrue($blockedManager->has($jwtManager->parse($jwt)));
    }
}
