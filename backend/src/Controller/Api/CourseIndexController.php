<?php

namespace App\Controller\Api;

use App\Service\Curriculum\CourseIndex;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\Routing\Attribute\Route;

/**
 * GET /api/course-index: the whole curriculum for the browser to search and count in, see
 * CourseIndex. An ETag spares the download when nothing changed.
 */
final class CourseIndexController extends AbstractController
{
    #[Route('/api/course-index', name: 'api_course_index', methods: ['GET'])]
    public function __invoke(Request $request, CourseIndex $index): JsonResponse
    {
        $response = new JsonResponse($index->build());
        $response->setEtag(hash('xxh128', (string) $response->getContent()));
        $response->headers->set('Cache-Control', 'private, max-age=60');
        $response->isNotModified($request);

        return $response;
    }
}
