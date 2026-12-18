<?php

namespace App\Tests\Utils;

use App\Entity\Document;
use App\Entity\User;
use App\Utils\DownloadFilename;
use PHPUnit\Framework\TestCase;

class DownloadFilenameTest extends TestCase
{
    private function document(string $name, ?string $storedFileName): Document
    {
        $document = new Document($this->createStub(User::class));
        $document->setName($name);
        $document->setFileName($storedFileName);

        return $document;
    }

    public function testDropsTheUniqidTheNamerAppendedOnUpload(): void
    {
        $document = $this->document(
            'Oefenzitting 4 2020',
            'oefenzitting4-2020-6a641a9a023cf688284941.pdf'
        );

        $this->assertSame('Oefenzitting 4 2020.pdf', DownloadFilename::forDocument($document));
    }

    public function testDropsAUniqidPrefixLeftByTheBulkUploader(): void
    {
        $document = $this->document(
            'Oefenzitting 4 2020',
            '6a641a964257e-oefenzitting4-2020-6a641a9a023cf688284941.pdf'
        );

        $this->assertSame('Oefenzitting 4 2020.pdf', DownloadFilename::forDocument($document));
    }

    public function testKeepsAccents(): void
    {
        $document = $this->document('Résumé Analyse I', 'resume-analyse-i-6a641a9a023cf6.pdf');

        $this->assertSame('Résumé Analyse I.pdf', DownloadFilename::forDocument($document));
    }

    public function testDoesNotDoubleTheExtensionWhenTheNameAlreadyCarriesIt(): void
    {
        $document = $this->document('Formularium.pdf', 'formularium-6a641a9a023cf6.pdf');

        $this->assertSame('Formularium.pdf', DownloadFilename::forDocument($document));
    }

    public function testStripsPathSeparatorsAndHeaderBreakingCharacters(): void
    {
        $document = $this->document('../../etc/"passwd"', 'notes-6a641a9a023cf6.txt');

        $this->assertSame('etc-passwd.txt', DownloadFilename::forDocument($document));
    }

    public function testFallsBackToTheStoredNameWhenNothingUsableIsLeft(): void
    {
        $document = $this->document('..', 'notes-6a641a9a023cf6.txt');

        $this->assertSame('notes-6a641a9a023cf6.txt', DownloadFilename::forDocument($document));
    }

    public function testKeepsExtensionlessFilesExtensionless(): void
    {
        $document = $this->document('Readme', 'readme-6a641a9a023cf6');

        $this->assertSame('Readme', DownloadFilename::forDocument($document));
    }

    public function testTruncatesNamesThatWouldOverrunTheFilesystemLimit(): void
    {
        $document = $this->document(str_repeat('a', 300), 'long-6a641a9a023cf6.pdf');

        $result = DownloadFilename::forDocument($document);

        $this->assertLessThanOrEqual(255, strlen($result));
        $this->assertStringEndsWith('.pdf', $result);
    }

    public function testPdfCopySwapsTheOfficeExtension(): void
    {
        $document = $this->document('Samenvatting H3', 'samenvatting-h3-6a641a9a023cf688284941.docx');

        $this->assertSame('Samenvatting H3.pdf', DownloadFilename::forDocumentAsPdf($document));
    }

    public function testPdfCopyOfANameThatCarriesItsExtension(): void
    {
        $document = $this->document('Slides week 2.PPTX', 'slides-week-2-6a641a9a023cf688284941.pptx');

        $this->assertSame('Slides week 2.pdf', DownloadFilename::forDocumentAsPdf($document));
    }

    public function testForFolderSanitizesWindowsAndPathBreakingCharacters(): void
    {
        $this->assertSame(
            'Bouwfysica, deel 2 bouwakoestiek',
            DownloadFilename::forFolder('Bouwfysica, deel 2: bouwakoestiek')
        );
        $this->assertSame(
            'A-B-C D',
            DownloadFilename::forFolder('A/B\\C: D?*"<>|...')
        );
        $this->assertSame('CON_', DownloadFilename::forFolder('CON'));
        $this->assertSame('', DownloadFilename::forFolder(null, ''));
        $this->assertSame('course', DownloadFilename::forFolder('...', 'course'));
    }

    public function testForUploadStripsDirectoryTraversalAndInvalidCharacters(): void
    {
        $this->assertSame('notes.pdf', DownloadFilename::forUpload('../../etc/notes.pdf'));
        $this->assertSame('Mijn Oefening.pdf', DownloadFilename::forUpload('C:\\temp\\Mijn: Oefening?.PDF'));
        $this->assertSame('upload', DownloadFilename::forUpload('../..'));
    }
}
