<?php

namespace App\Tests\Constants;

use App\Constants\ExamPeriod;
use DateTimeImmutable;
use DateTimeZone;
use InvalidArgumentException;
use PHPUnit\Framework\TestCase;

class ExamPeriodTest extends TestCase
{
    public function testAllPeriodsFallInTheSecondCalendarYear(): void
    {
        $this->assertSame('2026-02-07', ExamPeriod::JANUARY->endsOn('2025 - 2026')->format('Y-m-d'));
        $this->assertSame('2026-07-07', ExamPeriod::JUNE->endsOn('2025 - 2026')->format('Y-m-d'));
        $this->assertSame('2026-09-15', ExamPeriod::AUGUST->endsOn('2025 - 2026')->format('Y-m-d'));

        $this->assertSame('2025-10-01', ExamPeriod::JANUARY->startsOn('2025 - 2026')->format('Y-m-d'));
        $this->assertSame('2026-03-01', ExamPeriod::JUNE->startsOn('2025 - 2026')->format('Y-m-d'));
        $this->assertSame('2026-08-01', ExamPeriod::AUGUST->startsOn('2025 - 2026')->format('Y-m-d'));
    }

    public function testCurrentAcademicYearRollsOverOnFirstOfOctober(): void
    {
        $brussels = new DateTimeZone('Europe/Brussels');

        $this->assertSame(
            '2025 - 2026',
            ExamPeriod::currentAcademicYear(new DateTimeImmutable('2026-09-30 23:59:59', $brussels))
        );
        $this->assertSame(
            '2026 - 2027',
            ExamPeriod::currentAcademicYear(new DateTimeImmutable('2026-10-01 00:00:00', $brussels))
        );
        // 22:30 UTC on 30 September is 00:30 CEST on 1 October in Brussels.
        $this->assertSame(
            '2026 - 2027',
            ExamPeriod::currentAcademicYear(new DateTimeImmutable('2026-09-30 22:30:00', new DateTimeZone('UTC')))
        );
        $this->assertSame(
            '2026 - 2027',
            ExamPeriod::currentAcademicYear(new DateTimeImmutable('2027-01-15 12:00:00', $brussels))
        );
        $this->assertSame(
            '2026 - 2027',
            ExamPeriod::currentAcademicYear(new DateTimeImmutable('2027-09-30 12:00:00', $brussels))
        );
        $this->assertSame(
            '2027 - 2028',
            ExamPeriod::currentAcademicYear(new DateTimeImmutable('2027-10-01 00:00:00', $brussels))
        );
    }

    public function testHasStarted(): void
    {
        $brussels = new DateTimeZone('Europe/Brussels');

        $lateFeb = new DateTimeImmutable('2026-02-28 23:59:59', $brussels);
        $this->assertTrue(ExamPeriod::JANUARY->hasStarted('2025 - 2026', $lateFeb));
        $this->assertFalse(ExamPeriod::JUNE->hasStarted('2025 - 2026', $lateFeb));
        $this->assertFalse(ExamPeriod::AUGUST->hasStarted('2025 - 2026', $lateFeb));
        $this->assertFalse(ExamPeriod::JANUARY->hasStarted('2026 - 2027', $lateFeb));

        $march = new DateTimeImmutable('2026-03-01 00:00:00', $brussels);
        $this->assertTrue(ExamPeriod::JANUARY->hasStarted('2025 - 2026', $march));
        $this->assertTrue(ExamPeriod::JUNE->hasStarted('2025 - 2026', $march));
        $this->assertFalse(ExamPeriod::AUGUST->hasStarted('2025 - 2026', $march));
        $this->assertTrue(ExamPeriod::AUGUST->hasStarted('2024 - 2025', $march));
        $this->assertFalse(ExamPeriod::JANUARY->hasStarted('2026 - 2027', $march));

        $lateJuly = new DateTimeImmutable('2026-07-31 23:59:59', $brussels);
        $this->assertFalse(ExamPeriod::AUGUST->hasStarted('2025 - 2026', $lateJuly));

        $augStart = new DateTimeImmutable('2026-08-01 00:00:00', $brussels);
        $this->assertTrue(ExamPeriod::AUGUST->hasStarted('2025 - 2026', $augStart));
        $this->assertFalse(ExamPeriod::JANUARY->hasStarted('2026 - 2027', $augStart));

        $octStart = new DateTimeImmutable('2026-10-01 00:00:00', $brussels);
        $this->assertTrue(ExamPeriod::JANUARY->hasStarted('2026 - 2027', $octStart));
        $this->assertFalse(ExamPeriod::JUNE->hasStarted('2026 - 2027', $octStart));
    }

    public function testChronologicalOrder(): void
    {
        $this->assertSame([ExamPeriod::JANUARY, ExamPeriod::JUNE, ExamPeriod::AUGUST], ExamPeriod::chronological());
    }

    public function testRejectsMalformedAcademicYears(): void
    {
        foreach (['2025-2026', '2025 - 2027', '25 - 26', ''] as $year) {
            try {
                ExamPeriod::JUNE->endsOn($year);
                $this->fail(sprintf('"%s" should have been rejected', $year));
            } catch (InvalidArgumentException) {
                $this->addToAssertionCount(1);
            }
        }
    }
}
