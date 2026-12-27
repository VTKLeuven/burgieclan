<?php

namespace App\Controller\Admin;

use App\Constants\AdminActionCsrf;
use App\Constants\DocumentAnalysisDisposition;
use App\Constants\DocumentOerRiskLevel;
use App\Constants\DocumentOerStatus;
use App\Constants\Feature;
use App\Controller\Admin\Filter\EntityContainsFilter;
use App\Controller\Admin\Filter\OutdatedFlagsFilter;
use App\Entity\Course;
use App\Entity\Document;
use App\Entity\DocumentAnalysis;
use App\Entity\DocumentCategory;
use App\Entity\Tag;
use App\Entity\User;
use App\Message\ScreenDocumentForOer;
use App\Repository\DocumentAnalysisRepository;
use App\Repository\DocumentOutdatedFlagRepository;
use App\Service\DocumentAnalysis\KennyConfig;
use App\Service\Feature\FeatureFlags;
use App\Service\Toledo\ToledoDocumentMover;
use DateTimeImmutable;
use Doctrine\ORM\EntityManagerInterface;
use EasyCorp\Bundle\EasyAdminBundle\Attribute\AdminRoute;
use EasyCorp\Bundle\EasyAdminBundle\Config\Action;
use EasyCorp\Bundle\EasyAdminBundle\Config\Actions;
use EasyCorp\Bundle\EasyAdminBundle\Config\Crud;
use EasyCorp\Bundle\EasyAdminBundle\Config\Filters;
use EasyCorp\Bundle\EasyAdminBundle\Context\AdminContext;
use EasyCorp\Bundle\EasyAdminBundle\Controller\AbstractCrudController;
use EasyCorp\Bundle\EasyAdminBundle\Dto\BatchActionDto;
use EasyCorp\Bundle\EasyAdminBundle\Field\ArrayField;
use EasyCorp\Bundle\EasyAdminBundle\Field\AssociationField;
use EasyCorp\Bundle\EasyAdminBundle\Field\BooleanField;
use EasyCorp\Bundle\EasyAdminBundle\Field\ChoiceField;
use EasyCorp\Bundle\EasyAdminBundle\Field\DateTimeField;
use EasyCorp\Bundle\EasyAdminBundle\Field\IntegerField;
use EasyCorp\Bundle\EasyAdminBundle\Field\TextField;
use EasyCorp\Bundle\EasyAdminBundle\Filter\ChoiceFilter;
use EasyCorp\Bundle\EasyAdminBundle\Router\AdminUrlGenerator;
use EasyCorp\Bundle\EasyAdminBundle\Router\AdminUrlGeneratorInterface;
use Symfony\Component\HttpFoundation\RedirectResponse;
use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;
use Symfony\Component\Messenger\MessageBusInterface;
use Symfony\Component\PropertyAccess\PropertyPath;
use Symfony\Component\Security\Http\Attribute\IsGranted;
use Vich\UploaderBundle\Form\Type\VichFileType;

#[IsGranted(User::ROLE_MODERATOR)]
class DocumentCrudController extends AbstractCrudController
{
    public static function getEntityFqcn(): string
    {
        return Document::class;
    }

    public function configureCrud(Crud $crud): Crud
    {
        // Inherited by DocumentPendingCrudController, so both the regular and the
        // pending document edit pages get the inline preview panel.
        return $crud
            ->overrideTemplate('crud/edit', 'admin/document_edit_with_preview.html.twig');
    }

