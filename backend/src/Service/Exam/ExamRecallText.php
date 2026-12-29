<?php

namespace App\Service\Exam;

use App\Utils\ExamContent;

/**
 * Turns a question someone typed as plain text into the editor's document structure.
 *
 * Lines become paragraphs, `$x^2$` a formula in the sentence and `$$\int x$$` one on its own line,
 * read the same way as text pasted in the editor (findPastedMath in the frontend's latexMath.ts;
 * keep the two equal). Everything else stays exactly the text it was: HTML is never parsed.
 */
final class ExamRecallText
{
    /** The formula, tight (`$1+1=2$`): `van $50 naar $100` holds two prices. */
    private const INLINE = '\$([^\s$](?:[^$\n]*?[^\s$\\\\])?)\$';
    /** The same with a space on both sides (`$ x $`). */
    private const INLINE_SPACED = '\$[^\S\n]+([^$\n]+?)[^\S\n]+\$';
    private const DISPLAY = '\$\$([\s\S]+?)\$\$';

    /** The text as it is kept: Unix line ends, no control characters, no blank edges. */
    public static function clean(string $text): string
    {
        $text = str_replace(["\r\n", "\r"], "\n", $text);
        $text = (string) preg_replace('/[\x00-\x08\x0B-\x1F\x7F\x{200B}\x{202A}-\x{202E}\x{2066}-\x{2069}\x{FEFF}]/u', '', $text);

        return trim((string) preg_replace('/\n{3,}/', "\n\n", $text));
    }

    /** At most $max characters, and never half a formula: that reads as raw LaTeX. */
    public static function shorten(string $text, int $max): string
    {
        if (mb_strlen($text) <= $max) {
            return $text;
        }
        $short = mb_substr($text, 0, $max - 1);
        foreach (self::formulas($text) as $formula) {
            if ($formula['index'] < strlen($short) && $formula['index'] + $formula['length'] > strlen($short)) {
                $short = substr($text, 0, $formula['index']);
            }
        }

        return rtrim($short) . '…';
    }

    /** What makes two questions the same one: case, spaces and the closing dot do not count. */
    public static function key(string $text): string
    {
        return rtrim(trim((string) preg_replace('/\s+/u', ' ', mb_strtolower($text))), ' .?!');
    }

    /** The question as it is copied into its row (ExamContent), so the two can be compared. */
    public static function plain(string $text): string
    {
        return ExamContent::questions(['content' => [self::node('q', $text)]])[0]['text'];
    }

    /**
     * An `examQuestion` node of the editor.
     *
     * @return array{type: string, attrs: array{id: string}, content: list<array<string, mixed>>}
     */
    public static function node(string $uid, string $text): array
    {
        $blocks = [];
        $line = [];
        foreach (self::parts($text) as $part) {
            if ('text' === $part['type'] || 'inlineMath' === $part['type']) {
                $line[] = $part;
                continue;
            }
            array_push($blocks, ...self::paragraph($line));
            $line = [];
            if ('blockMath' === $part['type']) {
                $blocks[] = $part;
            }
        }
        array_push($blocks, ...self::paragraph($line));

        return [
            'type' => ExamContent::QUESTION_NODE,
            'attrs' => ['id' => $uid],
            'content' => [] === $blocks ? [['type' => 'paragraph']] : $blocks,
        ];
    }

    /**
     * The text in pieces: text without line ends, formulas, and a `break` for every line end.
     *
     * @return list<array<string, mixed>>
     */
    private static function parts(string $text): array
    {
        $parts = [];
        $from = 0;
        foreach ([...self::formulas($text), null] as $formula) {
            $plain = substr($text, $from, null === $formula ? null : $formula['index'] - $from);
            foreach (explode("\n", $plain) as $index => $piece) {
                if ($index > 0) {
                    $parts[] = ['type' => 'break'];
                }
                if ('' !== $piece) {
                    $parts[] = ['type' => 'text', 'text' => $piece];
                }
            }
            if (null !== $formula) {
                $parts[] = [
                    'type' => $formula['display'] ? 'blockMath' : 'inlineMath',
                    'attrs' => ['latex' => $formula['latex']],
                ];
                $from = $formula['index'] + $formula['length'];
            }
        }

        return $parts;
    }

    /**
     * One line as a paragraph, without the spaces at its edges; none when nothing is left.
     *
     * @param list<array<string, mixed>> $line
     *
     * @return list<array<string, mixed>>
     */
    private static function paragraph(array $line): array
    {
        $last = count($line) - 1;
        foreach ($line as $index => $part) {
            if (is_string($part['text'] ?? null)) {
                $text = 0 === $index ? ltrim($part['text']) : $part['text'];
                $line[$index]['text'] = $index === $last ? rtrim($text) : $text;
            }
        }
        $line = array_values(array_filter($line, static fn (array $part): bool => '' !== ($part['text'] ?? null)));

        return [] === $line ? [] : [['type' => 'paragraph', 'content' => $line]];
    }

    /**
     * Every formula in order, by byte offset.
     *
     * @return list<array{index: int, length: int, latex: string, display: bool}>
     */
    private static function formulas(string $text): array
    {
        $found = [];
        foreach ([[self::DISPLAY, true], [self::INLINE, false], [self::INLINE_SPACED, false]] as [$pattern, $display]) {
            preg_match_all('/' . $pattern . '/u', $text, $matches, PREG_SET_ORDER | PREG_OFFSET_CAPTURE);
            foreach ($matches as $match) {
                [$whole, $index] = $match[0];
                $length = strlen($whole);
                $before = $index > 0 ? $text[$index - 1] : '';
                $after = $text[$index + $length] ?? '';
                $latex = trim($match[1][0]);
                $taken = array_any(
                    $found,
                    static fn (array $other): bool => $index < $other['index'] + $other['length'] && $index + $length > $other['index'],
                );
                if ('$' === $before || '\\' === $before || '$' === $after || '' === $latex || $taken) {
                    continue;
                }
                $found[] = ['index' => $index, 'length' => $length, 'latex' => $latex, 'display' => $display];
            }
        }
        usort($found, static fn (array $a, array $b): int => $a['index'] <=> $b['index']);

        return $found;
    }
}
