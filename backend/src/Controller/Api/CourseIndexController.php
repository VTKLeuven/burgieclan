<?php

namespace App\Controller\Api;

use App\Repository\CourseRepository;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\Routing\Attribute\Route;

/**
 * Every course with only what it is searched by and shown with, in one small list. The browser
 * keeps it and answers a search from it on every letter, which a request per letter cannot
 * (frontend/src/utils/courseSearch.ts). Documents, modules and the rest go through /api/search.
 */
final class CourseIndexController extends AbstractController
{
    #[Route('/api/course_index', name: 'api_course_index', methods: ['GET'])]
    public function __invoke(CourseRepository $courses): JsonResponse
    {
        return new JsonResponse(['courses' => $courses->findIndex()]);
    }
}
