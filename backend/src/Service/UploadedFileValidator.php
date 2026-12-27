<?php

namespace App\Service;

use Symfony\Component\HttpFoundation\File\UploadedFile;
use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;

/**
 * Checks a file a student uploads, by size, extension and what the bytes turn out to be: for
 * documents (CreateDocumentController) and the Toledo tab (ToledoController).
 */
final class UploadedFileValidator
{
    public const MAX_FILE_SIZE = 200 * 1024 * 1024; // 200 MB

    /**
     * Allowed lowercase file extensions (mirrors frontend/src/utils/constants/upload.ts, excluding svg).
     *
     * @var list<string>
     */
    private const ALLOWED_EXTENSIONS = [
        // Documents & Text
        'pdf', 'doc', 'docx', 'ppt', 'pptx', 'xls', 'xlsx', 'odt', 'ods', 'odp',
        'txt', 'rtf', 'csv', 'md', 'markdown',
        // Images (svg excluded due to active script/XSS risk)
        'jpg', 'jpeg', 'png', 'gif', 'webp',
        // Archives
        'zip', 'tar', 'gz', '7z', 'rar',
        // Code & Scripts (including Matlab)
        'py', 'm', 'mat', 'mlx', 'slx', 'mdl', 'fig', 'p', 'r', 'c', 'cpp', 'h', 'java',
        // CAD & 3D Formats
        'step', 'stp', 'iges', 'igs', 'stl', 'obj', 'dwg', 'dxf',
        'sldprt', 'sldasm', 'slddrw', 'ipt', 'iam', 'idw', 'f3d', 'f3z',
        'catpart', 'catproduct', 'catdrawing', 'prt', 'asm', 'par', 'psm',
        // Media
        'mp4',
    ];

    /**
     * Allowed MIME types (mirrors frontend/src/utils/constants/upload.ts, excluding image/svg+xml,
     * plus generic types finfo reports for allowed source/binary/office/CAD extensions).
     *
     * @var list<string>
     */
    private const ALLOWED_MIME_TYPES = [
        'application/pdf',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/msword',
        'application/vnd.ms-powerpoint',
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        'application/vnd.ms-excel',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'application/vnd.oasis.opendocument.text',
        'application/vnd.oasis.opendocument.spreadsheet',
        'application/vnd.oasis.opendocument.presentation',
        'application/rtf',
        'text/rtf',
        'image/jpeg',
        'image/jpg',
        'image/png',
        'image/gif',
        'image/webp',
        'application/zip',
        'application/x-zip-compressed',
        'application/x-tar',
        'application/gzip',
        'application/x-gzip',
        'application/x-7z-compressed',
        'application/x-rar-compressed',
        'application/x-rar',
        'text/csv',
        'text/plain',
        'text/markdown',
        'text/x-matlab',
        'application/x-matlab',
        'application/x-matlab-data',
        'application/matlab',
        'text/x-python',
        'text/x-script.python',
        'application/x-python-code',
        'text/x-c',
        'text/x-c++',
        'text/x-java',
        'text/x-objc',
        'video/mp4',
        // CAD & 3D MIME types
        'model/step',
        'application/step',
        'application/x-step',
        'model/iges',
        'application/iges',
        'application/x-iges',
        'model/stl',
        'application/sla',
        'application/vnd.ms-pki.stl',
        'application/x-stl',
        'image/vnd.dwg',
        'application/dwg',
        'application/x-dwg',
        'image/x-dwg',
        'application/acad',
        'application/x-acad',
        'image/vnd.dxf',
        'application/dxf',
        'application/x-dxf',
        'image/x-dxf',
        'model/obj',
        'application/object',
        'application/sldworks',
        'application/x-solidworks',
        'application/x-inventor',
        // Generic container/binary types reported by finfo for .mat, .doc, .xls, CAD, etc.
        'application/octet-stream',
        'application/x-ole-storage',
        'application/cdfv2',
    ];

    /** Mirrored by VIDEO_EXTENSIONS in frontend/src/utils/constants/upload.ts. */
    private const VIDEO_EXTENSIONS = ['mp4', 'm4v', 'mov', 'webm', 'mkv', 'avi', 'mpg', 'mpeg'];

    /**
     * Dangerous MIME types that are always rejected even if renamed to an allowed extension.
     *
     * @var list<string>
     */
    private const DENIED_MIME_TYPES = [
        'text/html',
        'application/xhtml+xml',
        'image/svg+xml',
        'text/javascript',
        'application/javascript',
        'application/x-javascript',
        'application/x-php',
        'text/x-php',
        'application/x-httpd-php',
        'application/x-executable',
        'application/x-dosexec',
        'application/x-msdownload',
        'application/x-sharedlib',
        'application/x-elf',
        'application/x-mach-binary',
        'application/x-sh',
        'text/x-shellscript',
        'application/x-csh',
    ];

    /** By extension or by content, so a renamed video still counts as one. */
    public static function isVideo(UploadedFile $file): bool
    {
        $extension = strtolower(pathinfo($file->getClientOriginalName(), PATHINFO_EXTENSION));

        return in_array($extension, self::VIDEO_EXTENSIONS, true)
            || ($file->isValid() && str_starts_with((string) $file->getMimeType(), 'video/'));
    }

    /**
     * @param bool $anyVideo also accept the video formats documents do not take (documents: mp4 only)
     *
     * @throws BadRequestHttpException
     */
    public function validate(UploadedFile $file, bool $anyVideo = false): void
    {
        if (!$file->isValid()) {
            $tooLarge = [UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE];
            if (in_array($file->getError(), $tooLarge, true)) {
                throw new BadRequestHttpException('File exceeds the maximum allowed size of 200 MB.');
            }

            throw new BadRequestHttpException('Invalid file upload: ' . $file->getErrorMessage());
        }

        $size = $file->getSize();
        if (false === $size || $size > self::MAX_FILE_SIZE) {
            throw new BadRequestHttpException('File exceeds the maximum allowed size of 200 MB.');
        }

        $extension = strtolower(pathinfo($file->getClientOriginalName(), PATHINFO_EXTENSION));
        $allowed = [...self::ALLOWED_EXTENSIONS, ...($anyVideo ? self::VIDEO_EXTENSIONS : [])];
        if ('' === $extension || !in_array($extension, $allowed, true)) {
            throw new BadRequestHttpException(
                sprintf('File extension ".%s" is not allowed.', $extension)
            );
        }

        $mimeType = $file->getMimeType();
        if (null !== $mimeType) {
            $normalizedMime = strtolower(trim(explode(';', $mimeType)[0]));
            $isVideo = $anyVideo && str_starts_with($normalizedMime, 'video/');
            if (
                in_array($normalizedMime, self::DENIED_MIME_TYPES, true)
                || (!$isVideo && !in_array($normalizedMime, self::ALLOWED_MIME_TYPES, true))
            ) {
                throw new BadRequestHttpException(
                    sprintf('File MIME type "%s" is not allowed.', $normalizedMime)
                );
            }
        }
    }
}
