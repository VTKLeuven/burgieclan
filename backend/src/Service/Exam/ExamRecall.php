<?php

namespace App\Service\Exam;

use App\Constants\ExamPeriod;
use App\Constants\Feature;
use App\Entity\Course;
use App\Entity\Exam;
use App\Entity\ExamQuestion;
use App\Entity\User;
use App\Repository\ExamQuestionConfirmationRepository;
use App\Repository\ExamQuestionRepository;
use App\Repository\ExamRepository;
use App\Service\Collab\CollabServerClient;
use App\Service\Collab\CollabServerException;
use App\Service\Feature\FeatureFlags;
use App\Service\RateLimit\UserRateLimiter;
use DateTimeImmutable;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Component\DependencyInjection\Attribute\Target;
use Symfony\Component\RateLimiter\RateLimiterFactoryInterface;

/**
 * "Wat vroegen ze?": the questions a student still remembers right after an exam, typed in the
 * VTK app or on the Blokken pages and added to the reconstruction of that exam.
 *
 * The reconstruction is a live document that others may be typing in, so nothing is written here:
 * the collab server appends the questions as an ordinary edit (CollabServerClient::append). Asking
 * again is safe, and so is two people sending the same question at once: the uid of a question
 * follows from its text, and a uid is in a document once. A question someone already wrote down is
 * not added again; it gets this student's "Ik had deze ook", and so does every added one, because
 * that is what remembering a question from your exam means.
 */
final class ExamRecall
{
    /** How many questions of the reconstruction are shown to someone about to type theirs. */
    private const SHOWN = 40;
    private const SHOWN_LENGTH = 280;

    private const DAYS_NL = ['zo', 'ma', 'di', 'wo', 'do', 'vr', 'za'];
    private const DAYS_NL_LONG = ['zondag', 'maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag'];
    private const MONTHS_NL = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
    private const MONTHS_NL_LONG = [
        'januari', 'februari', 'maart', 'april', 'mei', 'juni',
        'juli', 'augustus', 'september', 'oktober', 'november', 'december',
    ];

    public function __construct(
        private readonly ExamRepository $exams,
        private readonly ExamQuestionRepository $questions,
        private readonly ExamQuestionConfirmationRepository $confirmations,
        private readonly CollabServerClient $collab,
        private readonly FeatureFlags $flags,
        private readonly UserRateLimiter $rateLimiter,
        #[Target('exam_recall')]
        private readonly RateLimiterFactoryInterface $limiter,
        private readonly EntityManagerInterface $entityManager,
    ) {}

    /**
     * The academic year and period an exam on this day belongs to. Exams outside the periods (a
     * midterm in November, one in April) go with the period they lead up to, as in ExamPeriod.
     *
     * @return array{string, ExamPeriod}
     */
    public static function periodOf(DateTimeImmutable $day): array
    {
        $year = (int) $day->format('Y');
        $month = (int) $day->format('n');
        $start = $month >= 10 ? $year : $year - 1;
        $period = match (true) {
            $month >= 10 || $month <= 2 => ExamPeriod::JANUARY,
            $month <= 7 => ExamPeriod::JUNE,
            default => ExamPeriod::AUGUST,
        };

        return [sprintf('%d - %d', $start, $start + 1), $period];
    }

    /**
     * What is already written down for this exam.
     *
     * @return array{exam: array{id: int}|null, questions: list<string>, total: int}
     *
     * @throws ExamRecallRefused
     */
    public function existing(Course $course, DateTimeImmutable $day): array
    {
        $this->assertAvailable();
        $exam = $this->exams->findOneFor($course, ...self::periodOf($day));
        if (null === $exam) {
            return ['exam' => null, 'questions' => [], 'total' => 0];
        }

        $texts = [];
        foreach ($this->current($exam) as $question) {
            $text = $question->getText();
            $texts[] = mb_strlen($text) > self::SHOWN_LENGTH ? mb_substr($text, 0, self::SHOWN_LENGTH - 1) . '…' : $text;
        }

        return ['exam' => ['id' => (int) $exam->getId()], 'questions' => array_slice($texts, 0, self::SHOWN), 'total' => count($texts)];
    }

