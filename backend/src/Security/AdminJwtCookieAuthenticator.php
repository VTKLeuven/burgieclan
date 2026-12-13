<?php

namespace App\Security;

use Gesdinet\JWTRefreshTokenBundle\Generator\RefreshTokenGeneratorInterface;
use Gesdinet\JWTRefreshTokenBundle\Model\RefreshTokenManagerInterface;
use Lexik\Bundle\JWTAuthenticationBundle\Exception\JWTDecodeFailureException;
use Lexik\Bundle\JWTAuthenticationBundle\Exception\MissingClaimException;
use Lexik\Bundle\JWTAuthenticationBundle\Services\BlockedTokenManagerInterface;
use Lexik\Bundle\JWTAuthenticationBundle\Services\JWTTokenManagerInterface;
use Symfony\Component\DependencyInjection\Attribute\Autowire;
use Symfony\Component\HttpFoundation\Cookie;
use Symfony\Component\HttpFoundation\RedirectResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Security\Core\Authentication\Token\Storage\TokenStorageInterface;
use Symfony\Component\Security\Core\Authentication\Token\TokenInterface;
use Symfony\Component\Security\Core\Exception\AuthenticationException;
use Symfony\Component\Security\Core\Exception\CustomUserMessageAuthenticationException;
use Symfony\Component\Security\Core\Exception\UserNotFoundException;
use Symfony\Component\Security\Core\User\UserInterface;
use Symfony\Component\Security\Core\User\UserProviderInterface;
use Symfony\Component\Security\Http\Authenticator\AbstractAuthenticator;
use Symfony\Component\Security\Http\Authenticator\Passport\Badge\UserBadge;
use Symfony\Component\Security\Http\Authenticator\Passport\Passport;
use Symfony\Component\Security\Http\Authenticator\Passport\SelfValidatingPassport;
use Symfony\Component\Security\Http\EntryPoint\AuthenticationEntryPointInterface;

/**
 * Authenticates the Twig/EasyAdmin `/admin` area with the same HTTP-only JWT and refresh-token
 * cookies that the Next.js frontend sets (`BUR_jwt` / `BUR_refresh_token`, or `BUR_DEV_*` in dev).
 *
 * There is no separate admin login form or second OAuth client: anyone already signed into
 * Burgieclan with moderator/admin rights enters `/admin` straight away, an expired JWT is rotated
 * transparently via the 30-day refresh token, and unauthenticated visitors are sent to the normal
 * frontend `/login` screen with `redirectTo` back to the admin page they asked for.
 */
final class AdminJwtCookieAuthenticator extends AbstractAuthenticator implements AuthenticationEntryPointInterface
{
    /**
     * Request attribute populated when a refresh token was rotated during authentication, so
     * {@see \App\EventListener\AdminAuthListener} can attach the replacement cookies to the
     * outgoing response (whether 200, 302 or 403).
     */
    public const REFRESHED_COOKIES_ATTRIBUTE = '_admin_refreshed_auth_cookies';

    private const CLEAR_JWT_COOKIE_ATTRIBUTE = '_admin_clear_jwt_cookie';
    private const CLEAR_REFRESH_COOKIE_ATTRIBUTE = '_admin_clear_refresh_cookie';
    private const SESSION_TOKEN_KEY = '_security_main';

    /** @var list<string> */
    private const NON_DOCUMENT_FETCH_DESTS = [
        'audio',
        'empty',
        'font',
        'iframe',
        'image',
        'object',
        'script',
        'style',
        'video',
    ];

    /**
     * @param UserProviderInterface<UserInterface> $userProvider
     */
    public function __construct(
        private readonly JWTTokenManagerInterface $jwtManager,
        private readonly BlockedTokenManagerInterface $blockedTokenManager,
        private readonly RefreshTokenManagerInterface $refreshTokenManager,
        private readonly RefreshTokenGeneratorInterface $refreshTokenGenerator,
        private readonly UserProviderInterface $userProvider,
        private readonly TokenStorageInterface $tokenStorage,
        #[Autowire('%app.frontend_url%')]
        private readonly string $frontendUrl,
        #[Autowire('%app.auth_cookie.jwt%')]
        private readonly string $jwtCookieName,
        #[Autowire('%app.auth_cookie.refresh_token%')]
        private readonly string $refreshCookieName,
        #[Autowire('%gesdinet_jwt_refresh_token.ttl%')]
        private readonly int $refreshTokenTtl,
    ) {
    }

