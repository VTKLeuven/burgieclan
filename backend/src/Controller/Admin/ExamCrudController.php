<?php

namespace App\Controller\Admin;

use App\Constants\AdminActionCsrf;
use App\Controller\Admin\Filter\EntityContainsFilter;
use App\Entity\CollabDocument;
use App\Entity\CollabDocumentRevision;
use App\Entity\Course;
use App\Entity\Exam;
use App\Entity\ExamImage;
use App\Entity\ExamQuestionComment;
use App\Entity\User;
use App\Repository\CollabDocumentRepository;
use App\Repository\CollabDocumentRevisionRepository;
use App\Repository\ExamImageRepository;
use App\Repository\ExamQuestionCommentRepository;
use App\Repository\UserRepository;
use App\Service\Collab\CollabDocumentStore;
use App\Service\Collab\CollabServerClient;
use App\Service\Collab\CollabServerException;
use App\Service\Exam\ExamImageStore;
use App\Service\Exam\ExamQuestionActivity;
use App\Utils\ExamContent;
use DateTimeImmutable;
use Doctrine\ORM\EntityManagerInterface;
use EasyCorp\Bundle\EasyAdminBundle\Attribute\AdminRoute;
use EasyCorp\Bundle\EasyAdminBundle\Config\Action;
use EasyCorp\Bundle\EasyAdminBundle\Config\Actions;
use EasyCorp\Bundle\EasyAdminBundle\Config\Crud;
use EasyCorp\Bundle\EasyAdminBundle\Config\Filters;
use EasyCorp\Bundle\EasyAdminBundle\Config\KeyValueStore;
use EasyCorp\Bundle\EasyAdminBundle\Context\AdminContext;
use EasyCorp\Bundle\EasyAdminBundle\Controller\AbstractCrudController;
use EasyCorp\Bundle\EasyAdminBundle\Dto\EntityDto;
use EasyCorp\Bundle\EasyAdminBundle\Field\AssociationField;
use EasyCorp\Bundle\EasyAdminBundle\Field\DateTimeField;
use EasyCorp\Bundle\EasyAdminBundle\Field\Field;
use EasyCorp\Bundle\EasyAdminBundle\Field\IdField;
use EasyCorp\Bundle\EasyAdminBundle\Field\IntegerField;
use EasyCorp\Bundle\EasyAdminBundle\Field\TextField;
use EasyCorp\Bundle\EasyAdminBundle\Router\AdminUrlGenerator;
use Symfony\Component\HttpFoundation\RedirectResponse;
use Symfony\Component\Security\Http\Attribute\IsGranted;

/**
 * Exam reconstructions for moderators: see who changed what, roll back, lock and reopen, and
 * remove comments on questions and uploaded images.
 *
 * Students start and edit reconstructions on the site; nothing here edits content directly. A
 * rollback goes through the collab server (CollabServerClient::restore) so everyone who has the
 * exam open gets it as a normal edit, and the version it replaces is kept first, so a rollback
 * can itself be rolled back.
 *
 * Locking and reopening only move `editableUntil`. Everyone who has the exam open is then
 * reconnected, which hands them a token for the new situation.
 *
 * The state-changing actions are POST-only and check a CSRF token (AdminActionCsrf). Their paths
 * have two segments so a GET is answered 405 instead of reaching the detail route
 * (/admin/exam/{entityId}) with "lock" as an id.
 */
#[IsGranted(User::ROLE_MODERATOR)]
class ExamCrudController extends AbstractCrudController
{
    public function __construct(
        private readonly CollabDocumentRepository $documents,
        private readonly CollabDocumentRevisionRepository $revisions,
        private readonly UserRepository $users,
        private readonly CollabDocumentStore $store,
        private readonly CollabServerClient $collab,
        private readonly AdminUrlGenerator $adminUrlGenerator,
        private readonly ExamQuestionCommentRepository $comments,
        private readonly ExamQuestionActivity $activity,
        private readonly ExamImageRepository $images,
        private readonly ExamImageStore $imageStore,
    ) {}

