/**
 * Sanitizes post-login redirect targets and handles navigation after authentication.
 *
 * `/admin` is served by Symfony rather than Next.js (behind nginx on the same origin in
 * production, and on `NEXT_PUBLIC_BACKEND_URL` in local dev), so returning there after login
 * must trigger a full browser navigation instead of Next.js client-side routing.
 */
export function getSafePostLoginRedirect(raw: string | null): string {
    if (!raw) {
        return '/';
    }

    if (/[\x00-\x1F\x7F]/.test(raw) || raw.includes('\\')) {
        return '/';
    }

    if (!raw.startsWith('/') || raw.startsWith('//')) {
        return '/';
    }

    const cleanPathname = raw.split('?')[0].split('#')[0];
    if (cleanPathname === '/admin/login') {
        return '/admin';
    }
    if (
        cleanPathname === '/login'
        || cleanPathname.endsWith('/login')
        || cleanPathname.includes('/auth/callback')
        || cleanPathname === '/admin/logout'
    ) {
        return '/';
    }

    return raw;
}

export function isAdminRedirectPath(path: string): boolean {
    const pathname = path.split('?')[0].split('#')[0];
    return pathname === '/admin' || pathname.startsWith('/admin/');
}

export function buildBackendUrl(path: string): string {
    const backendBaseUrl = process.env.NEXT_PUBLIC_BACKEND_URL;
    if (!backendBaseUrl) {
        throw new Error('Missing environment variable for backend base URL');
    }

    return new URL(path, backendBaseUrl).toString();
}

/**
 * A full page load rather than a client-side push: the root layout, which seeds the signed-in
 * reader into the sidebar, is shared with the login page and Next's router keeps the copy it drew
 * while logged out. A push brought the new page in logged in next to a sidebar that still offered
 * "Inloggen" (a `router.refresh()` before it was cancelled by the push). `replace`, so Back does not
 * return to the login form, or to the callback with the token in its address.
 */
export function navigateAfterLogin(target: string): void {
    window.location.replace(isAdminRedirectPath(target) ? buildBackendUrl(target) : target);
}
