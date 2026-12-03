<?php

namespace App\Controller\Admin;

use App\Constants\PreviewableFile;
use App\Entity\Document;
use App\Repository\DocumentRepository;
use App\Service\DocumentPreview\DocumentPreviewStore;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\HeaderUtils;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpFoundation\StreamedResponse;
use Symfony\Component\Routing\Attribute\Route;
use Vich\UploaderBundle\Exception\NoFileFoundException;
use Vich\UploaderBundle\Handler\DownloadHandler;

/**
 * Serves document files inline for the EasyAdmin preview iframe.
 * This route lives under /admin so it uses the main (session-based) firewall,
 * unlike /files/download which requires JWT authentication.
 */
#[Route('/admin/document-preview')]
final class DocumentPreviewController extends AbstractController
{
    /**
     * The generated PDF copy of an office document (DocumentPreviewStore), drawn like any PDF.
     */
    #[Route('/{filename}/pdf', name: 'admin_document_preview_pdf', methods: ['GET'])]
    public function pdf(
        string $filename,
        DocumentRepository $documentRepository,
        DocumentPreviewStore $previewStore,
    ): Response {
        $this->denyAccessUnlessGranted('ROLE_MODERATOR');

        $document = $documentRepository->findOneBy(
            [
            // The one whose copy is ready: migrated documents can share a stored file.
            'file_name' => $filename,
            'preview_status' => Document::PREVIEW_READY,
            ]
        );
        $file = null !== $document && null !== $previewStore->readyName($document)
            ? $previewStore->open($filename)
            : null;
        if (null === $file) {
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
        $response->headers->set('Content-Type', 'application/pdf');
        $response->headers->set('Content-Length', (string) $file['size']);
        $response->headers->set('Content-Disposition', HeaderUtils::DISPOSITION_INLINE);
        $response->headers->set('X-Frame-Options', 'SAMEORIGIN');

        return $response;
    }

    #[Route('/{filename}', name: 'admin_document_preview', methods: ['GET'])]
    public function __invoke(
        string $filename,
        DocumentRepository $documentRepository,
        DownloadHandler $downloadHandler
    ): Response {
        $this->denyAccessUnlessGranted('ROLE_MODERATOR');

        $document = $documentRepository->findOneBy(['file_name' => $filename]);

        if (null === $document) {
            return new Response('File not found', Response::HTTP_NOT_FOUND);
        }

        try {
            $response = $downloadHandler->downloadObject(
                $document,
                'file',
                null,
                null,
                false
            );
            // Allow this response to be framed by the admin panel (same origin)
            $response->headers->set('X-Frame-Options', 'SAMEORIGIN');

            // Correct the MIME type, which VichUploader falls back to
            // application/octet-stream for when the entity has no mimeType field.
            $contentType = PreviewableFile::contentTypeFor($filename);

            if (null !== $contentType) {
                $response->headers->set('Content-Type', $contentType);
                $response->headers->set('Content-Disposition', HeaderUtils::DISPOSITION_INLINE);

                return $response;
            }

            // Nothing we can draw. Saying "inline" anyway used to produce a response that
            // contradicted itself - application/octet-stream, inline, and nosniff - which
            // browsers resolve by downloading a file with no usable name. Ask for the
            // download explicitly instead, and name it.
            // The fallback is for clients that cannot read filename*; it has to be plain
            // ASCII with no path separators. Stored names are already slugified, so this
            // normally leaves them untouched.
            $fallback = preg_replace('/[^A-Za-z0-9._-]/', '_', $filename) ?: 'document';
            $response->headers->set(
                'Content-Disposition',
                HeaderUtils::makeDisposition(HeaderUtils::DISPOSITION_ATTACHMENT, $filename, $fallback)
            );

            return $response;
        } catch (NoFileFoundException $e) {
            return new Response('File not found', Response::HTTP_NOT_FOUND);
        }
    }
}