    public function configureActions(Actions $actions): Actions
    {
        // Not on DocumentPendingCrudController, which inherits this: a document under review
        // cannot be flagged.
        if (self::class !== static::class) {
            return parent::configureActions($actions)->addBatchAction(self::moveToToledoAction());
        }

        $showFlags = Action::new('showOutdatedFlags', 'Show outdated flags')
            ->linkToUrl(fn(Document $document): string => $this->outdatedFlagsUrl($document))
            ->setIcon('fa fa-flag')
            ->displayIf(static fn(Document $document): bool => $document->getOutdatedFlagCount() > 0);

        $clearFlags = Action::new('clearOutdatedFlags', 'Clear outdated flags')
            ->linkToCrudAction('clearOutdatedFlags')
            ->setTemplatePath('admin/post_form_action.html.twig')
            ->addCssClass('btn btn-secondary')
            ->setIcon('fa fa-flag-checkered')
            ->displayIf(static fn(Document $document): bool => $document->getOutdatedFlagCount() > 0)
            ->renderAsForm();

        return parent::configureActions($actions)
            ->add(Crud::PAGE_INDEX, $showFlags)
            ->add(Crud::PAGE_EDIT, $showFlags)
            ->add(Crud::PAGE_EDIT, $clearFlags)
            ->addBatchAction(self::moveToToledoAction());
    }

    private static function moveToToledoAction(): Action
    {
        return Action::new('batchMoveToToledo', 'Move to Toledo')
            ->linkToCrudAction('batchMoveToToledo')
            ->addCssClass('btn btn-secondary')
            ->setIcon('fa-solid fa-right-left');
    }

    /**
     * Moves the selected documents to the temporary Toledo tab, from the documents and the pending
     * documents alike. They leave the regular site, see ToledoDocumentMover.
     */
    #[AdminRoute('/batch-move-to-toledo', name: 'batch_move_to_toledo', options: ['methods' => ['POST']])]
    public function batchMoveToToledo(
        AdminContext $adminContext,
        BatchActionDto $batchActionDto,
        EntityManagerInterface $entityManager,
        ToledoDocumentMover $mover,
        FeatureFlags $features,
        AdminUrlGenerator $adminUrlGenerator,
    ): RedirectResponse {
        $index = $this->listUrl($adminContext, $adminUrlGenerator);
        $csrfTokenId = 'ea-batch-action-' . $batchActionDto->getName() . '-' . $batchActionDto->getEntityFqcn();
        if (!$this->isCsrfTokenValid($csrfTokenId, $batchActionDto->getCsrfToken())) {
            $this->addFlash('danger', 'Invalid CSRF token, nothing was moved.');

            return $this->redirect($index);
        }
        if ($batchActionDto->getEntityFqcn() !== $adminContext->getEntity()->getFqcn()) {
            throw new BadRequestHttpException();
        }

        $this->moveToToledo(
            $entityManager->getRepository(Document::class)->findBy(['id' => $batchActionDto->getEntityIds()]),
            $mover,
            $features
        );

        return $this->redirect($index);
    }

    /**
     * The list as it was filtered, to go on with the next documents. Only the path and query of the
     * Referer are used, so a forged one cannot lead off the admin.
     */
    protected function listUrl(AdminContext $adminContext, AdminUrlGenerator $adminUrlGenerator): string
    {
        $referer = parse_url((string) $adminContext->getRequest()->headers->get('referer'));

        return is_array($referer) && 1 === preg_match('#^/admin/document(-pending)?$#', $referer['path'] ?? '')
            ? $referer['path'] . (isset($referer['query']) ? '?' . $referer['query'] : '')
            : $adminUrlGenerator->unsetAll()->setController(static::class)->setAction(Crud::PAGE_INDEX)->generateUrl();
    }

    /**
     * @param Document[] $documents
     */
    protected function moveToToledo(array $documents, ToledoDocumentMover $mover, FeatureFlags $features): void
    {
        $result = $mover->move($documents);
        if ($result['moved'] > 0) {
            $this->addFlash('success', sprintf('%d document(s) moved to Toledo.', $result['moved']));
            if (!$features->isEnabled(Feature::TOLEDO)) {
                $this->addFlash('warning', 'The Toledo tab is switched off, so students cannot see them yet (Features).');
            }
        }
        if ([] !== $result['failed']) {
            $this->addFlash(
                'warning',
                sprintf(
                    'Not moved, because the file is missing or shared with another document: %s.',
                    implode(', ', array_map(htmlspecialchars(...), $result['failed']))
                )
            );
        }
    }

