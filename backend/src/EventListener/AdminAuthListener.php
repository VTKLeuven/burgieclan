<?php

namespace App\EventListener;

use App\Security\AdminJwtCookieAuthenticator;
use App\Security\AdminJwtToken;
use Gesdinet\JWTRefreshTokenBundle\Model\RefreshTokenManagerInterface;
use Symfony\Component\DependencyInjection\Attribute\Autowire;
use Symfony\Component\EventDispatcher\Attribute\AsEventListener;
use Symfony\Component\HttpFoundation\Cookie;
use Symfony\Component\HttpFoundation\RedirectResponse;
use Symfony\Component\HttpFoundation\RequestStack;
use Symfony\Component\HttpKernel\Event\ResponseEvent;
use Symfony\Component\HttpKernel\KernelEvents;
use Symfony\Component\Security\Http\Event\CheckRefreshedUserEvent;
use Symfony\Component\Security\Http\Event\LogoutEvent;

/**
 * Keeps the `/admin` session in step with the shared frontend JWT cookies:
 *
 *  - writes refreshed `BUR_jwt` and `BUR_refresh_token` cookies onto whatever response an admin
 *    request produces (200, 302 or 403), so a rotated single-use refresh token is never lost;
 *  - drops a cached {@see AdminJwtToken} from the PHP session if the user logged out on the
 *    frontend (both cookies gone), while leaving PHPUnit's `TestBrowserToken` untouched;
 *  - on `/admin/logout` (EasyAdmin's "Sign out"), revokes the refresh token, clears the shared
 *    cookies and sends the browser to the frontend `/login` page. Lexik's `BlockJWTListener`
 *    already blocklists the JWT on the same `LogoutEvent` at priority 0.
 */
final class AdminAuthListener
{
    public function __construct(
        private readonly RequestStack $requestStack,
        private readonly RefreshTokenManagerInterface $refreshTokenManager,
        #[Autowire('%app.frontend_url%')]
        private readonly string $frontendUrl,
        #[Autowire('%app.auth_cookie.jwt%')]
        private readonly string $jwtCookieName,
        #[Autowire('%app.auth_cookie.refresh_token%')]
        private readonly string $refreshCookieName,
    ) {
    }

    #[AsEventListener(event: KernelEvents::RESPONSE)]
    public function onKernelResponse(ResponseEvent $event): void
    {
        if (!$event->isMainRequest()) {
            return;
        }

        $request = $event->getRequest();
        $refreshed = $request->attributes->get(AdminJwtCookieAuthenticator::REFRESHED_COOKIES_ATTRIBUTE);
        if (!is_array($refreshed)) {
            return;
        }

        $jwt = $refreshed['jwt'] ?? null;
        $jwtExp = $refreshed['jwt_exp'] ?? null;
        $refreshToken = $refreshed['refresh_token'] ?? null;
        $refreshExp = $refreshed['refresh_exp'] ?? null;

        if (!is_string($jwt) || !is_int($jwtExp) || !is_string($refreshToken) || !is_int($refreshExp)) {
            return;
        }

        $secure = $request->isSecure();
        $response = $event->getResponse();

        $response->headers->setCookie(
            Cookie::create($this->jwtCookieName)
                ->withValue($jwt)
                ->withExpires($jwtExp)
                ->withPath('/')
                ->withSecure($secure)
                ->withHttpOnly(true)
                ->withSameSite(Cookie::SAMESITE_LAX)
        );

        $response->headers->setCookie(
            Cookie::create($this->refreshCookieName)
                ->withValue($refreshToken)
                ->withExpires($refreshExp)
                ->withPath('/')
                ->withSecure($secure)
                ->withHttpOnly(true)
                ->withSameSite(Cookie::SAMESITE_LAX)
        );
    }

    #[AsEventListener(event: CheckRefreshedUserEvent::class, dispatcher: 'security.event_dispatcher.main')]
    public function onCheckRefreshedUser(CheckRefreshedUserEvent $event): void
    {
        if (!$event->getToken() instanceof AdminJwtToken) {
            return;
        }

        $request = $this->requestStack->getMainRequest();
        if (null === $request) {
            return;
        }

        if (!$request->cookies->has($this->jwtCookieName) && !$request->cookies->has($this->refreshCookieName)) {
            $event->setUserChanged(true);
        }
    }

    #[AsEventListener(event: LogoutEvent::class, dispatcher: 'security.event_dispatcher.main', priority: -10)]
    public function onAdminLogout(LogoutEvent $event): void
    {
        $request = $event->getRequest();
        $refreshTokenValue = $request->cookies->get($this->refreshCookieName);
        if (is_string($refreshTokenValue) && '' !== $refreshTokenValue) {
            $refreshToken = $this->refreshTokenManager->get($refreshTokenValue);
            if (null !== $refreshToken) {
                $this->refreshTokenManager->delete($refreshToken);
            }
        }

        $secure = $request->isSecure();
        $response = new RedirectResponse(rtrim($this->frontendUrl, '/') . '/login');
        $response->headers->clearCookie($this->jwtCookieName, '/', null, $secure, true, Cookie::SAMESITE_LAX);
        $response->headers->clearCookie($this->refreshCookieName, '/', null, $secure, true, Cookie::SAMESITE_LAX);

        // Clean up any leftover legacy admin remember-me cookie from before the unified login.
        foreach (['BUR_REMEMBERME', 'BUR_DEV_REMEMBERME'] as $legacyCookie) {
            if ($request->cookies->has($legacyCookie)) {
                $response->headers->clearCookie($legacyCookie, '/', null, $secure, true, Cookie::SAMESITE_LAX);
            }
        }

        $event->setResponse($response);
    }
}
