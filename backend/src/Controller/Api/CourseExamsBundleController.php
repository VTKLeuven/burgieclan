<?php

namespace App\Controller\Api;

use App\Constants\Feature;
use App\Entity\Exam;
use App\Entity\User;
use App\Repository\CollabDocumentRepository;
use App\Repository\CourseRepository;
use App\Repository\ExamImageRepository;
use App\Repository\ExamRepository;
use App\Service\Exam\ExamImageUrlGenerator;
use App\Service\Feature\FeatureFlags;
use App\Utils\ExamContent;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\IsGranted;

/**
 * GET /api/courses/{id}/exams/bundle: all exam reconstructions of a course (or a subset via
 * ?ids=12,15) with their stored TipTap content, sittings, question counts, copiedFrom summaries,
 * and short-lived links for every referenced image, in three queries.
 *
 * Only images belonging to this course that are actively referenced in one of the returned
 * documents receive links; older unreferenced images stay hidden for moderator rollback.
 */
#[IsGranted(User::ROLE_USER)]
class CourseExamsBundleController extends AbstractController
{
    #[Route(
        '/api/courses/{id}/exams/bundle',
        name: 'api_course_exams_bundle',
        requirements: ['id' => '[1-9]\d{0,8}'],
        methods: ['GET'],
    )]
    public function __invoke(
        int $id,
        Request $request,
        FeatureFlags $flags,
        CourseRepository $courses,
        ExamRepository $exams,
        CollabDocumentRepository $documents,
        ExamImageRepository $images,
        ExamImageUrlGenerator $urls,
    ): JsonResponse {
        if (!$this->getUser() instanceof User) {
            return new JsonResponse(
                ['title' => 'Unauthorized', 'detail' => 'Authentication required.'],
                Response::HTTP_UNAUTHORIZED
            );
        }

        if (!$flags->isEnabled(Feature::EXAM_RECONSTRUCTIONS)) {
            return new JsonResponse(
                ['title' => 'Not Found', 'detail' => 'Exam reconstructions are not enabled.'],
                Response::HTTP_NOT_FOUND
            );
        }

        $course = $courses->find($id);
        if (null === $course) {
            return new JsonResponse(
                ['title' => 'Not Found', 'detail' => 'Course not found.'],
                Response::HTTP_NOT_FOUND
            );
        }

        $queryParams = $request->query->all();
        $ids = array_key_exists('ids', $queryParams) ? self::parseIds($queryParams['ids']) : null;

        $courseExams = $exams->findForCourse($course, $ids);
        $documentNames = array_map(
            static fn(Exam $exam): string => $exam->getDocumentName(),
            $courseExams
        );
        $storedDocuments = $documents->findContentAndFieldsByNames($documentNames);

        $referencedUuids = [];
        $serializedExams = [];
        $courseId = $course->getId();

        foreach ($courseExams as $exam) {
            $documentName = $exam->getDocumentName();
            $stored = $storedDocuments[$documentName] ?? null;
            $content = $stored['content'] ?? null;
            $sittings = ExamContent::sittings($stored['fields'] ?? null);

            foreach (ExamContent::imageUuids($content) as $uuid) {
                $referencedUuids[$uuid] = true;
            }

            $source = $exam->getCopiedFrom();
            $sourceId = $source?->getId();
            $copiedFrom = null;
            if (null !== $source && null !== $sourceId) {
                $copiedFrom = [
                    'id' => $sourceId,
                    'academicYear' => $source->getAcademicYear(),
                    'period' => $source->getPeriod()->value,
                ];
            }

            $serializedExams[] = [
                'id' => $exam->getId(),
                'courseId' => $courseId,
                'academicYear' => $exam->getAcademicYear(),
                'period' => $exam->getPeriod()->value,
                'editable' => $exam->isEditable(),
                'editableUntil' => $exam->getEditableUntil()->format(DATE_ATOM),
                'documentName' => $documentName,
                'questionCount' => ExamContent::countQuestions($content),
                'copiedFromId' => $sourceId,
                'copiedFrom' => $copiedFrom,
                'content' => $content,
                'sittings' => $sittings,
            ];
        }

        $links = [];
        foreach ($images->findVisibleForCourse($course, array_keys($referencedUuids)) as $image) {
            $links[$image->getUuid()] = $image->isRemoved()
                ? ['removed' => true]
                : [
                    'url' => $urls->generate($image),
                    'width' => $image->getWidth(),
                    'height' => $image->getHeight(),
                ];
        }

        // An empty list must stay a JSON object, not [].
        $response = new JsonResponse(
            [
                'exams' => $serializedExams,
                'images' => (object) $links,
            ]
        );
        // Every response is a fresh set of credentials; nothing may keep or share it.
        $response->headers->set('Cache-Control', 'no-store, private');

        return $response;
    }

    /**
     * Parses a comma-separated list of positive 32-bit integer IDs, ignoring invalid tokens.
     *
     * @return list<int>
     */
    private static function parseIds(mixed $raw): array
    {
        if (!is_string($raw) || '' === trim($raw)) {
            return [];
        }

        $ids = [];
        foreach (explode(',', $raw) as $token) {
            $token = trim($token);
            if (1 === preg_match('/^[1-9]\d{0,9}$/', $token)) {
                $value = (int) $token;
                if ($value <= 2147483647) {
                    $ids[$value] = $value;
                }
            }
        }

        return array_values($ids);
    }
}