    /**
     * Takes every outdated flag off a document, e.g. after checking it is still current. Replacing
     * the file does the same on its own (DocumentFileReplacedListener).
     *
     * POST only, with the admin CSRF token. Two segments, so a GET is not taken for an entity id.
     */
    #[AdminRoute('/outdated-flags/clear', name: 'clearOutdatedFlags', options: ['methods' => ['POST']])]
    public function clearOutdatedFlags(
        AdminContext $context,
        EntityManagerInterface $entityManager,
        DocumentOutdatedFlagRepository $flags,
        AdminUrlGenerator $adminUrlGenerator,
    ): RedirectResponse {
        $entityId = $context->getRequest()->query->get('entityId');
        $document = $entityId ? $entityManager->getRepository(Document::class)->find($entityId) : null;
        if (!$document instanceof Document) {
            $this->addFlash('danger', 'That document no longer exists.');

            return $this->redirect(
                $adminUrlGenerator->setController(self::class)->setAction(Crud::PAGE_INDEX)->generateUrl()
            );
        }

        $editUrl = $adminUrlGenerator
            ->setController(self::class)
            ->setAction(Crud::PAGE_EDIT)
            ->setEntityId($document->getId())
            ->generateUrl();

        $token = (string) $context->getRequest()->request->get('_token');
        if (!$this->isCsrfTokenValid(AdminActionCsrf::INTENTION, $token)) {
            $this->addFlash('danger', 'Invalid CSRF token, nothing was changed.');

            return $this->redirect($editUrl);
        }

        $cleared = $flags->clearForDocument($document);
        $this->addFlash('success', sprintf('Cleared %d outdated flag(s).', $cleared));

        return $this->redirect($editUrl);
    }

    /**
     * Queues a fresh Kenny OER screening + description + embedding pass for this document.
     * Inherited by DocumentPendingCrudController; works even if automatic screening is off.
     */
    #[AdminRoute('/oer/rescreen', name: 'rescreenOer', options: ['methods' => ['POST']])]
    public function rescreenOer(
        AdminContext $context,
        EntityManagerInterface $entityManager,
        KennyConfig $kennyConfig,
        MessageBusInterface $bus,
        AdminUrlGenerator $adminUrlGenerator,
    ): RedirectResponse {
        $entityId = $context->getRequest()->query->get('entityId');
        $document = $entityId ? $entityManager->getRepository(Document::class)->find($entityId) : null;
        if (!$document instanceof Document) {
            $this->addFlash('danger', 'That document no longer exists.');

            return $this->redirect(
                $adminUrlGenerator->setController(static::class)->setAction(Crud::PAGE_INDEX)->generateUrl()
            );
        }

        $editUrl = $adminUrlGenerator
            ->setController(static::class)
            ->setAction(Crud::PAGE_EDIT)
            ->setEntityId($document->getId())
            ->generateUrl();

        $token = (string) $context->getRequest()->request->get('_token');
        if (!$this->isCsrfTokenValid(AdminActionCsrf::INTENTION, $token)) {
            $this->addFlash('danger', 'Invalid CSRF token, nothing was queued.');

            return $this->redirect($editUrl);
        }

        if (!$kennyConfig->isConfigured()) {
            $this->addFlash('warning', 'Kenny (AI_API_URL) is not configured.');

            return $this->redirect($editUrl);
        }

        $fileName = $document->getFileName();
        if (null === $fileName || '' === trim($fileName)) {
            $this->addFlash('warning', 'This document has no uploaded file to screen.');

            return $this->redirect($editUrl);
        }

        $document->setOerStatus(DocumentOerStatus::PENDING->value);
        $document->setOerRiskLevel(DocumentOerRiskLevel::NONE->value);
        $entityManager->flush();

        $bus->dispatch(new ScreenDocumentForOer((int) $document->getId(), $fileName, true));
        $this->addFlash('success', 'Queued for Kenny OER screening & AI analysis.');

        return $this->redirect($editUrl);
    }

