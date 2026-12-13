<?php

namespace App\Security;

use Symfony\Component\Security\Http\Authenticator\Token\PostAuthenticationToken;

/**
 * Security token created by {@see AdminJwtCookieAuthenticator} for the `/admin` area.
 *
 * Kept distinct from Symfony's default `PostAuthenticationToken` (and from `TestBrowserToken`
 * used by `$client->loginUser()` in PHPUnit) so {@see \App\EventListener\AdminAuthListener}
 * can drop a cached admin session as soon as the shared frontend JWT cookies disappear, without
 * interfering with test logins or regenerating the PHP session on every admin request.
 */
final class AdminJwtToken extends PostAuthenticationToken
{
}
