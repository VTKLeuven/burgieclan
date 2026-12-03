<?php

namespace App\Controller;

use App\Constants\PreviewableFile;
use App\Entity\Document;
use App\Repository\DocumentRepository;
use App\Security\Voter\DocumentFileVoter;
use App\Service\DocumentFileUrlGenerator;
use App\Service\DocumentPreview\DocumentPreviewStore;
use App\Service\PresignedUrlGenerator;
use App\Utils\DownloadFilename;
use League\Flysystem\FilesystemException;
use League\Flysystem\FilesystemOperator;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\DependencyInjection\Attribute\Autowire;
use Symfony\Component\DependencyInjection\Attribute\Target;
use Symfony\Component\HttpFoundation\HeaderUtils;
use Symfony\Component\HttpFoundation\RedirectResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpFoundation\StreamedResponse;
use Symfony\Component\HttpFoundation\UriSigner;
use Symfony\Component\Routing\Attribute\Route;
use Vich\UploaderBundle\Exception\NoFileFoundException;
use Vich\UploaderBundle\Handler\DownloadHandler;

/**
 * Serves document files.
 *
 * Two entry points lead to the same file:
 *
 *  - /files/download/{filename}: authenticated with the login cookie (or a bearer token).
 *    Used where the browser itself loads the file: <img> previews and "open in a new tab".
 *  - /files/signed/{filename}: authorised by a signed, expiring query string handed out by
 *    DocumentFileUrlController. Used by JavaScript, which loads files without the cookie.
 *    Only issued while documents are stored locally; on S3 the signed link points at the
 *    bucket instead.
 *
 * Each has a twin ending in /pdf that serves the generated PDF copy of an office document
 * (DocumentPreviewStore) under the document's name with .pdf, for the preview and the
 * "download as PDF" button. Both 404 until the copy exists.
 *
 * /files/export/{name} serves generated zips the same way (see DownloadZipController).
 */
final class DownloadController extends AbstractController
{
    public function __construct(
        private readonly DocumentRepository $documentRepository,
        private readonly DownloadHandler $downloadHandler,
        private readonly PresignedUrlGenerator $presignedUrlGenerator,
        private readonly UriSigner $uriSigner,
        #[Target('exports.storage')]
        private readonly FilesystemOperator $exportsStorage,
        #[Autowire(service: 'default.storage')]
        private readonly FilesystemOperator $documentStorage,
        private readonly DocumentPreviewStore $previewStore,
        private readonly DocumentFileUrlGenerator $fileUrlGenerator,
    ) {
    }

    #[Route('/files/download/{filename}/pdf', name: 'document_preview_download', methods: ['GET'])]
    public function previewDownload(string $filename, Request $request): Response
    {
        $document = $this->documentRepository->findOneBy(
            [
            // The one whose copy is ready: migrated documents can share a stored file.
            'file_name' => $filename,
            'preview_status' => Document::PREVIEW_READY,
            ]
        );
        if (null === $document || !$this->isGranted(DocumentFileVoter::VIEW_FILE, $document)) {
            return new Response('File not found', Response::HTTP_NOT_FOUND);
        }

        $isInline = (bool) $request->query->get('inline');
        $previewName = $this->previewStore->readyName($document);
        if (null === $previewName || !$this->previewStore->exists($filename)) {
            return new Response('File not found', Response::HTTP_NOT_FOUND);
        }

        $this->countDownload($document, $isInline);

        // On S3 this is a pre-signed bucket URL, as for the original; locally a signed link
        // back to the route below, so there is one place that streams the copy.
        $response = new RedirectResponse(
            $this->fileUrlGenerator->generateForPreview($document, $previewName, $isInline),
            Response::HTTP_FOUND,
        );
        $response->headers->set('Cache-Control', 'private, no-cache');

        return $response;
    }

    #[Route('/files/signed/{filename}/pdf', name: 'document_preview_signed_download', methods: ['GET'])]
    public function signedPreviewDownload(string $filename, Request $request): Response
    {
        if (!$this->uriSigner->check($request->getRequestUri())) {
            return new Response('Link expired or invalid', Response::HTTP_FORBIDDEN);
        }

        $document = $this->documentRepository->findOneBy(
            [
            // The one whose copy is ready: migrated documents can share a stored file.
            'file_name' => $filename,
            'preview_status' => Document::PREVIEW_READY,
            ]
        );
        $file = null !== $document && null !== $this->previewStore->readyName($document)
            ? $this->previewStore->open($filename)
            : null;
        if (null === $document || null === $file) {
            return new Response('File not found', Response::HTTP_NOT_FOUND);
        }

        $stream = $file['stream'];
        $response = new StreamedResponse(
            static function () use ($stream): void {
                $output = fopen('php://output', 'wb');
                stream_copy_to_stream($stream, $output);
                fclose($stream);
            }
        );

        $displayName = DownloadFilename::forDocumentAsPdf($document);
        $fallback = preg_replace('/[^A-Za-z0-9._-]/', '_', $displayName) ?: 'document.pdf';
        $response->headers->set('Content-Type', 'application/pdf');
        $response->headers->set('Content-Length', (string) $file['size']);
        $response->headers->set(
            'Content-Disposition',
            HeaderUtils::makeDisposition(
                $request->query->get('inline') ? HeaderUtils::DISPOSITION_INLINE : HeaderUtils::DISPOSITION_ATTACHMENT,
                $displayName,
                $fallback,
            )
        );

        return $response;
    }