    public static function getEntityFqcn(): string
    {
        return Exam::class;
    }

    public function configureCrud(Crud $crud): Crud
    {
        return $crud
            ->setEntityLabelInSingular('Exam reconstruction')
            ->setEntityLabelInPlural('Exam reconstructions')
            ->setDefaultSort(['createdAt' => 'DESC'])
            ->setSearchFields(['academicYear', 'course.code', 'course.name'])
            ->overrideTemplate('crud/detail', 'admin/exam_detail.html.twig')
            ->showEntityActionsInlined();
    }

    public function configureActions(Actions $actions): Actions
    {
        $lock = Action::new('lock', 'Lock now')
            ->linkToCrudAction('lock')
            ->setTemplatePath('admin/approve_action.html.twig')
            ->addCssClass('btn btn-warning')
            ->setIcon('fa fa-lock')
            ->displayIf(static fn(Exam $exam): bool => $exam->isEditable())
            ->renderAsButton();

        $reopen = Action::new('reopen', 'Reopen for two weeks')
            ->linkToCrudAction('reopen')
            ->setTemplatePath('admin/approve_action.html.twig')
            ->addCssClass('btn btn-secondary')
            ->setIcon('fa fa-lock-open')
            ->displayIf(static fn(Exam $exam): bool => !$exam->isEditable())
            ->renderAsButton();

        $openOnSite = Action::new('openOnSite', 'Open on site')
            ->linkToUrl(fn(Exam $exam): string => $this->siteUrl($exam))
            ->setIcon('fa fa-arrow-up-right-from-square');

        return $actions
            ->add(Crud::PAGE_INDEX, Action::DETAIL)
            ->add(Crud::PAGE_DETAIL, $lock)
            ->add(Crud::PAGE_DETAIL, $reopen)
            ->add(Crud::PAGE_DETAIL, $openOnSite)
            // Students start reconstructions on the course page.
            ->disable(Action::NEW)
            ->setPermission(Action::DELETE, User::ROLE_ADMIN)
            ->setPermission(Action::BATCH_DELETE, User::ROLE_ADMIN);
    }

    public function configureFields(string $pageName): iterable
    {
        yield IdField::new('id')->hideOnForm();
        yield AssociationField::new('course')
            ->setDisabled()
            ->hideOnForm();
        yield TextField::new('academicYear')
            ->hideOnForm();
        yield TextField::new('period.value', 'Period')
            ->setSortable(false)
            ->hideOnForm();
        yield Field::new('editable', 'Status')
            ->formatValue(static fn($value): string => $value ? 'Open' : 'Locked')
            ->setSortable(false)
            ->hideOnForm();
        yield DateTimeField::new('editableUntil', 'Editable until')
            ->setHelp(
                'Everyone can edit until this moment; after it the reconstruction is read-only. '
                . 'People who have it open are reconnected when you save.'
            );
        yield IntegerField::new('id', 'Questions')
            ->formatValue(
                fn($value, Exam $exam): int => $this->documents->countQuestionsByName($exam->getDocumentName())
            )
            ->setSortable(false)
            ->onlyOnIndex();
        yield AssociationField::new('copiedFrom', 'Copied from')
            ->onlyOnDetail();
        yield AssociationField::new('creator', 'Started by')
            ->onlyOnDetail();
        yield DateTimeField::new('createdAt', 'Started at')
            ->hideOnForm();
    }

    public function configureFilters(Filters $filters): Filters
    {
        return $filters
            ->add(EntityContainsFilter::new('course', Course::class))
            ->add('academicYear')
            ->add('editableUntil')
            ->add('createdAt');
    }

