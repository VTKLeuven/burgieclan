<?php

namespace App\Service\DocumentPreview;

use Symfony\Component\DependencyInjection\Attribute\Autowire;
use Symfony\Component\HttpClient\Exception\TransportException;
use Symfony\Component\Mime\Part\DataPart;
use Symfony\Component\Mime\Part\Multipart\FormDataPart;
use Symfony\Contracts\HttpClient\Exception\ExceptionInterface;
use Symfony\Contracts\HttpClient\HttpClientInterface;

/**
 * Converts office files to PDF through Gotenberg (LibreOffice behind an HTTP API).
 *
 * Gotenberg runs in its own container on a network with no route to the internet or the
 * database (docker-compose.yml, PRODUCTION.md): office files are untrusted, and LibreOffice
 * will try to fetch linked images and templates. Only this backend can reach it.
 */
class GotenbergConverter
{
    /**
     * Larger files are not sent at all. A 50 MB slide deck is mostly images and converts to a
     * PDF of the same size that nobody previews in a browser anyway.
     */
    public const MAX_SOURCE_BYTES = 50 * 1024 * 1024;

    /**
     * Longer than Gotenberg's own --api-timeout (90 s), so its answer arrives first: a 503 is
     * clearer in the logs than a client timeout.
     */
    private const TIMEOUT_SECONDS = 120;

    public function __construct(
        private readonly HttpClientInterface $httpClient,
        #[Autowire(env: 'GOTENBERG_URL')]
        private readonly string $gotenbergUrl,
    ) {
    }

    /**
     * @param resource $source   the office file
     * @param string   $fileName its name; Gotenberg picks the import filter by extension
     * @param resource $target   where the PDF is written
     *
     * @throws ConversionFailedException
     */
    public function convert($source, string $fileName, $target): void
    {
        $form = new FormDataPart(
            [
            'files' => new DataPart($source, 'document.' . strtolower(pathinfo($fileName, PATHINFO_EXTENSION))),
            ]
        );

        try {
            $response = $this->httpClient->request(
                'POST',
                rtrim($this->gotenbergUrl, '/') . '/forms/libreoffice/convert',
                [
                'headers' => $form->getPreparedHeaders()->toArray(),
                'body' => $form->bodyToIterable(),
                'timeout' => self::TIMEOUT_SECONDS,
                'max_duration' => self::TIMEOUT_SECONDS,
                ]
            );

            $status = $response->getStatusCode();
            if (200 !== $status) {
                // 400: Gotenberg refused the input (corrupt, password-protected). 422: LibreOffice
                // went over --libreoffice-max-memory on it, and would again. Anything else is the
                // converter's own trouble (busy, restarting, timed out), so worth another try.
                throw new ConversionFailedException(
                    sprintf('Gotenberg answered %d: %s', $status, substr($response->getContent(false), 0, 300)),
                    in_array($status, [400, 422], true),
                );
            }

            foreach ($this->httpClient->stream($response) as $chunk) {
                fwrite($target, $chunk->getContent());
            }
        } catch (TransportException $e) {
            throw new ConversionFailedException('Gotenberg could not be reached: ' . $e->getMessage(), false, $e);
        } catch (ExceptionInterface $e) {
            throw new ConversionFailedException('Gotenberg failed: ' . $e->getMessage(), false, $e);
        }
    }
}