    /**
     * Records a human moderator's disposition (dismissed / confirmed) on a Kenny OER flag.
     * Strictly advisory: never deletes the document or blocks manual approval.
     */
    #[AdminRoute('/oer/review', name: 'reviewOer', options: ['methods' => ['POST']])]
    public function reviewOer(
        AdminContext $context,
        EntityManagerInterface $entityManager,
        DocumentAnalysisRepository $analyses,
        AdminUrlGenerator $adminUrlGenerator,
    ): RedirectResponse {
        $entityId = $context->getRequest()->query->get('entityId');
        $document = $entityId ? $entityManager->getRepository(Document::class)->find($entityId) : null;
        if (!$document instanceof Document) {
            $this->addFlash('danger', 'That document no longer exists.');

            return $this->redirect(
                $adminUrlGenerator->setController(static::class)->setAction(Crud::PAGE_INDEX)->generateUrl()
            );
        }

        $editUrl = $adminUrlGenerator
            ->setController(static::class)
            ->setAction(Crud::PAGE_EDIT)
            ->setEntityId($document->getId())
            ->generateUrl();

        $request = $context->getRequest();
        $token = (string) $request->request->get('_token');
        if (!$this->isCsrfTokenValid(AdminActionCsrf::INTENTION, $token)) {
            $this->addFlash('danger', 'Invalid CSRF token, nothing was saved.');

            return $this->redirect($editUrl);
        }

        $disposition = DocumentAnalysisDisposition::tryFrom((string) $request->request->get('disposition'));
        if (null === $disposition) {
            $this->addFlash('danger', 'Invalid review disposition.');

            return $this->redirect($editUrl);
        }

        $analysisId = $request->request->getInt('analysis_id');
        $analysis = $analysisId > 0
            ? $analyses->find($analysisId)
            : $analyses->findLatestForDocument($document);

        if (!$analysis instanceof DocumentAnalysis || $analysis->getDocument()->getId() !== $document->getId()) {
            $this->addFlash('warning', 'No matching Kenny analysis found for this document.');

            return $this->redirect($editUrl);
        }

        $moderator = $this->getUser();
        $analysis
            ->setModeratorDisposition($disposition)
            ->setReviewedBy($moderator instanceof User ? $moderator : null)
            ->setReviewedAt(new DateTimeImmutable('now'))
            ->setModeratorNote((string) $request->request->get('moderator_note', ''));

        $entityManager->flush();

        $this->addFlash('success', sprintf('Saved OER review: %s.', $disposition->label()));

        return $this->redirect($editUrl);
    }

    private function outdatedFlagsUrl(Document $document): string
    {
        return $this->container->get(AdminUrlGeneratorInterface::class)
            ->unsetAll()
            ->setController(DocumentOutdatedFlagCrudController::class)
            ->setAction(Crud::PAGE_INDEX)
            ->set('filters', ['document' => ['comparison' => '=', 'value' => $document->getId()]])
            ->generateUrl();
    }

    public function createEntity(string $entityFqcn): Document
    {
        $user = $this->getUser();
        assert($user instanceof User);
        $document = new Document($user);
        $document->setUnderReview(false); // Default is false
        $document->setAnonymous(true); // Default is true
        return $document;
    }