    /**
     * Adds the questions as they are now and the revision history to the detail page.
     */
    public function configureResponseParameters(KeyValueStore $responseParameters): KeyValueStore
    {
        if (Crud::PAGE_DETAIL !== $responseParameters->get('pageName')) {
            return $responseParameters;
        }

        $entity = $responseParameters->get('entity');
        $exam = $entity instanceof EntityDto ? $entity->getInstance() : null;
        if (!$exam instanceof Exam) {
            return $responseParameters;
        }

        $document = $this->documents->findSummaryByName($exam->getDocumentName());
        $revisions = null === $document ? [] : $this->revisions->findSummariesForDocument($document['id']);
        $totalRevisions = null === $document ? 0 : $this->revisions->countForDocument($document['id']);
        $names = $this->contributorNames($document['pendingContributors'] ?? [], $revisions);

        $responseParameters->set(
            'exam_current',
            null === $document ? null : [
            'updatedAt' => $document['updatedAt'],
            'questions' => ExamContent::questionTexts($document['content']),
            'sittings' => ExamContent::sittings($document['fields']),
            'contributors' => $this->userNames($document['pendingContributors'], $names),
            ]
        );
        $responseParameters->set('exam_revisions_total', $totalRevisions);
        $responseParameters->set(
            'exam_revisions',
            array_map(
                fn(array $revision): array => [
                    'id' => $revision['id'],
                    'createdAt' => $revision['createdAt'],
                    'note' => $revision['note'],
                    'questions' => ExamContent::questionTexts($revision['content']),
                    'sittings' => ExamContent::sittings($revision['fields']),
                    'contributors' => $this->userNames($revision['contributors'], $names),
                    'restoreUrl' => $this->adminUrlGenerator
                        ->unsetAll()
                        ->setController(self::class)
                        ->setAction('restoreRevision')
                        ->setEntityId($exam->getId())
                        ->set('revisionId', $revision['id'])
                        ->generateUrl(),
                ],
                $revisions
            )
        );
        $responseParameters->set('exam_comments', $this->commentsByQuestion($exam));
        $referencedUuids = ExamContent::imageUuids($document['content'] ?? null);
        $referencedImages = array_flip($referencedUuids);
        $responseParameters->set(
            'exam_images',
            array_map(
                fn(ExamImage $image): array => $this->imageRow(
                    $exam,
                    $image,
                    isset($referencedImages[$image->getUuid()])
                ),
                $this->images->findForAdmin($exam, $referencedUuids)
            )
        );

        return $responseParameters;
    }

    public function updateEntity(EntityManagerInterface $entityManager, object $entityInstance): void
    {
        parent::updateEntity($entityManager, $entityInstance);

        assert($entityInstance instanceof Exam);
        $this->reconnectEveryone($entityInstance);
    }

    /**
     * Also drops everyone who has the exam open. Their browsers reconnect at once and are refused,
     * so the page stops accepting edits that could no longer be stored. Only once the delete is
     * committed: before that, the reconnect would still be handed a token.
     */
    public function deleteEntity(EntityManagerInterface $entityManager, object $entityInstance): void
    {
        assert($entityInstance instanceof Exam);
        // The id, and so the name, is gone from the entity once it is deleted.
        $documentName = $entityInstance->getDocumentName();

        parent::deleteEntity($entityManager, $entityInstance);

        try {
            $this->collab->disconnect($documentName);
        } catch (CollabServerException $exception) {
            $this->addFlash(
                'warning',
                'Deleted, but people who have it open are not told until they reload: ' . $exception->getMessage()
            );
        }
    }

    #[AdminRoute('/access/lock', name: 'lock', options: ['methods' => ['POST']])]
    public function lock(AdminContext $context, EntityManagerInterface $entityManager): RedirectResponse
    {
        $exam = $this->loadExam($context, $entityManager);
        if ($invalid = $this->assertCsrf($context, $exam)) {
            return $invalid;
        }

        $exam->setEditableUntil(new DateTimeImmutable());
        $entityManager->flush();
        $this->reconnectEveryone($exam);

        $this->addFlash('success', 'Locked. It is read-only for everyone now.');

        return $this->redirectToDetail($exam);
    }

