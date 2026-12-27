<?php

namespace App\Service\Curriculum;

use Doctrine\DBAL\Connection;

/**
 * The whole curriculum in one small answer: every program, module and course, with how many
 * documents a course holds and how large they are together.
 *
 * The browser keeps it and answers from it what used to take a request each: searching courses
 * while typing, a program with its semesters and courses on one page, and the size of a download
 * before it is started. Plain SQL, because mapping thousands of courses through the entities takes
 * seconds; nothing in here depends on who asks.
 */
final class CourseIndex
{
    public function __construct(private readonly Connection $connection)
    {
    }

    /**
     * @return array{programs: list<array<string, mixed>>, modules: list<array<string, mixed>>, courses: list<array<string, mixed>>}
     */
    public function build(): array
    {
        return ['programs' => $this->programs(), 'modules' => $this->modules(), 'courses' => $this->courses()];
    }

    /**
     * @return list<array<string, mixed>>
     */
    private function programs(): array
    {
        $modules = $this->grouped(
            'SELECT program_id AS owner, id FROM module WHERE program_id IS NOT NULL ORDER BY position, name, id'
        );

        return array_map(
            static fn (array $row): array => [
                'id' => (int) $row['id'],
                'name' => (string) $row['name'],
                'modules' => $modules[(int) $row['id']] ?? [],
            ],
            $this->connection->fetchAllAssociative('SELECT id, name FROM program ORDER BY name, id')
        );
    }

    /**
     * @return list<array<string, mixed>>
     */
    private function modules(): array
    {
        $children = $this->grouped(
            'SELECT mm.module_source AS owner, m.id FROM module_module mm
             JOIN module m ON m.id = mm.module_target ORDER BY m.position, m.name, m.id'
        );
        $courses = $this->grouped(
            'SELECT mc.module_id AS owner, c.id FROM module_course mc
             JOIN course c ON c.id = mc.course_id ORDER BY c.name, c.id'
        );

        return array_map(
            static fn (array $row): array => [
                'id' => (int) $row['id'],
                'name' => (string) $row['name'],
                'elective' => (bool) $row['is_elective'],
                'modules' => $children[(int) $row['id']] ?? [],
                'courses' => $courses[(int) $row['id']] ?? [],
            ],
            $this->connection->fetchAllAssociative('SELECT id, name, is_elective FROM module ORDER BY id')
        );
    }

    /**
     * @return list<array<string, mixed>>
     */
    private function courses(): array
    {
        // Counted like the zip and the course page: approved documents only.
        $documents = [];
        $rows = $this->connection->fetchAllAssociative(
            'SELECT course_id, COUNT(*) AS documents, COALESCE(SUM(file_size), 0) AS size
             FROM document WHERE under_review = false GROUP BY course_id'
        );
        foreach ($rows as $row) {
            $documents[(int) $row['course_id']] = [(int) $row['documents'], (int) $row['size']];
        }
        // The relation is stored in one direction only for some pairs; it holds both ways.
        $same = $this->grouped(
            'SELECT course_source AS owner, course_target AS id FROM course_identical_courses
             UNION SELECT course_target AS owner, course_source AS id FROM course_identical_courses
             ORDER BY owner, id'
        );

        return array_map(
            static function (array $row) use ($documents, $same): array {
                $id = (int) $row['id'];

                return [
                    'id' => $id,
                    'code' => (string) $row['code'],
                    'name' => (string) $row['name'],
                    'nameNl' => $row['name_nl'],
                    'nameEn' => $row['name_en'],
                    'language' => (string) $row['language'],
                    'credits' => null === $row['credits'] ? null : (int) $row['credits'],
                    'semesters' => self::strings($row['semesters']),
                    'professors' => self::strings($row['professors']),
                    'parts' => self::strings($row['parts']),
                    'documents' => $documents[$id][0] ?? 0,
                    'size' => $documents[$id][1] ?? 0,
                    'same' => $same[$id] ?? [],
                ];
            },
            $this->connection->fetchAllAssociative(
                'SELECT id, code, name, name_nl, name_en, language, credits, semesters, professors, parts
                 FROM course ORDER BY name, id'
            )
        );
    }

    /**
     * Rows of (owner, id) as owner => ids, in the order they came.
     *
     * @return array<int, list<int>>
     */
    private function grouped(string $sql): array
    {
        $grouped = [];
        foreach ($this->connection->fetchAllAssociative($sql) as $row) {
            $grouped[(int) $row['owner']][] = (int) $row['id'];
        }

        return $grouped;
    }

    /**
     * @return list<string>
     */
    private static function strings(mixed $json): array
    {
        $values = \is_string($json) ? json_decode($json, true) : null;

        return \is_array($values) ? array_values(array_filter($values, 'is_string')) : [];
    }
}
