<?php

namespace App\Controller;

use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\RedirectResponse;
use Symfony\Component\Routing\Attribute\Route;

/**
 * Keeps the legacy `/admin/login` bookmark working by forwarding to `/admin` (where
 * {@see \App\Security\AdminJwtCookieAuthenticator} either admits the signed-in moderator or sends
 * unauthenticated visitors to the normal frontend `/login` page) and exposes the `/admin/logout`
 * route intercepted by Symfony's firewall for EasyAdmin's user menu.
 */
#[Route('/admin')]
final class SecurityController extends AbstractController
{
    #[Route('/login', name: 'security_login')]
    public function login(): RedirectResponse
    {
        return $this->redirectToRoute('admin');
    }

    /**
     * Intercepted by Symfony's LogoutListener before reaching this method.
     * See `main.logout` in config/packages/security.yaml and {@see \App\EventListener\AdminAuthListener}.
     */
    #[Route('/logout', name: 'security_logout')]
    public function logout(): void
    {
        throw new \LogicException('This should never be reached!');
    }
}
