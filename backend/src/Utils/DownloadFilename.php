<?php

namespace App\Utils;

use App\Entity\Document;

/**
 * Builds the filename a document is served under.
 *
 * The name a document is *stored* under is not fit to hand to a browser: the
 * VichUploader SmartUniqueNamer appends a uniqid to keep uploads from colliding
 * in the storage bucket, so "Oefenzitting 4.pdf" lands on disk as
 * "oefenzitting-4-6a641a9a023cf688284941.pdf". Serving that as the download name
 * leaks the storage detail into the user's Downloads folder.
 *
 * Instead we serve the document's own name — what the user sees everywhere in the
 * UI — with the extension taken from the stored file.
 */
final class DownloadFilename
{
    /**
     * Filenames longer than this get truncated; 255 bytes is the common filesystem
     * limit and the extension has to fit inside it too.
     */
    private const MAX_LENGTH = 200;

    /**
     * Windows forbids these bare names (with or without an extension) as files or folders.
     */
    private const WINDOWS_RESERVED_PATTERN = '/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i';

    public static function forDocument(Document $document): string
    {
        $storedName = (string) $document->getFileName();
        $extension = strtolower(pathinfo($storedName, PATHINFO_EXTENSION));

        $base = self::sanitize($document->getName());

        // A document with a blank or entirely unusable name still has to download
        // as something; fall back to the stored basename.
        if ('' === $base) {
            $base = self::sanitize(pathinfo($storedName, PATHINFO_FILENAME));
        }
        if ('' === $base) {
            $base = 'document';
        }

        if ('' === $extension) {
            return $base;
        }

        // Don't double up when the name already carries the extension.
        if (str_ends_with(strtolower($base), '.' . $extension)) {
            return $base;
        }

        return $base . '.' . $extension;
    }

    /**
     * Sanitizes a single folder name segment (program, module, course, category) for use inside a
     * ZIP archive so extraction works on Windows, macOS and Linux. Returns $fallback (which may be
     * empty to omit the segment) when nothing usable remains.
     */
    public static function forFolder(?string $name, string $fallback = ''): string
    {
        $sanitized = self::sanitize((string) $name);

        return '' !== $sanitized ? $sanitized : $fallback;
    }

    /**
     * Sanitizes a client-supplied upload filename into a single safe basename with its extension
     * preserved, preventing path traversal or invalid filesystem characters in temp paths.
     */
    public static function forUpload(string $originalName, string $fallback = 'upload'): string
    {
        $basename = basename(str_replace('\\', '/', $originalName));
        $extension = strtolower((string) preg_replace('/[^a-zA-Z0-9]+/', '', pathinfo($basename, PATHINFO_EXTENSION)));
        $stem = self::sanitize(pathinfo($basename, PATHINFO_FILENAME));

        if ('' === $stem) {
            $stem = $fallback;
        }

        return '' !== $extension ? $stem . '.' . $extension : $stem;
    }

    /**
     * The name for the generated PDF copy of an office document: its usual download name with
     * the office extension swapped for .pdf ("Samenvatting.docx" -> "Samenvatting.pdf").
     */
    public static function forDocumentAsPdf(Document $document): string
    {
        $name = self::forDocument($document);
        $extension = pathinfo((string) $document->getFileName(), PATHINFO_EXTENSION);

        if ('' !== $extension && str_ends_with(strtolower($name), '.' . strtolower($extension))) {
            $name = substr($name, 0, -strlen($extension) - 1);
        }

        return $name . '.pdf';
    }

    /**
     * A title shown on the site, as the name of a file with this extension (which may be empty).
     */
    public static function forTitle(string $title, string $extension): string
    {
        $base = self::sanitize($title);
        if ('' === $base) {
            $base = 'document';
        }

        return '' === $extension || str_ends_with(strtolower($base), '.' . $extension)
            ? $base
            : $base . '.' . $extension;
    }

    /**
     * Strips what a filename or folder segment may not contain: path separators, control characters,
     * Windows-forbidden characters, reserved device names, and trailing dots/spaces.
     */
    private static function sanitize(string $name): string
    {
        $name = preg_replace('#[/\\\\]+#', '-', $name) ?? '';
        $name = preg_replace('/[\x00-\x1F\x7F"%*:<>?|]+/u', '', $name) ?? '';
        $name = preg_replace('/\s+/u', ' ', $name) ?? '';
        $name = trim($name, " .-");

        if (mb_strlen($name) > self::MAX_LENGTH) {
            $name = rtrim(mb_substr($name, 0, self::MAX_LENGTH), " .-");
        }

        if ('' !== $name && preg_match(self::WINDOWS_RESERVED_PATTERN, $name) === 1) {
            $name .= '_';
        }

        return $name;
    }
}
