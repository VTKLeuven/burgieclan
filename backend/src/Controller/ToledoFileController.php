<?php

namespace App\Controller;

use App\Constants\PreviewableFile;
use App\Entity\User;
use App\Repository\ToledoItemRepository;
use App\Service\Toledo\ToledoFileStore;
use League\Flysystem\FilesystemException;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\HeaderUtils;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpFoundation\StreamedResponse;
use Symfony\Component\HttpFoundation\UriSigner;
use Symfony\Component\Routing\Attribute\Route;

/**
 * Serves the files of the Toledo tab:
 *
 *  - /files/toledo/{fileName}: for links signed by ToledoFileStore, while files are stored
 *    locally. On S3 those links point at the bucket instead.
 *  - /admin/toledo-file/{fileName}: for moderators, behind the admin session. Always through
 *    here, so the admin's Content-Security-Policy need not allow the bucket's host. The review
 *    page reads in parts (Range), so a big file does not keep a PHP worker busy.
 *  - /admin/toledo-file/{fileName}/pdf: the PDF copy of an office file, for the review page.
 */
class ToledoFileController extends AbstractController
{
    private const FILE_NAME = '[0-9a-f-]{36}(?:\.[a-z0-9]{1,16})?';

    /** Played on the review page; students download videos. */
    public const VIDEO_TYPES = [
        'mp4' => 'video/mp4',
        'm4v' => 'video/mp4',
        'mov' => 'video/quicktime',
        'webm' => 'video/webm',
    ];

    public function __construct(
        private readonly ToledoItemRepository $items,
        private readonly ToledoFileStore $store,
    ) {}

    #[Route('/files/toledo/{fileName}', name: 'toledo_file_signed', requirements: ['fileName' => self::FILE_NAME], methods: ['GET'])]
    public function signed(string $fileName, Request $request, UriSigner $uriSigner): Response
    {
        // The signature covers the path and carries its own expiry, so it stands in for the
        // login check the API did before signing.
        if (!$uriSigner->check($request->getRequestUri())) {
            return new Response('Link expired or invalid', Response::HTTP_FORBIDDEN);
        }

        return $this->serve($fileName);
    }

    #[Route('/admin/toledo-file/{fileName}', name: 'admin_toledo_file', requirements: ['fileName' => self::FILE_NAME], methods: ['GET'])]
    public function forAdmin(string $fileName, Request $request): Response
    {
        $this->denyAccessUnlessGranted(User::ROLE_MODERATOR);

        $type = self::VIDEO_TYPES[pathinfo($fileName, PATHINFO_EXTENSION)] ?? PreviewableFile::contentTypeFor($fileName);

        return $this->servePart($fileName, $request, $type ?? 'application/octet-stream')
            ?? $this->serve($fileName);
    }

    #[Route('/admin/toledo-file/{fileName}/pdf', name: 'admin_toledo_file_pdf', requirements: ['fileName' => self::FILE_NAME], methods: ['GET'])]
    public function pdfForAdmin(string $fileName, Request $request): Response
    {
        $this->denyAccessUnlessGranted(User::ROLE_MODERATOR);

        $part = $this->servePart($fileName, $request, 'application/pdf', preview: true);
        if (null !== $part) {
            return $part;
        }
        $item = $this->items->findOneBy(['fileName' => $fileName]);
        $file = null === $item ? null : $this->store->openPreview($item);
        if (null === $file) {
            return new Response('Not found', Response::HTTP_NOT_FOUND);
        }

        return self::streamed(
            $file['stream'],
            [
                'Content-Type' => 'application/pdf',
                'Content-Length' => (string) $file['size'],
                'Content-Disposition' => HeaderUtils::DISPOSITION_INLINE,
            ]
        );
    }

    /** The answer to a Range request, or null when the whole file should be sent. */
    private function servePart(string $fileName, Request $request, string $contentType, bool $preview = false): ?Response
    {
        $range = $request->headers->get('Range');
        $item = null === $range ? null : $this->items->findOneBy(['fileName' => $fileName]);
        if (null === $range || null === $item) {
            return null;
        }
        try {
            $part = $this->store->readRange($item, $range, $preview);
        } catch (FilesystemException) {
            return new Response('Not found', Response::HTTP_NOT_FOUND);
        }
        if (null === $part) {
            return null;
        }
        if ('' === $part['data']) {
            return new Response(
                '',
                Response::HTTP_REQUESTED_RANGE_NOT_SATISFIABLE,
                ['Content-Range' => 'bytes */' . $part['total']]
            );
        }

        return new Response(
            $part['data'],
            Response::HTTP_PARTIAL_CONTENT,
            [
                'Content-Type' => $contentType,
                'Content-Range' => sprintf(
                    'bytes %d-%d/%d',
                    $part['start'],
                    $part['start'] + strlen($part['data']) - 1,
                    $part['total']
                ),
                'Accept-Ranges' => 'bytes',
                'Cache-Control' => 'private, max-age=600',
                'X-Content-Type-Options' => 'nosniff',
            ]
        );
    }

    private function serve(string $fileName): Response
    {
        $item = $this->items->findOneBy(['fileName' => $fileName]);
        if (null === $item) {
            return new Response('Not found', Response::HTTP_NOT_FOUND);
        }

        try {
            $stream = $this->store->readStream($item);
        } catch (FilesystemException) {
            return new Response('Not found', Response::HTTP_NOT_FOUND);
        }

        $name = ToledoFileStore::downloadName($item);
        $contentType = PreviewableFile::contentTypeFor($fileName);

        return self::streamed(
            $stream,
            [
                'Content-Type' => $contentType ?? 'application/octet-stream',
                'Content-Disposition' => HeaderUtils::makeDisposition(
                    null !== $contentType ? HeaderUtils::DISPOSITION_INLINE : HeaderUtils::DISPOSITION_ATTACHMENT,
                    $name,
                    preg_replace('/[^A-Za-z0-9._-]/', '_', $name) ?: 'file'
                ),
            ]
        );
    }

    /**
     * @param resource              $stream
     * @param array<string, string> $headers
     */
    private static function streamed($stream, array $headers): StreamedResponse
    {
        return new StreamedResponse(
            static function () use ($stream): void {
                fpassthru($stream);
                fclose($stream);
            },
            Response::HTTP_OK,
            $headers + ['Cache-Control' => 'private, max-age=600', 'X-Content-Type-Options' => 'nosniff']
        );
    }
}