    #[AdminRoute('/access/reopen', name: 'reopen', options: ['methods' => ['POST']])]
    public function reopen(AdminContext $context, EntityManagerInterface $entityManager): RedirectResponse
    {
        $exam = $this->loadExam($context, $entityManager);
        if ($invalid = $this->assertCsrf($context, $exam)) {
            return $invalid;
        }

        $exam->setEditableUntil((new DateTimeImmutable())->modify(Exam::EDITABLE_FOR));
        $entityManager->flush();
        $this->reconnectEveryone($exam);

        $this->addFlash(
            'success',
            sprintf(
                'Reopened. Everyone can edit it until %s.',
                $exam->getEditableUntil()->format('j M Y H:i')
            )
        );

        return $this->redirectToDetail($exam);
    }

    /**
     * Rolls the live document back to a revision. The current version is kept as a revision
     * first, so this can be undone the same way.
     */
    #[AdminRoute('/history/restore', name: 'restoreRevision', options: ['methods' => ['POST']])]
    public function restoreRevision(AdminContext $context, EntityManagerInterface $entityManager): RedirectResponse
    {
        $exam = $this->loadExam($context, $entityManager);
        if ($invalid = $this->assertCsrf($context, $exam)) {
            return $invalid;
        }

        $document = $this->documents->findOneByName($exam->getDocumentName());

        $revision = $this->revisions->find((int) $context->getRequest()->query->get('revisionId'));
        if (null === $document || null === $revision || $revision->getDocument() !== $document) {
            throw $this->createNotFoundException('This version does not belong to this exam.');
        }

        $moderator = $this->getUser();
        assert($moderator instanceof User);

        $note = mb_substr(
            sprintf(
                'Before %s restored the version of %s',
                $moderator->getFullName(),
                $revision->getCreatedAt()->format('j M Y H:i')
            ),
            0,
            255
        );
        $snapshot = $this->store->snapshot($document, $note);
        $entityManager->flush();

        try {
            $this->collab->restore($exam->getDocumentName(), $revision->getState());
        } catch (CollabServerException $exception) {
            if (null !== $snapshot) {
                $entityManager->refresh($document);
                $document->addPendingContributors($snapshot->getContributors());
                $entityManager->remove($snapshot);
                $entityManager->flush();
            }
            $this->addFlash('danger', 'Nothing was restored: ' . $exception->getMessage());

            return $this->redirectToDetail($exam);
        }

        $this->addFlash(
            'success',
            sprintf(
                'Restored the version of %s. Everyone who has it open sees it now.',
                $revision->getCreatedAt()->format('j M Y H:i')
            )
        );

        return $this->redirectToDetail($exam);
    }

    /**
     * Removes a comment on one of the exam's questions, e.g. one that is abusive or leaks
     * something. Everyone who has the exam open sees it disappear.
     */
    // Not ".../delete": EasyAdmin's own /{entityId}/delete would catch it, with "comments" as the id.
    #[AdminRoute('/comments/remove', name: 'deleteComment', options: ['methods' => ['POST']])]
    public function deleteComment(AdminContext $context, EntityManagerInterface $entityManager): RedirectResponse
    {
        $exam = $this->loadExam($context, $entityManager);
        if ($invalid = $this->assertCsrf($context, $exam)) {
            return $invalid;
        }

        $comment = $this->comments->find((int) $context->getRequest()->query->get('commentId'));
        if (null === $comment || $comment->getQuestion()->getExam()->getId() !== $exam->getId()) {
            throw $this->createNotFoundException('This comment does not belong to this exam.');
        }

        $uid = $comment->getQuestion()->getUid();
        $entityManager->remove($comment);
        $entityManager->flush();
        $this->activity->questionChanged((int) $exam->getId(), $uid);

        $this->addFlash('success', 'Comment deleted.');

        return $this->redirectToDetail($exam);
    }