    public function supports(Request $request): bool
    {
        $path = $request->getPathInfo();
        if ('/admin' !== $path && !str_starts_with($path, '/admin/')) {
            return false;
        }

        if ('/admin/login' === $path || '/admin/logout' === $path) {
            return false;
        }

        return $request->cookies->has($this->jwtCookieName)
            || $request->cookies->has($this->refreshCookieName);
    }

    public function authenticate(Request $request): Passport
    {
        $jwt = $request->cookies->get($this->jwtCookieName);
        if (is_string($jwt) && '' !== $jwt) {
            $username = $this->resolveUsernameFromJwt($jwt);
            if (null !== $username) {
                return new SelfValidatingPassport(new UserBadge($username));
            }
        }

        $refreshTokenValue = $request->cookies->get($this->refreshCookieName);
        if (!is_string($refreshTokenValue) || '' === $refreshTokenValue) {
            if ($request->cookies->has($this->jwtCookieName)) {
                $request->attributes->set(self::CLEAR_JWT_COOKIE_ATTRIBUTE, true);
            }

            throw new CustomUserMessageAuthenticationException('Missing or expired authentication token.');
        }

        $refreshToken = $this->refreshTokenManager->get($refreshTokenValue);
        if (null === $refreshToken || !$refreshToken->isValid()) {
            if ($request->cookies->has($this->jwtCookieName)) {
                $request->attributes->set(self::CLEAR_JWT_COOKIE_ATTRIBUTE, true);
            }
            $request->attributes->set(self::CLEAR_REFRESH_COOKIE_ATTRIBUTE, true);

            throw new CustomUserMessageAuthenticationException('Invalid or expired refresh token.');
        }

        $username = $refreshToken->getUsername();
        if (null === $username || '' === $username) {
            $request->attributes->set(self::CLEAR_REFRESH_COOKIE_ATTRIBUTE, true);

            throw new CustomUserMessageAuthenticationException('Refresh token is not attached to a user.');
        }

        try {
            $user = $this->userProvider->loadUserByIdentifier($username);
        } catch (UserNotFoundException $e) {
            $this->refreshTokenManager->delete($refreshToken);
            if ($request->cookies->has($this->jwtCookieName)) {
                $request->attributes->set(self::CLEAR_JWT_COOKIE_ATTRIBUTE, true);
            }
            $request->attributes->set(self::CLEAR_REFRESH_COOKIE_ATTRIBUTE, true);

            throw $e;
        }

        // Refresh tokens are single-use. Asking storage how many rows were deleted ensures that
        // two concurrent requests carrying the same token cannot both mint replacements; the loser
        // leaves the cookies untouched so it cannot overwrite what the winner just set.
        if (0 === $this->refreshTokenManager->delete($refreshToken)) {
            throw new CustomUserMessageAuthenticationException('Refresh token was already consumed.');
        }

        $newRefreshToken = $this->refreshTokenGenerator->createForUserWithTtl(
            $user,
            $this->refreshTokenTtl
        );
        $newRefreshTokenValue = $newRefreshToken->getRefreshToken();
        $this->refreshTokenManager->save($newRefreshToken);

        $newJwt = $this->jwtManager->create($user);
        $newJwtPayload = $this->jwtManager->parse($newJwt);
        $jwtExp = isset($newJwtPayload['exp']) && is_int($newJwtPayload['exp'])
            ? $newJwtPayload['exp']
            : time() + 3600;
        $refreshExp = $newRefreshToken->getValid()?->getTimestamp()
            ?? (time() + $this->refreshTokenTtl);

        if (null !== $newRefreshTokenValue) {
            $request->attributes->set(
                self::REFRESHED_COOKIES_ATTRIBUTE,
                [
                    'jwt' => $newJwt,
                    'jwt_exp' => $jwtExp,
                    'refresh_token' => $newRefreshTokenValue,
                    'refresh_exp' => $refreshExp,
                ]
            );
        }

        return new SelfValidatingPassport(
            new UserBadge($user->getUserIdentifier(), static fn (): UserInterface => $user)
        );
    }

