<?php

namespace App\Controller\Api;

use App\Entity\CollabDocument;
use App\Entity\User;
use App\Repository\ExamRepository;
use App\Security\Voter\CollabDocumentVoter;
use App\Service\Collab\CollabDisplayName;
use App\Service\Collab\CollabTokenIssuer;
use DateTimeInterface;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\IsGranted;

/**
 * Hands out the token a browser needs to open a live document on the collab server.
 *
 * Body: {"document": "<name>", "anonymous"?: bool}. Answers {"token", "mode", "expiresAt"}, where
 * mode is "edit" or "view". The frontend calls this again on every websocket (re)connect.
 *
 * The name in the token is the one on the user's cursor: their full name, or in an exam
 * reconstruction a per-exam pseudonym when `anonymous` is true (or when omitted and their account
 * is anonymous by default; see CollabDisplayName).
 */
#[IsGranted(User::ROLE_USER)]
class CollabTokenController extends AbstractController
{
    #[Route('/api/collab/token', name: 'api_collab_token', methods: ['POST'])]
    public function __invoke(
        Request $request,
        CollabTokenIssuer $issuer,
        CollabDisplayName $displayName,
        ExamRepository $exams,
    ): JsonResponse {
        $payload = json_decode($request->getContent(), true);
        $document = is_array($payload) ? ($payload['document'] ?? null) : null;

        if (!is_string($document) || !CollabDocument::isValidName($document)) {
            return new JsonResponse(
                ['detail' => 'Expected {"document": "<name>"} with a valid document name.'],
                Response::HTTP_BAD_REQUEST
            );
        }

        $anonymous = null;
        if (array_key_exists('anonymous', $payload) && null !== $payload['anonymous']) {
            if (!is_bool($payload['anonymous'])) {
                return new JsonResponse(
                    ['detail' => 'Expected "anonymous" to be a boolean.'],
                    Response::HTTP_BAD_REQUEST
                );
            }
            $anonymous = $payload['anonymous'];
        }

        if ($this->isGranted(CollabDocumentVoter::EDIT, $document)) {
            $mode = CollabTokenIssuer::MODE_EDIT;
        } elseif ($this->isGranted(CollabDocumentVoter::VIEW, $document)) {
            $mode = CollabTokenIssuer::MODE_VIEW;
        } else {
            throw $this->createAccessDeniedException();
        }

        if (!$issuer->isConfigured()) {
            return new JsonResponse(
                ['detail' => 'Live editing is not available right now.'],
                Response::HTTP_SERVICE_UNAVAILABLE
            );
        }

        $user = $this->getUser();
        assert($user instanceof User);

        $issued = $issuer->issue(
            $user,
            $document,
            $mode,
            $displayName->for($user, $document, $anonymous),
            $exams->findByDocumentName($document)?->getEditableUntil()
        );

        $body = [
            'token' => $issued['token'],
            'mode' => $mode,
            'expiresAt' => $issued['expiresAt']->format(DateTimeInterface::ATOM),
        ];

        return new JsonResponse($body);
    }
}