    /**
     * Takes an uploaded image down, e.g. a photo of the exam sheet. Its file is deleted, and the
     * page, which only knows its UUID, shows a placeholder in its place. A page that already
     * shows it keeps doing so until it is reloaded.
     */
    // Not ".../delete": EasyAdmin's own /{entityId}/delete would catch it, with "images" as the id.
    #[AdminRoute('/images/remove', name: 'removeImage', options: ['methods' => ['POST']])]
    public function removeImage(AdminContext $context, EntityManagerInterface $entityManager): RedirectResponse
    {
        $exam = $this->loadExam($context, $entityManager);
        if ($invalid = $this->assertCsrf($context, $exam)) {
            return $invalid;
        }

        $image = $this->images->find((int) $context->getRequest()->query->get('imageId'));
        $stored = $this->documents->findContentAndFieldsByName($exam->getDocumentName());
        $referencedUuids = ExamContent::imageUuids($stored['content'] ?? null);
        $inChain = null !== $image && in_array($image->getExam(), $this->images->examChain($exam), true);
        $referencedSameCourse = null !== $image
            && $image->getExam()->getCourse()->getId() === $exam->getCourse()->getId()
            && in_array($image->getUuid(), $referencedUuids, true);
        if (null === $image || (!$inChain && !$referencedSameCourse)) {
            throw $this->createNotFoundException('This image does not belong to this exam.');
        }

        if (!$image->isRemoved()) {
            $this->imageStore->remove($image);
            $entityManager->flush();
        }
        $this->addFlash('success', 'Image removed.');

        return $this->redirectToDetail($exam);
    }

    /**
     * @return array<string, mixed>
     */
    private function imageRow(Exam $exam, ExamImage $image, bool $referenced): array
    {
        $uploader = $image->getUploader();

        $sourceExam = $image->getExam()->getId() !== $exam->getId()
            ? sprintf('%s %s', ucfirst($image->getExam()->getPeriod()->value), $image->getExam()->getAcademicYear())
            : null;

        return [
            // Removed images have no file left to link to.
            'url' => $image->isRemoved() ? null : $this->generateUrl('admin_exam_image', ['fileName' => $image->getFileName()]),
            'uploader' => null === $uploader
                ? '(deleted account)'
                : sprintf('%s (%s)', $uploader->getFullName(), $uploader->getUsername()),
            'createdAt' => $image->getCreatedAt(),
            'size' => $image->getSize(),
            'width' => $image->getWidth(),
            'height' => $image->getHeight(),
            'removed' => $image->isRemoved(),
            'referenced' => $referenced,
            'sourceExam' => $sourceExam,
            'removeUrl' => $this->adminUrlGenerator
                ->unsetAll()
                ->setController(self::class)
                ->setAction('removeImage')
                ->setEntityId($exam->getId())
                ->set('imageId', $image->getId())
                ->generateUrl(),
        ];
    }

    /**
     * The comments for the detail page, grouped by question, with their real authors.
     *
     * @return list<array{question: string, removed: bool, comments: list<array<string, mixed>>}>
     */
    private function commentsByQuestion(Exam $exam): array
    {
        $groups = [];
        foreach ($this->comments->findForExam($exam) as $comment) {
            $question = $comment->getQuestion();
            $key = (int) $question->getId();
            $text = $question->getText();
            $groups[$key] ??= [
                'question' => match (true) {
                    '' === $text => '(no text yet)',
                    mb_strlen($text) > 160 => mb_substr($text, 0, 159) . '…',
                    default => $text,
                },
                'removed' => $question->isRemoved(),
                'comments' => [],
            ];
            $groups[$key]['comments'][] = $this->commentRow($exam, $comment);
        }

        return array_values($groups);
    }