    /**
     * Adds the questions this student remembers. Returns only once they are stored.
     *
     * @param non-empty-list<string> $texts cleaned (ExamRecallText::clean) and not empty
     *
     * @return array{exam: array{id: int}, added: int, known: int}
     *
     * @throws ExamRecallRefused
     */
    public function add(User $user, Course $course, DateTimeImmutable $day, array $texts): array
    {
        $this->assertAvailable();
        $this->rateLimiter->consume($this->limiter, 'You have sent a lot of questions today. Try again later.');

        $exam = $this->findOrStart($user, $course, $day);
        if (!$exam->isEditable()) {
            throw ExamRecallRefused::locked();
        }

        $uidByKey = [];
        foreach ($this->current($exam) as $question) {
            $uidByKey[ExamRecallText::key($question->getText())] ??= $question->getUid();
        }

        $uids = [];
        $nodes = [];
        foreach ($texts as $text) {
            $key = ExamRecallText::key(ExamRecallText::plain($text));
            $known = $uidByKey[$key] ?? null;
            $uid = $known ?? 'r' . substr(hash('sha256', $exam->getId() . "\n" . $key), 0, 31);
            if (null === $known && !isset($uids[$uid])) {
                $nodes[] = ExamRecallText::node($uid, $text);
            }
            $uids[$uid] = true;
        }

        $added = [];
        if ([] !== $nodes) {
            try {
                $added = $this->collab->append($exam->getDocumentName(), (int) $user->getId(), $nodes, self::sitting($day));
            } catch (CollabServerException $exception) {
                if (409 === $exception->getCode()) {
                    throw ExamRecallRefused::locked();
                }
                throw ExamRecallRefused::unavailable('The questions could not be added right now.');
            }
        }

        // The collab server answers after its store reached us, so the rows of new questions exist.
        foreach ($this->questions->findBy(['exam' => $exam, 'uid' => array_map('strval', array_keys($uids))]) as $question) {
            $this->confirmations->confirm($user, $question);
        }

        return ['exam' => ['id' => (int) $exam->getId()], 'added' => count($added), 'known' => count($uids) - count($added)];
    }

    /** @throws ExamRecallRefused */
    private function assertAvailable(): void
    {
        if (!$this->flags->isEnabled(Feature::EXAM_RECONSTRUCTIONS)) {
            throw ExamRecallRefused::unavailable('Exam reconstructions are switched off.');
        }
    }

    /** @return list<ExamQuestion> */
    private function current(Exam $exam): array
    {
        return array_values(
            array_filter(
                $this->questions->findCurrent($exam),
                static fn (ExamQuestion $question): bool => '' !== trim($question->getText()),
            )
        );
    }

    /**
     * There is one reconstruction per exam. Two students starting the same one at once is what
     * happens an hour after every exam, so the insert lets the database pick the winner.
     */
    private function findOrStart(User $user, Course $course, DateTimeImmutable $day): Exam
    {
        [$academicYear, $period] = self::periodOf($day);
        $exam = $this->exams->findOneFor($course, $academicYear, $period);
        if (null !== $exam) {
            return $exam;
        }

        $new = new Exam($user, $course, $academicYear, $period);
        $this->entityManager->getConnection()->executeStatement(
            'INSERT INTO exam (creator_id, course_id, academic_year, period, editable_until, created_at, updated_at)
             VALUES (:creator, :course, :year, :period, :until, :now, :now)
             ON CONFLICT (course_id, academic_year, period) DO NOTHING',
            [
                'creator' => $user->getId(),
                'course' => $course->getId(),
                'year' => $academicYear,
                'period' => $period->value,
                'until' => $new->getEditableUntil()->format('Y-m-d H:i:s'),
                'now' => (new DateTimeImmutable())->format('Y-m-d H:i:s'),
            ]
        );
        $exam = $this->exams->findOneFor($course, $academicYear, $period);
        assert(null !== $exam);

        return $exam;
    }

    /**
     * The day in the reconstruction ("ma 11 jan"), and how else students write it.
     *
     * @return array{id: string, label: string, aliases: list<string>}
     */
    private static function sitting(DateTimeImmutable $day): array
    {
        $weekday = (int) $day->format('w');
        $month = (int) $day->format('n');
        $number = $day->format('j');
        $dates = [
            $number . ' ' . self::MONTHS_NL[$month - 1],
            $number . ' ' . self::MONTHS_NL_LONG[$month - 1],
            $day->format('j M'),
            $day->format('j F'),
            $day->format('j/n'),
            $day->format('d/m'),
        ];
        $names = [self::DAYS_NL[$weekday], self::DAYS_NL_LONG[$weekday], $day->format('D'), $day->format('l')];
        $aliases = [];
        foreach ($dates as $date) {
            $aliases[] = $date;
            $aliases[] = $date . (str_contains($date, '/') ? '/' : ' ') . $day->format('Y');
            foreach ($names as $name) {
                $aliases[] = $name . ' ' . $date;
            }
        }

        return [
            'id' => 'day-' . $day->format('Ymd'),
            'label' => self::DAYS_NL[$weekday] . ' ' . $dates[0],
            'aliases' => array_values(array_unique($aliases)),
        ];
    }
}
