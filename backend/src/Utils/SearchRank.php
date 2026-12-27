<?php

namespace App\Utils;

use function Symfony\Component\String\u;

/**
 * How well a title answers a search, so what someone is typing comes first: "mechanical dr" is
 * "Mechanical Drive Systems" before "Dredging Technology for Mechanical Engineers".
 */
final class SearchRank
{
    /** Lowercase, without accents, single spaces. */
    public static function normalize(string $text): string
    {
        return trim((string) preg_replace('/\s+/u', ' ', u($text)->ascii()->lower()->toString()));
    }

    /**
     * Lower is better, null when it does not match. Both normalized.
     *
     * 0: the title itself. 1: the title starts with the search. 2: the search is in it, from the
     * start of a word. 3: every term starts a word. 4: every term is somewhere in it. A term of one
     * letter only counts at the start of a word: inside one it says nothing.
     */
    public static function of(string $query, string $title): ?int
    {
        if ('' === $query || '' === $title) {
            return null;
        }
        if ($title === $query) {
            return 0;
        }
        if (str_starts_with($title, $query)) {
            return 1;
        }
        if (self::startsWord($query, $title)) {
            return 2;
        }
        $rank = 3;
        foreach (explode(' ', $query) as $term) {
            if (self::startsWord($term, $title)) {
                continue;
            }
            if (1 === strlen($term) || !str_contains($title, $term)) {
                return null;
            }
            $rank = 4;
        }

        return $rank;
    }

    private static function startsWord(string $needle, string $title): bool
    {
        return 1 === preg_match('/(?<![a-z0-9])' . preg_quote($needle, '/') . '/', $title);
    }
}
