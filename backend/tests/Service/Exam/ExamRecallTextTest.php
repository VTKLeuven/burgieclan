<?php

namespace App\Tests\Service\Exam;

use App\Service\Exam\ExamRecallText;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/**
 * What a student typed on a phone, as blocks of the exam editor.
 */
class ExamRecallTextTest extends TestCase
{
    /** @return iterable<string, array{string, list<array<string, mixed>>}> */
    public static function questions(): iterable
    {
        $text = static fn (string $text): array => ['type' => 'text', 'text' => $text];
        $inline = static fn (string $latex): array => ['type' => 'inlineMath', 'attrs' => ['latex' => $latex]];
        $block = static fn (string $latex): array => ['type' => 'blockMath', 'attrs' => ['latex' => $latex]];
        $line = static fn (array ...$parts): array => ['type' => 'paragraph', 'content' => $parts];

        yield 'plain' => ['Leg de wet van Ohm uit', [$line($text('Leg de wet van Ohm uit'))]];
        yield 'lines, empty ones dropped' => ["a) eerst\n\n  b) dan  ", [$line($text('a) eerst')), $line($text('b) dan'))]];
        yield 'html is text' => ['<img src=x onerror=alert(1)> & <b>vet</b>', [$line($text('<img src=x onerror=alert(1)> & <b>vet</b>'))]];
        yield 'inline formula' => ['Bereken $x^2+1$ in 3', [$line($text('Bereken '), $inline('x^2+1'), $text(' in 3'))]];
        yield 'spaced formula' => ['Bereken $ x $', [$line($text('Bereken '), $inline('x'))]];
        yield 'prices are not a formula' => ['van $50 naar $100', [$line($text('van $50 naar $100'))]];
        yield 'an escaped dollar' => ['kost \$5 of $x$', [$line($text('kost \$5 of '), $inline('x'))]];
        yield 'a lone dollar' => ['kost 5$', [$line($text('kost 5$'))]];
        yield 'display formula' => [
            "Bereken\n$$\n\\int_0^1 x\\,dx\n$$\nen leg uit",
            [$line($text('Bereken')), $block('\int_0^1 x\,dx'), $line($text('en leg uit'))],
        ];
        yield 'display inside a line' => ['Los $$a=b$$ op', [$line($text('Los')), $block('a=b'), $line($text('op'))]];
        yield 'accents around a formula' => ['Énergie é $\varepsilon$ ü', [$line($text('Énergie é '), $inline('\varepsilon'), $text(' ü'))]];
        yield 'only a formula' => ['$a$', [$line($inline('a'))]];
    }

    /** @param list<array<string, mixed>> $blocks */
    #[DataProvider('questions')]
    public function testBlocks(string $typed, array $blocks): void
    {
        $node = ExamRecallText::node('uid1', $typed);
        $this->assertSame(['type' => 'examQuestion', 'attrs' => ['id' => 'uid1'], 'content' => $blocks], $node);
    }

    public function testCleanKeepsWhatSomeoneMeant(): void
    {
        $this->assertSame("a\n\nb", ExamRecallText::clean("  a\r\n\r\n\r\n\r\nb\u{0} "));
        $this->assertSame('ab', ExamRecallText::clean("a\u{202E}b"));
        $this->assertSame('👩‍🔬 α ≤ β', ExamRecallText::clean('👩‍🔬 α ≤ β'));
        $this->assertSame('', ExamRecallText::clean(" \n\t\u{200B} "));
    }

    public function testShortenNeverCutsAFormula(): void
    {
        $this->assertSame('kort $x$', ExamRecallText::shorten('kort $x$', 20));
        $this->assertSame('Bewijs dat é…', ExamRecallText::shorten('Bewijs dat é geldt', 13));
        $this->assertSame('Bewijs dat é…', ExamRecallText::shorten('Bewijs dat é $\\int_0^1 x\\,dx$ bestaat', 20));
        $this->assertSame('a $x$ en…', ExamRecallText::shorten('a $x$ en nog veel meer', 9));
    }

    public function testKeyIgnoresCaseSpacesAndTheClosingMark(): void
    {
        $this->assertSame(ExamRecallText::key('Leg  de wet van Ohm uit.'), ExamRecallText::key("leg de wet\nvan ohm uit"));
        $this->assertNotSame(ExamRecallText::key('Leg wet 1 uit'), ExamRecallText::key('Leg wet 2 uit'));
    }
}
