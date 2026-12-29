<?php

namespace App\Service\VtkService;

use App\Entity\User;
use Psr\Log\LoggerInterface;
use RuntimeException;
use Symfony\Component\DependencyInjection\Attribute\Autowire;
use Symfony\Contracts\HttpClient\Exception\ExceptionInterface as HttpClientException;
use Symfony\Contracts\HttpClient\HttpClientInterface;

/**
 * "Blokken" (the /blokken page): "Samen blokken" of the VTK app in the browser. The same city, groups,
 * sessions, shop and bricks as in the app, all kept on vtk.be; Burgieclan stores nothing of it.
 *
 * Rather than a second API, this passes a short list of the app's own routes on
 * (`{VTK_URL}/api/app/v1/studeren/*`), signed for the member as for the POC polls and the study timer
 * (VtkServiceSignature). vtk.be accepts that signature on those routes only, and signs over the path
 * **with** its query, so a request cannot be replayed with another one. The other side is
 * `lib/burgieclan/member.ts` in vtk-website-new.
 *
 * vtk.be keeps every rule (what a session earns, who may kick whom, how often a nudge may go out);
 * this class only decides which routes and query keys may pass at all.
 */
class VtkBlokken
{
    public const BASE = '/api/app/v1/studeren';

    public const METHODS = ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'];

    /** What may follow BASE: the routes of Samen blokken, nothing else on vtk.be. */
    private const PATH = '~^(?:'
        . '|/sessie|/doel|/vakken|/taken|/stad|/statistieken|/verzameling|/winkel|/bouwwerk|/bezoeker|/vrije-dag|/feest|/wrapped'
        . '|/examens|/examens/succes|/examens/kopie|/examens/vragen/[A-Za-z0-9_-]{1,64}|/bezoek'
        . '|/groepen|/groepen/deelnemen|/groepen/praesidium'
        . '|/groepen/[A-Za-z0-9_-]{1,64}(?:/bericht|/stand|/eiland|/examens|/muur|/puin'
        . '|/leden/[A-Za-z0-9_-]{1,64}(?:/eiland|/bezoek|/ruines/[A-Za-z0-9_-]{1,64})?)?'
        . '|/sessies/[A-Za-z0-9_-]{1,64}|/bezoek/[A-Za-z0-9_-]{1,64}|/ruines/[A-Za-z0-9_-]{1,64}|/gebouwen/[A-Za-z0-9_-]{1,64}'
        . '|/pauzes/[A-Za-z0-9_-]{1,64}(?:/kom)?'
        . ')$~';

    /** The query keys the app's routes read; the rest is dropped. In this order, as signed. */
    private const QUERY = ['periode', 'terug', 'lid', 'at', 'build', 'locale', 'vrienden', 'vak', 'prijs'];

    /** What vtk.be reads at most; the questions of an exam are the longest thing anyone sends. */
    public const MAX_BODY = 64 * 1024;

    public function __construct(
        private readonly HttpClientInterface $httpClient,
        private readonly VtkServiceSignature $signature,
        private readonly LoggerInterface $logger,
        #[Autowire(env: 'VTK_URL')]
        private readonly string $vtkUrl,
    ) {}

    /** The link with vtk.be is configured, and the account came through the VTK login. */
    public function isAvailableFor(User $user): bool
    {
        return $this->signature->isConfigured() && null !== $user->getFluxusSub() && '' !== $user->getFluxusSub();
    }

    public static function allows(string $method, string $path): bool
    {
        return in_array($method, self::METHODS, true) && 1 === preg_match(self::PATH, $path);
    }

    /**
     * The query string as it goes out (and is signed): only known keys, short scalar values, a fixed order.
     *
     * @param array<string, mixed> $query
     */
    public static function queryString(array $query): string
    {
        $kept = [];
        foreach (self::QUERY as $key) {
            $value = $query[$key] ?? null;
            if (is_string($value) && '' !== $value && strlen($value) <= 64) {
                $kept[$key] = $value;
            }
        }

        return [] === $kept ? '' : '?' . http_build_query($kept, '', '&', PHP_QUERY_RFC3986);
    }

    /**
     * @param array<string, mixed> $query
     *
     * @return array{status: int, body: array<mixed>|null}
     *
     * @throws RuntimeException when the VTK website cannot be reached or answers something that is not JSON
     */
    public function call(User $user, string $method, string $path, array $query, string $body): array
    {
        if (!self::allows($method, $path)) {
            throw new \InvalidArgumentException('Not a route of Samen blokken.');
        }

        $target = self::BASE . $path . self::queryString($query);
        $identity = self::identity($user);
        $timestamp = time();
        // vtk.be adds remembered exam questions to our own reconstruction before it answers, and that
        // goes through the collab server.
        $slow = 'POST' === $method && str_starts_with($path, '/examens/vragen/');
        $options = [
            'timeout' => $slow ? 20 : 8,
            'max_duration' => $slow ? 25 : 12,
            'headers' => [
                'Accept' => 'application/json',
                'Content-Type' => 'application/json',
                'User-Agent' => 'Burgieclan Blokken',
                VtkServiceSignature::HEADER_USER => $identity,
                VtkServiceSignature::HEADER_TIMESTAMP => (string) $timestamp,
                VtkServiceSignature::HEADER_SIGNATURE => $this->signature->sign($method, $target, $timestamp, $identity, $body),
            ],
        ];
        if ('' !== $body) {
            $options['body'] = $body;
        }

        try {
            $response = $this->httpClient->request($method, rtrim($this->vtkUrl, '/') . $target, $options);
            $status = $response->getStatusCode();
            $content = $response->getContent(false);
        } catch (HttpClientException $e) {
            $this->logger->info('Blokken on vtk.be could not be reached', ['error' => $e->getMessage()]);
            throw new RuntimeException('The VTK website could not be reached.', 0, $e);
        }

        $data = '' === $content ? null : json_decode($content, true);
        if ('' !== $content && !is_array($data)) {
            $this->logger->warning('vtk.be answered Blokken with something that is not JSON', ['status' => $status]);
            throw new RuntimeException(sprintf('The VTK website answered with HTTP %d.', $status));
        }

        return ['status' => $status, 'body' => $data];
    }

    /** `X-Vtk-User`: the member as vtk.be knows them from the SSO, as VtkStudy and VtkPolls send it. */
    private static function identity(User $user): string
    {
        $json = (string) json_encode(
            ['sub' => (string) $user->getFluxusSub(), 'email' => (string) $user->getEmail(), 'name' => (string) $user->getFullName()],
            JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES
        );

        return rtrim(strtr(base64_encode($json), '+/', '-_'), '=');
    }
}
