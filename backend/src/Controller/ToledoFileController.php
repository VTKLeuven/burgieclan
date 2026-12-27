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
 *  - /admin/toledo-file/{fileName}: for moderators, behind the admin session.
 */
class ToledoFileController extends AbstractController
{
    private const FILE_NAME = '[0-9a-f-]{36}(?:\.[a-z0-9]{1,16})?';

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
    public function forAdmin(string $fileName): Response
    {
        $this->denyAccessUnlessGranted(User::ROLE_MODERATOR);

        return $this->serve($fileName);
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

        return new StreamedResponse(
            static function () use ($stream): void {
                fpassthru($stream);
                fclose($stream);
            },
            Response::HTTP_OK,
            [
                'Content-Type' => $contentType ?? 'application/octet-stream',
                'Content-Disposition' => HeaderUtils::makeDisposition(
                    null !== $contentType ? HeaderUtils::DISPOSITION_INLINE : HeaderUtils::DISPOSITION_ATTACHMENT,
                    $name,
                    preg_replace('/[^A-Za-z0-9._-]/', '_', $name) ?: 'file'
                ),
                'Cache-Control' => 'private, max-age=600',
                'X-Content-Type-Options' => 'nosniff',
            ]
        );
    }
}
