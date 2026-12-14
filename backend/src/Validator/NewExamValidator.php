<?php

namespace App\Validator;

use App\ApiResource\ExamApi;
use App\Constants\ExamPeriod;
use App\Entity\User;
use App\Repository\CourseRepository;
use App\Repository\ExamRepository;
use InvalidArgumentException;
use Symfony\Bundle\SecurityBundle\Security;
use Symfony\Component\Validator\Constraint;
use Symfony\Component\Validator\ConstraintValidator;
use Symfony\Component\Validator\Exception\UnexpectedTypeException;

class NewExamValidator extends ConstraintValidator
{
    public function __construct(
        private readonly CourseRepository $courses,
        private readonly ExamRepository $exams,
        private readonly Security $security,
    ) {}

    public function validate(mixed $value, Constraint $constraint): void
    {
        if (!$constraint instanceof NewExam) {
            throw new UnexpectedTypeException($constraint, NewExam::class);
        }

        // Only a new reconstruction is ever written; the field constraints report missing or
        // malformed values, so there is nothing to add for those here.
        if (!$value instanceof ExamApi || null !== $value->id) {
            return;
        }

        if (null !== $value->course && null === $value->course->id) {
            $this->context->buildViolation('This value is not valid.')
                ->atPath('course')
                ->addViolation();
        }
        if (null !== $value->copiedFrom && null === $value->copiedFrom->id) {
            $this->context->buildViolation('This value is not valid.')
                ->atPath('copiedFrom')
                ->addViolation();
        }

        $period = ExamPeriod::tryFrom((string) $value->period);
        if (null === $period || null === $value->academicYear || null === $value->course?->id) {
            return;
        }

        // The field's own Regex reports anything that is not "#### - ####" at all.
        $isModerator = $this->security->isGranted(User::ROLE_MODERATOR);
        try {
            $secondYear = ExamPeriod::secondCalendarYear($value->academicYear);
            if (!$isModerator) {
                $currentYear = ExamPeriod::currentAcademicYear();
                if ($value->academicYear !== $currentYear) {
                    $this->context->buildViolation($constraint->notCurrentYearMessage)
                        ->setParameter('{{ year }}', $currentYear)
                        ->atPath('academicYear')
                        ->setCode(NewExam::NOT_CURRENT_YEAR)
                        ->addViolation();

                    return;
                }
            } elseif ($secondYear - 1 < 2000) {
                $this->context->buildViolation($constraint->tooOldMessage)
                    ->atPath('academicYear')
                    ->setCode(NewExam::TOO_OLD)
                    ->addViolation();

                return;
            }
            $started = $period->hasStarted($value->academicYear);
        } catch (InvalidArgumentException) {
            if (1 === preg_match('/^\d{4} - \d{4}$/', $value->academicYear)) {
                $this->context->buildViolation($constraint->notConsecutiveMessage)
                    ->atPath('academicYear')
                    ->setCode(NewExam::NOT_CONSECUTIVE)
                    ->addViolation();
            }

            return;
        }

        if (!$started) {
            $this->context->buildViolation($constraint->notStartedMessage)
                ->atPath('period')
                ->setCode(NewExam::NOT_STARTED)
                ->addViolation();

            return;
        }

        $course = $this->courses->find($value->course->id);
        if (null === $course) {
            return;
        }

        $existing = $this->exams->findOneFor($course, $value->academicYear, $period);
        if (null !== $existing) {
            $this->context->buildViolation($constraint->alreadyExistsMessage)
                ->atPath('period')
                ->setCode(NewExam::ALREADY_EXISTS)
                ->addViolation();
        }

        $source = null === $value->copiedFrom?->id ? null : $this->exams->find($value->copiedFrom->id);
        if (null !== $source && $source->getCourse()->getId() !== $course->getId()) {
            $this->context->buildViolation($constraint->otherCourseMessage)
                ->atPath('copiedFrom')
                ->setCode(NewExam::OTHER_COURSE)
                ->addViolation();
        }
    }
}