    public function configureFields(string $pageName): iterable
    {
        yield TextField::new('name');
        yield DateTimeField::new('createdAt')
            ->hideOnForm();
        yield DateTimeField::new('updatedAt')
            ->hideOnForm();
        yield AssociationField::new('course')
            ->autocomplete();
        yield AssociationField::new('category')
            ->autocomplete();
        $instance = $this->getContext()->getEntity()->getInstance();
        $firstYear = $instance ? $instance->getYear() : null;
        yield ChoiceField::new('year')
            ->setChoices(Document::getAcademicYearChoices(amountOfYears: 50, firstYear: $firstYear))
            ->setLabel('Academic Year')
            ->onlyOnForms();
        yield TextField::new('year')
            ->setLabel('Academic Year')
            ->hideOnForm();
        yield TextField::new('author', 'Original author')
            ->setHelp(
                'Only set on files migrated from the old archive: the person who '
                . 'originally wrote them. Those were all uploaded by one archive account, '
                . 'so the uploader says nothing useful and this is the real credit. '
                . 'Leave it empty for anything uploaded through the site - there the '
                . 'uploader is the author, and the site never asks for this field.'
            )
            ->hideOnIndex();
        yield AssociationField::new('tags')
            ->autocomplete()
            ->hideOnIndex()
            ->setFormTypeOption('by_reference', false);
        $courseParts = $instance instanceof Document && $instance->getId() !== null
            ? $instance->getCourse()->getParts()
            : [];
        $partsHelp = $courseParts !== []
            ? sprintf(
                'Valid parts for this course: %s. Leave empty if not tagged to specific parts.',
                implode(', ', $courseParts)
            )
            : 'Optional course parts from the course. Leave empty if not tagged to specific parts.';
        yield ArrayField::new('parts')
            ->hideOnIndex()
            ->setHelp($partsHelp);
        yield BooleanField::new('under_review')
            ->setLabel('Under review')
            ->renderAsSwitch(false);
        yield BooleanField::new('anonymous')
            ->setLabel('Anonymous')
            ->renderAsSwitch(false);
        yield TextField::new('file')
            ->setFormType(VichFileType::class)
            ->setFormTypeOptions(
                [
                    // Not `true`: in Vich that means "label the link with the mapping's
                    // originalName", and this mapping has no originalName property, so the
                    // anchor came out empty - a zero-width, invisible link. The stored name
                    // is the one thing we always have.
                    'download_label' => new PropertyPath('file_name'),
                    // Vich would otherwise build /files/download/..., which sits behind the
                    // stateless JWT firewall and answers 401 to a session-authenticated
                    // moderator. admin_document_preview is the same file under /admin.
                    'download_uri' => fn(Document $document): ?string => null === $document->getFileName()
                        ? null
                        : $this->generateUrl(
                            'admin_document_preview',
                            ['filename' => $document->getFileName()]
                        ),
                    'allow_delete' => false,
                ]
            )
            ->hideOnIndex();
        // A count; the site shows a red flag from DocumentOutdatedFlag::THRESHOLD on.
        yield AssociationField::new('outdatedFlags', 'Outdated flags')
            ->onlyOnIndex();
        yield TextField::new('oer_status', 'OER')
            ->setTemplatePath('admin/field/oer_status.html.twig')
            ->onlyOnIndex();
        yield TextField::new('file_name', 'File Name')
            ->onlyOnIndex();
        // Raised only by downloads (DocumentRepository::incrementDownloadCount), never by hand.
        yield IntegerField::new('download_count', 'Downloads')
            ->hideOnForm();
        yield TextField::new('file_name', 'Preview')
            ->setTemplatePath('admin/field/file_preview_toggle.html.twig')
            ->onlyOnIndex();
    }

    public function configureFilters(Filters $filters): Filters
    {
        return $filters
            ->add('name')
            ->add('year')
            ->add('createdAt')
            ->add(EntityContainsFilter::new('course', Course::class))
            ->add(EntityContainsFilter::new('category', DocumentCategory::class))
            ->add(EntityContainsFilter::new('tags', Tag::class))
            ->add('under_review')
            ->add('anonymous')
            ->add(ChoiceFilter::new('oer_status', 'OER status')->setChoices(DocumentOerStatus::choices()))
            ->add(ChoiceFilter::new('oer_risk_level', 'OER risk')->setChoices(DocumentOerRiskLevel::choices()))
            ->add(OutdatedFlagsFilter::new());
    }
}
