<?php

namespace App\Controller\Api;

use App\Entity\User;
use App\Service\RateLimit\UserRateLimiter;
use App\Service\VtkService\VtkBlokken;
use RuntimeException;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\DependencyInjection\Attribute\Target;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\RateLimiter\RateLimiterFactoryInterface;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\IsGranted;

/**
 * The /blokken page: "Samen blokken" of the VTK app, passed on to vtk.be (VtkBlokken). Nothing is stored here.
 *
 * - `/api/vtk_blokken/available` (GET): `{"available": bool}`, whether this account can use it at all (the link
 *   with vtk.be is configured and the account signed in through VTK). Asks vtk.be nothing.
 * - `/api/vtk_blokken{path}`: the app's route `/api/app/v1/studeren{path}` with the same method, JSON body and
 *   the known query keys (`periode`, `terug`, `lid`, `at`, `build`, `locale`, `vrienden`; `at` and `build` say where a stop lands, as with "Forgot to stop your timer?"). vtk.be's answer comes back with its status, so
 *   the page reads the same error codes as the app (`NOT_ENOUGH_COINS`, `TOO_SOON`, ...).
 *
 * Every error carries its code as `reason` too, which is what the frontend reads (`handleError`).
 *
 * 404 for a route that is not part of Samen blokken, 409 `NOT_AVAILABLE` for an account that cannot use it,
 * 502 when vtk.be cannot be reached.
 */
#[IsGranted(User::ROLE_USER)]
class VtkBlokkenController extends AbstractController
{
    public function __construct(
        private readonly VtkBlokken $blokken,
    ) {}

    #[Route('/api/vtk_blokken/available', name: 'api_vtk_blokken_available', methods: ['GET'], priority: 1)]
    public function available(): JsonResponse
    {
        $user = $this->getUser();
        assert($user instanceof User);

        return self::private(['available' => $this->blokken->isAvailableFor($user)]);
    }

    #[Route(
        '/api/vtk_blokken{path}',
        name: 'api_vtk_blokken',
        requirements: ['path' => '(/[A-Za-z0-9_/-]*)?'],
        defaults: ['path' => ''],
        methods: VtkBlokken::METHODS,
    )]
    public function pass(
        Request $request,
        string $path,
        UserRateLimiter $rateLimiter,
        #[Target('study_planner_change')]
        RateLimiterFactoryInterface $limiter,
    ): JsonResponse {
        $user = $this->getUser();
        assert($user instanceof User);

        $method = $request->getMethod();
        if (!VtkBlokken::allows($method, $path)) {
            return self::private(['error' => 'NOT_FOUND', 'reason' => 'NOT_FOUND'], Response::HTTP_NOT_FOUND);
        }
        if (!$this->blokken->isAvailableFor($user)) {
            return self::private(['error' => 'NOT_AVAILABLE', 'reason' => 'NOT_AVAILABLE'], Response::HTTP_CONFLICT);
        }

        $body = 'GET' === $method || 'DELETE' === $method ? '' : $request->getContent();
        if (strlen($body) > VtkBlokken::MAX_BODY) {
            return self::private(['error' => 'BODY_TOO_LARGE', 'reason' => 'BODY_TOO_LARGE'], Response::HTTP_REQUEST_ENTITY_TOO_LARGE);
        }
        if ('' !== $body && !is_array(json_decode($body, true))) {
            return self::private(['error' => 'INVALID_REQUEST', 'reason' => 'INVALID_REQUEST'], Response::HTTP_BAD_REQUEST);
        }
        if ('GET' !== $method) {
            $rateLimiter->consume($limiter, 'Slow down a little. Try again in a minute.');
        }

        try {
            $answer = $this->blokken->call($user, $method, $path, $request->query->all(), $body);
        } catch (RuntimeException) {
            return self::private(['error' => 'UNREACHABLE', 'reason' => 'UNREACHABLE', 'message' => 'The VTK website could not be reached.'], Response::HTTP_BAD_GATEWAY);
        }

        $status = $answer['status'];
        // vtk.be did not accept the signature or does not know this member: for the page that is the same as
        // an account without the VTK login. Never a 401, which the frontend would read as "log in again".
        if (Response::HTTP_UNAUTHORIZED === $status) {
            return self::private(['error' => 'NOT_AVAILABLE', 'reason' => 'NOT_AVAILABLE'], Response::HTTP_CONFLICT);
        }
        if ($status >= 500) {
            return self::private(['error' => 'UNREACHABLE', 'reason' => 'UNREACHABLE', 'message' => 'The VTK website answered with an error.'], Response::HTTP_BAD_GATEWAY);
        }

        $body = $answer['body'] ?? [];
        // vtk.be names the cause in `error`; the frontend's error handling reads `reason`.
        if ($status >= 400 && is_string($body['error'] ?? null)) {
            $body['reason'] = $body['error'];
        }

        return self::private($body, $status);
    }

    /**
     * @param array<mixed> $data
     */
    private static function private(array $data, int $status = Response::HTTP_OK): JsonResponse
    {
        $response = new JsonResponse($data, $status);
        $response->setPrivate();
        $response->headers->addCacheControlDirective('no-store');

        return $response;
    }
}