    #[Route('/files/download/{filename}', name: 'document_download', methods: ['GET'])]
    public function download(string $filename, Request $request): Response
    {
        $document = $this->documentRepository->findOneBy(['file_name' => $filename]);

        // Documents the user may not see answer exactly like missing ones.
        if (null === $document || !$this->isGranted(DocumentFileVoter::VIEW_FILE, $document)) {
            return new Response('File not found', Response::HTTP_NOT_FOUND);
        }

        $isInline = (bool) $request->query->get('inline');

        // When documents live on S3, redirect to a time-limited pre-signed URL.
        // This offloads the file transfer from PHP workers entirely.
        if ($this->presignedUrlGenerator->isEnabled()) {
            // Checked here because after the redirect a missing file shows the bucket's own error page.
            try {
                if (!$this->documentStorage->fileExists($filename)) {
                    return new Response('File not found', Response::HTTP_NOT_FOUND);
                }
            } catch (FilesystemException) {
                return new Response('File not found', Response::HTTP_NOT_FOUND);
            }

            $this->countDownload($document, $isInline);
            $presignedUrl = $this->presignedUrlGenerator->generateUrl($document, $isInline);
            $response = new RedirectResponse($presignedUrl, Response::HTTP_FOUND);
            $response->headers->set('Cache-Control', 'private, no-cache');

            return $response;
        }

        $response = $this->serve($document, $isInline);
        if ($response->isSuccessful()) {
            $this->countDownload($document, $isInline);
        }

        return $response;
    }

    /**
     * Previews in the browser do not count. /files/signed/... never counts: its link was
     * counted when DocumentFileUrlController handed it out.
     */
    private function countDownload(Document $document, bool $isInline): void
    {
        if (!$isInline) {
            $this->documentRepository->incrementDownloadCount([(int) $document->getId()]);
        }
    }

    #[Route('/files/signed/{filename}', name: 'document_signed_download', methods: ['GET'])]
    public function signedDownload(string $filename, Request $request): Response
    {
        // The signature covers the path and query and carries its own expiry, so it stands
        // in for the access check DocumentFileUrlController did before signing.
        if (!$this->uriSigner->check($request->getRequestUri())) {
            return new Response('Link expired or invalid', Response::HTTP_FORBIDDEN);
        }

        $document = $this->documentRepository->findOneBy(['file_name' => $filename]);
        if (null === $document) {
            return new Response('File not found', Response::HTTP_NOT_FOUND);
        }

        return $this->serve($document, (bool) $request->query->get('inline'));
    }

    #[Route(
        '/files/export/{name}',
        name: 'export_signed_download',
        requirements: ['name' => '[A-Za-z0-9]+\.zip'],
        methods: ['GET']
    )]
    public function signedExportDownload(string $name, Request $request): Response
    {
        if (!$this->uriSigner->check($request->getRequestUri())) {
            return new Response('Link expired or invalid', Response::HTTP_FORBIDDEN);
        }

        try {
            $size = $this->exportsStorage->fileSize($name);
            $stream = $this->exportsStorage->readStream($name);
        } catch (FilesystemException) {
            return new Response('File not found', Response::HTTP_NOT_FOUND);
        }

        $response = new StreamedResponse(
            static function () use ($stream): void {
                $output = fopen('php://output', 'wb');
                stream_copy_to_stream($stream, $output);
                fclose($stream);
            }
        );

        $displayName = (string) $request->query->get('filename', $name);
        $fallback = preg_replace('/[^A-Za-z0-9._-]/', '_', $displayName) ?: 'download.zip';
        $response->headers->set('Content-Type', 'application/zip');
        $response->headers->set('Content-Length', (string) $size);
        $response->headers->set(
            'Content-Disposition',
            HeaderUtils::makeDisposition(HeaderUtils::DISPOSITION_ATTACHMENT, $displayName, $fallback)
        );

        return $response;
    }

    private function serve(Document $document, bool $isInline): Response
    {
        $contentType = $isInline ? PreviewableFile::contentTypeFor((string) $document->getFileName()) : null;
        $effectiveInline = $isInline && null !== $contentType;

        try {
            $response = $this->downloadHandler->downloadObject(
                $document,
                'file',
                null,
                // Serve under the document's own name instead of the storage name,
                // which carries the uniqid the SmartUniqueNamer appended on upload.
                DownloadFilename::forDocument($document),
                !$effectiveInline
            );
        } catch (NoFileFoundException | FilesystemException) {
            return new Response('File not found', Response::HTTP_NOT_FOUND);
        }

        // When ?inline=1 is set for a previewable file, serve for in-browser viewing instead of download.
        // Non-previewable files (e.g. .svg, .zip) stay attachment + octet-stream to prevent stored XSS.
        if ($effectiveInline) {
            $response->headers->set('Content-Disposition', 'inline');
            // Correct the MIME type, which VichUploader falls back to
            // application/octet-stream for when the entity has no mimeType field.
            $response->headers->set('Content-Type', $contentType);
        } elseif ($isInline) {
            $response->headers->set('Content-Type', 'application/octet-stream');
        }

        return $response;
    }
}
