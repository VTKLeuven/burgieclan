<?php

namespace App\Constants;

use DateTimeImmutable;
use DateTimeZone;
use InvalidArgumentException;

/**
 * The three KU Leuven exam periods an exam reconstruction can belong to.
 *
 * The start and end dates are deliberately approximate constants, not the official academic
 * calendar: they only decide when a reconstruction may be started (not before its period has
 * begun) and when it locks by default (two weeks after the period ends). Moderators move the
 * lock date of a single exam when the default does not fit.
 *
 * All three periods fall in the second calendar year of the academic year, so the January exams
 * of "2025 - 2026" are those of January 2026. January opens on 1 October (start of semester 1)
 * and June opens on 1 March (once January exams are finished and semester 2 is underway) so
 * midterms and early exams held during the semester can be reconstructed right away.
 */
enum ExamPeriod: string
{
    private const TIMEZONE = 'Europe/Brussels';

    case JANUARY = 'january';
    case JUNE = 'june';
    /** The resits, which run from mid-August into September. */
    case AUGUST = 'august';

    /**
     * The academic year that new exam reconstructions belong to, rolling over on 1 October
     * (Europe/Brussels).
     *
     * This intentionally differs from {@see AcademicYear::current()} (which rolls over on the
     * last Monday of September): August/September resits end around 15 September and stay editable
     * for two weeks (until 29 September), so rolling over on 1 October keeps resit creation open
     * through 30 September before switching to the new academic year's January exams.
     */
    public static function currentAcademicYear(?DateTimeImmutable $now = null): string
    {
        $instant = self::inBrussels($now);
        $year = (int) $instant->format('Y');
        $month = (int) $instant->format('n');
        $startYear = $month >= 10 ? $year : $year - 1;

        return sprintf('%d - %d', $startYear, $startYear + 1);
    }

    /**
     * The periods in the order they happen within one academic year.
     *
     * @return list<self>
     */
    public static function chronological(): array
    {
        return [self::JANUARY, self::JUNE, self::AUGUST];
    }

    /**
     * When a reconstruction for this period may be started, e.g. 1 October 2025 for January and
     * 1 March 2026 for June of "2025 - 2026".
     */
    public function startsOn(string $academicYear): DateTimeImmutable
    {
        $year = self::secondCalendarYear($academicYear);

        return match ($this) {
            self::JANUARY => self::brusselsDate($year - 1, 10, 1),
            self::JUNE => self::brusselsDate($year, 3, 1),
            self::AUGUST => self::brusselsDate($year, 8, 1),
        };
    }

    /**
     * Roughly when this period is over, e.g. 7 July 2026 for the June exams of "2025 - 2026".
     *
     * Kept in the application's default timezone so Exam::$editableUntil round-trips cleanly
     * through Doctrine's timezone-less DATETIME_IMMUTABLE column.
     */
    public function endsOn(string $academicYear): DateTimeImmutable
    {
        $year = self::secondCalendarYear($academicYear);

        return match ($this) {
            self::JANUARY => self::date($year, 2, 7),
            self::JUNE => self::date($year, 7, 7),
            self::AUGUST => self::date($year, 9, 15),
        };
    }

    public function hasStarted(string $academicYear, ?DateTimeImmutable $now = null): bool
    {
        return self::inBrussels($now) >= $this->startsOn($academicYear);
    }

    /**
     * "2025 - 2026" gives 2026. Throws on anything not in that format.
     */
    public static function secondCalendarYear(string $academicYear): int
    {
        $valid = 1 === preg_match('/^(\d{4}) - (\d{4})$/', $academicYear, $matches)
            && (int) $matches[2] === (int) $matches[1] + 1;

        if (!$valid) {
            throw new InvalidArgumentException(
                sprintf('"%s" is not an academic year like "2025 - 2026".', $academicYear)
            );
        }

        return (int) $matches[2];
    }

    private static function inBrussels(?DateTimeImmutable $now = null): DateTimeImmutable
    {
        $tz = new DateTimeZone(self::TIMEZONE);

        return null === $now ? new DateTimeImmutable('now', $tz) : $now->setTimezone($tz);
    }

    private static function brusselsDate(int $year, int $month, int $day): DateTimeImmutable
    {
        return (new DateTimeImmutable('today', new DateTimeZone(self::TIMEZONE)))
            ->setDate($year, $month, $day)
            ->setTime(0, 0);
    }

    private static function date(int $year, int $month, int $day): DateTimeImmutable
    {
        return (new DateTimeImmutable())->setDate($year, $month, $day)->setTime(0, 0);
    }
}