    public function createToken(Passport $passport, string $firewallName): TokenInterface
    {
        return new AdminJwtToken(
            $passport->getUser(),
            $firewallName,
            $passport->getUser()->getRoles()
        );
    }

    public function onAuthenticationSuccess(Request $request, TokenInterface $token, string $firewallName): ?Response
    {
        return null;
    }

    public function onAuthenticationFailure(Request $request, AuthenticationException $exception): Response
    {
        // Never fall back to a stale session token if the auth cookies are rejected.
        $this->tokenStorage->setToken(null);
        if ($request->hasPreviousSession()) {
            $request->getSession()->remove(self::SESSION_TOKEN_KEY);
        }

        if ($this->isNonDocumentRequest($request)) {
            return new Response('Authentication required', Response::HTTP_UNAUTHORIZED);
        }

        $response = $this->buildFrontendLoginRedirect($request);
        $secure = $request->isSecure();

        $userNotFound = $exception instanceof UserNotFoundException
            || $exception->getPrevious() instanceof UserNotFoundException;

        $clearJwt = $request->attributes->getBoolean(self::CLEAR_JWT_COOKIE_ATTRIBUTE)
            || ($userNotFound && $request->cookies->has($this->jwtCookieName));
        if ($clearJwt) {
            $response->headers->clearCookie(
                $this->jwtCookieName,
                '/',
                null,
                $secure,
                true,
                Cookie::SAMESITE_LAX
            );
        }

        $clearRefresh = $request->attributes->getBoolean(self::CLEAR_REFRESH_COOKIE_ATTRIBUTE)
            || ($userNotFound && $request->cookies->has($this->refreshCookieName));
        if ($clearRefresh) {
            $response->headers->clearCookie(
                $this->refreshCookieName,
                '/',
                null,
                $secure,
                true,
                Cookie::SAMESITE_LAX
            );
        }

        return $response;
    }

    public function start(Request $request, ?AuthenticationException $authException = null): Response
    {
        if ($this->isNonDocumentRequest($request)) {
            return new Response('Authentication required', Response::HTTP_UNAUTHORIZED);
        }

        return $this->buildFrontendLoginRedirect($request);
    }

    private function resolveUsernameFromJwt(string $jwt): ?string
    {
        try {
            $payload = $this->jwtManager->parse($jwt);
        } catch (JWTDecodeFailureException) {
            return null;
        }

        try {
            if ($this->blockedTokenManager->has($payload)) {
                return null;
            }
        } catch (MissingClaimException) {
            // Older JWTs without a jti claim cannot be looked up in the blocklist.
        }

        $username = $payload[$this->jwtManager->getUserIdClaim()] ?? null;

        return is_string($username) && '' !== $username ? $username : null;
    }

    private function buildFrontendLoginRedirect(Request $request): RedirectResponse
    {
        // Only bounce back to the original admin URL for safe GET/HEAD navigations so an expired
        // form POST never gets turned into a GET against a POST-only endpoint after login.
        $target = $request->isMethodSafe() ? $request->getRequestUri() : '/admin';
        if (!str_starts_with($target, '/') || str_starts_with($target, '//')) {
            $target = '/admin';
        }

        $loginUrl = rtrim($this->frontendUrl, '/') . '/login?redirectTo=' . rawurlencode($target);

        return new RedirectResponse($loginUrl);
    }

    private function isNonDocumentRequest(Request $request): bool
    {
        if ($request->isXmlHttpRequest()) {
            return true;
        }

        $fetchDest = strtolower((string) $request->headers->get('Sec-Fetch-Dest', ''));

        return '' !== $fetchDest && in_array($fetchDest, self::NON_DOCUMENT_FETCH_DESTS, true);
    }
}