    /**
     * @return array<string, mixed>
     */
    private function commentRow(Exam $exam, ExamQuestionComment $comment): array
    {
        $author = $comment->getCreator();

        return [
            'author' => sprintf('%s (%s)', $author->getFullName(), $author->getUsername()),
            'anonymous' => $comment->isAnonymous(),
            'createdAt' => $comment->getCreatedAt(),
            'content' => $comment->getContent(),
            'deleteUrl' => $this->adminUrlGenerator
                ->unsetAll()
                ->setController(self::class)
                ->setAction('deleteComment')
                ->setEntityId($exam->getId())
                ->set('commentId', $comment->getId())
                ->generateUrl(),
        ];
    }

    private function reconnectEveryone(Exam $exam): void
    {
        try {
            $this->collab->disconnect($exam->getDocumentName());
        } catch (CollabServerException $exception) {
            $this->addFlash(
                'warning',
                'Saved, but people who have it open keep their current access until they reload: '
                . $exception->getMessage()
            );
        }
    }

    /**
     * Everyone who changed the exam in the versions shown, looked up in one query rather than one
     * per version.
     *
     * @param list<int>                                   $pendingContributors
     * @param list<array{contributors: list<int>, ...}>   $revisions
     *
     * @return array<int, string> "Full Name (username)" by user id
     */
    private function contributorNames(array $pendingContributors, array $revisions): array
    {
        $userIds = array_merge(
            $pendingContributors,
            ...array_map(
                static fn(array $revision): array => $revision['contributors'],
                $revisions
            )
        );
        if ([] === $userIds) {
            return [];
        }

        $names = [];
        foreach ($this->users->findBy(['id' => array_unique($userIds)]) as $user) {
            $names[(int) $user->getId()] = sprintf('%s (%s)', $user->getFullName(), $user->getUsername());
        }

        return $names;
    }

    /**
     * @param int[]              $userIds
     * @param array<int, string> $names   from contributorNames()
     *
     * @return list<string>
     */
    private function userNames(array $userIds, array $names): array
    {
        $found = [];
        $hasDeleted = false;
        foreach (array_unique($userIds) as $id) {
            if (isset($names[$id])) {
                $found[] = $names[$id];
            } else {
                $hasDeleted = true;
            }
        }
        sort($found);
        if ($hasDeleted) {
            $found[] = '(deleted account)';
        }

        return $found;
    }

    private function siteUrl(Exam $exam): string
    {
        return sprintf(
            '%s/course/%d/exams/%d',
            rtrim((string) $this->getParameter('app.frontend_url'), '/'),
            $exam->getCourse()->getId(),
            $exam->getId()
        );
    }

    /**
     * Refuses a POST that did not come from a button on this admin. Returns the redirect to send
     * back instead, like the other ways an action can fail here, or null when the token is good.
     */
    private function assertCsrf(AdminContext $context, Exam $exam): ?RedirectResponse
    {
        $token = (string) $context->getRequest()->request->get('_token');
        if ($this->isCsrfTokenValid(AdminActionCsrf::INTENTION, $token)) {
            return null;
        }

        $this->addFlash('danger', 'Invalid CSRF token, nothing was changed.');

        return $this->redirectToDetail($exam);
    }

    /**
     * In EasyAdmin 4.26+ the entity is not in the context when POSTing to a custom action.
     * @see FaqQuestionCrudController::loadQuestion()
     */
    private function loadExam(AdminContext $context, EntityManagerInterface $entityManager): Exam
    {
        $entityId = $context->getRequest()->query->get('entityId');
        $exam = is_string($entityId) && 1 === preg_match('/^[1-9]\d{0,8}$/', $entityId)
            ? $entityManager->getRepository(Exam::class)->find((int) $entityId)
            : null;
        if (!$exam instanceof Exam) {
            throw $this->createNotFoundException('Exam reconstruction not found.');
        }

        return $exam;
    }

    private function redirectToDetail(Exam $exam): RedirectResponse
    {
        return $this->redirect(
            $this->adminUrlGenerator
                ->unsetAll()
                ->setController(self::class)
                ->setAction(Crud::PAGE_DETAIL)
                ->setEntityId($exam->getId())
                ->generateUrl()
        );
    }
}
