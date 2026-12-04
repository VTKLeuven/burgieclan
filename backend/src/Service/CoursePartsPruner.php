<?php

namespace App\Service;

use App\Entity\Course;
use Doctrine\DBAL\Connection;

/**
 * Keeps document.parts and course_comment.parts valid whenever a course's own parts list changes.
 * Without pruning, removing or renaming a part on Course orphans existing child rows and causes
 * subsequent edits to fail validation.
 */
final class CoursePartsPruner
{
    public function __construct(
        private readonly Connection $connection,
    ) {}

    public function pruneForCourse(Course $course): void
    {
        $courseId = $course->getId();
        if ($courseId === null) {
            return;
        }

        $allowedJson = json_encode($course->getParts(), JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);

        foreach (['document', 'course_comment'] as $table) {
            $this->connection->executeStatement(
                sprintf(
                    "UPDATE %s
                        SET parts = COALESCE(
                            (
                                SELECT jsonb_agg(elem)
                                  FROM jsonb_array_elements_text(CAST(parts AS jsonb)) AS elem
                                 WHERE jsonb_exists(CAST(:allowed AS jsonb), elem)
                            ),
                            '[]'::jsonb
                        )
                      WHERE course_id = :courseId
                        AND CAST(parts AS jsonb) <> '[]'::jsonb",
                    $table
                ),
                [
                    'allowed' => $allowedJson,
                    'courseId' => $courseId,
                ]
            );
        }
    }
}
