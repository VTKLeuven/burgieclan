<?php

namespace App\Controller\Api;

use App\ApiResource\ZipApi;
use App\Entity\Course;
use App\Entity\Document;
use App\Entity\DocumentCategory;
use App\Entity\Module;
use App\Entity\Program;
use App\Message\BuildZipExport;
use App\Repository\DocumentRepository;
use App\Security\Voter\DocumentFileVoter;
use App\Service\DocumentFileUrlGenerator;
use App\Service\ZipExport\ZipExportBuilder;
use App\Service\ZipExport\ZipExportJobs;
use App\Service\ZipExport\ZipExportPlan;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Messenger\MessageBusInterface;
use Symfonycasts\MicroMapper\MicroMapperInterface;

/**
 * Hands out a zip of programs, modules, courses and/or documents, the first three optionally
 * limited to some document categories (only the exams of a course).
 *
 *  - 200 {"url": "..."}: the zip is ready; a short-lived link to download it straight from
 *    storage, the same way single documents are served (see DocumentFileUrlGenerator).
 *  - 202 {"status": "queued"|"building", "done": n, "total": m}: the zip-worker is building it.
 *    The page asks again with the same selection every few seconds until it gets a link.
 *  - 503 {"reason": "ZIP_FAILED"}: building it failed a moment ago (see ZipExportJobs).
 *  - 204: nothing to zip.
 *
 * `?lang=en` only names the download ("Analyse-1-Exams"); the zip itself is the same in every language.
 *
 * Building is never done here: copying every file of a whole program out of storage takes
 * minutes, far longer than the proxies in front wait for a response (see ZipExportBuilder).
 */
final class DownloadZipController extends AbstractController
{
    public function __construct(
        private readonly MicroMapperInterface $microMapper,
        private readonly DocumentRepository $documentRepository,
        private readonly DocumentFileUrlGenerator $fileUrlGenerator,
        private readonly ZipExportBuilder $builder,
        private readonly ZipExportJobs $jobs,
        private readonly MessageBusInterface $bus,
    ) {}

    public function __invoke(ZipApi $zipApi, Request $request): Response
    {
        $programs = $this->mapEntities($zipApi->programs, Program::class);
        $modules = $this->mapEntities($zipApi->modules, Module::class);
        $courses = $this->mapEntities($zipApi->courses, Course::class);
        $documents = array_values(
            array_filter(
                $this->mapEntities($zipApi->documents, Document::class),
                fn (Document $document) => $this->isGranted(DocumentFileVoter::VIEW_FILE, $document),
            )
        );

        $categories = $this->mapEntities($zipApi->documentCategories, DocumentCategory::class);

        $plan = $this->builder->plan($programs, $modules, $courses, $documents, $categories);
        if (null === $plan) {
            return new Response('No content to zip', Response::HTTP_NO_CONTENT);
        }

        // A whole program: keep its zip ready from now on (ZipPrewarmListener).
        if (1 === \count($programs) && [] === $modules && [] === $courses && [] === $documents && [] === $categories) {
            $this->jobs->markProgramWanted((int) $programs[0]->getId());
        }

        if (!$this->builder->isBuilt($plan)) {
            if ($this->jobs->claim($plan->hash, ZipExportJobs::QUEUED)) {
                $this->bus->dispatch(
                    new BuildZipExport(
                        array_map(fn (Program $program) => (int) $program->getId(), $plan->programs),
                        array_map(fn (Module $module) => (int) $module->getId(), $plan->modules),
                        array_map(fn (Course $course) => (int) $course->getId(), $plan->courses),
                        array_map(fn (Document $document) => (int) $document->getId(), $plan->documents),
                        $plan->hash,
                        array_map(fn (DocumentCategory $category) => (int) $category->getId(), $plan->categories),
                    )
                );
            }

            // Checked again: with a synchronous transport (the tests) it was built just now.
            if (!$this->builder->isBuilt($plan)) {
                return $this->pending($plan);
            }
        }

        $response = new JsonResponse(
            [
            'url' => $this->fileUrlGenerator->generateForExport($plan->exportName(), $this->builder->downloadName($plan, $request->query->get('lang'))),
            ]
        );
        // Every response is a fresh credential; nothing may keep or share it.
        $response->headers->set('Cache-Control', 'no-store, private');

        // Counted like a single download: when the link is handed out.
        $this->documentRepository->incrementDownloadCount($plan->documentIds);

        return $response;
    }

    private function pending(ZipExportPlan $plan): JsonResponse
    {
        $job = $this->jobs->find($plan->hash);

        if (null !== $job && ZipExportJobs::FAILED === $job['status']) {
            $response = new JsonResponse(
                [
                'reason' => 'ZIP_FAILED',
                'detail' => 'The zip could not be made. Try again in a few minutes.',
                ],
                Response::HTTP_SERVICE_UNAVAILABLE,
            );
        } else {
            $response = new JsonResponse(
                [
                'status' => $job['status'] ?? ZipExportJobs::QUEUED,
                'done' => $job['done'] ?? 0,
                // Not known yet while it waits in the queue.
                'total' => ($job['total'] ?? 0) ?: $plan->fileCount,
                ],
                Response::HTTP_ACCEPTED,
            );
        }
        $response->headers->set('Cache-Control', 'no-store, private');

        return $response;
    }

    private function mapEntities(array $entities, string $class): array
    {
        return array_map(
            fn($entity) => $this->microMapper->map(
                $entity,
                $class,
                [
                    MicroMapperInterface::MAX_DEPTH => 0,
                ]
            ),
            $entities
        );
    }
}
