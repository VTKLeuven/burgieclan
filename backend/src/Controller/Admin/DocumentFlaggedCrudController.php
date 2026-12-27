<?php

namespace App\Controller\Admin;

use App\Constants\AdminActionCsrf;
use App\Constants\DocumentAnalysisDisposition;
use App\Constants\DocumentOerRiskLevel;
use App\Constants\DocumentOerStatus;
use App\Entity\Document;
use App\Entity\DocumentAnalysis;
use App\Entity\User;
use App\Message\ScreenDocumentForOer;
use App\Repository\DocumentAnalysisRepository;
use App\Repository\DocumentRepository;
use App\Service\DocumentAnalysis\KennyConfig;
use DateTimeImmutable;
use Doctrine\ORM\EntityManagerInterface;
use Doctrine\ORM\QueryBuilder;
use EasyCorp\Bundle\EasyAdminBundle\Attribute\AdminRoute;
use EasyCorp\Bundle\EasyAdminBundle\Collection\FieldCollection;
use EasyCorp\Bundle\EasyAdminBundle\Collection\FilterCollection;
use EasyCorp\Bundle\EasyAdminBundle\Config\Action;
use EasyCorp\Bundle\EasyAdminBundle\Config\Actions;
use EasyCorp\Bundle\EasyAdminBundle\Config\Crud;
use EasyCorp\Bundle\EasyAdminBundle\Context\AdminContext;
use EasyCorp\Bundle\EasyAdminBundle\Dto\EntityDto;
use EasyCorp\Bundle\EasyAdminBundle\Dto\SearchDto;
use EasyCorp\Bundle\EasyAdminBundle\Field\AssociationField;
use EasyCorp\Bundle\EasyAdminBundle\Field\IntegerField;
use EasyCorp\Bundle\EasyAdminBundle\Field\TextField;
use EasyCorp\Bundle\EasyAdminBundle\Router\AdminUrlGenerator;
use Symfony\Component\HttpFoundation\RedirectResponse;
use Symfony\Component\Messenger\MessageBusInterface;
use Symfony\Component\Security\Http\Attribute\IsGranted;

/**
 * "Flagged files": documents that are online and may not belong there, because Kenny flagged them
 * or their title is that of a textbook (DocumentRepository::onlyFlaggedOnline()). The one place in
 * the admin for this; a document leaves it when a moderator allows it or takes it offline.
 */
#[IsGranted(User::ROLE_MODERATOR)]
class DocumentFlaggedCrudController extends DocumentCrudController
{
    public static function getEntityFqcn(): string
    {
        return Document::class;
    }

    public function configureCrud(Crud $crud): Crud
    {
        return parent::configureCrud($crud)
            ->setPageTitle(Crud::PAGE_INDEX, 'Flagged files')
            ->setHelp(Crud::PAGE_INDEX, 'Files that are online and may not belong there. "Allow" keeps a file, "Take offline" hides it.')
            ->overrideTemplate('crud/edit', 'admin/document_flagged_edit.html.twig')
            ->showEntityActionsInlined();
    }

    public function configureActions(Actions $actions): Actions
    {
        $isListed = static fn(Document $document): bool => !$document->isUnderReview()
            && DocumentOerStatus::DISMISSED->value !== $document->getOerStatus();
        $allow = static fn(): Action => Action::new('allow', 'Allow')
            ->linkToCrudAction('allow')
            ->setIcon('fa-solid fa-check')
            ->addCssClass('btn btn-secondary')
            ->displayIf($isListed);
        $takeOffline = static fn(): Action => Action::new('takeOffline', 'Take offline')
            ->linkToCrudAction('takeOffline')
            ->setIcon('fa-solid fa-eye-slash')
            ->addCssClass('btn btn-danger')
            ->displayIf($isListed);

        return parent::configureActions($actions)
            ->add(Crud::PAGE_INDEX, $allow()->setTemplatePath('admin/approve_action.html.twig')->renderAsButton())
            ->add(Crud::PAGE_INDEX, $takeOffline()->setTemplatePath('admin/approve_action.html.twig')->renderAsButton())
            ->add(Crud::PAGE_EDIT, $allow()->setTemplatePath('admin/post_form_action.html.twig')->renderAsForm())
            ->add(Crud::PAGE_EDIT, $takeOffline()->setTemplatePath('admin/post_form_action.html.twig')->renderAsForm())
            ->update(Crud::PAGE_INDEX, Action::EDIT, static fn(Action $action): Action => $action->setLabel('Open'))
            ->disable(Action::NEW, Action::DELETE, Action::BATCH_DELETE, 'batchMoveToToledo');
    }

    public function createIndexQueryBuilder(
        SearchDto $searchDto,
        EntityDto $entityDto,
        FieldCollection $fields,
        FilterCollection $filters
    ): QueryBuilder {
        $queryBuilder = DocumentRepository::onlyFlaggedOnline(
            parent::createIndexQueryBuilder($searchDto, $entityDto, $fields, $filters),
            'entity',
        );

        // The worst and most downloaded first, unless the moderator clicked a column to sort by.
        if ([] === $searchDto->getCustomSort()) {
            $queryBuilder
                ->addSelect(
                    'CASE WHEN entity.oer_risk_level = :high THEN 0'
                    . ' WHEN entity.oer_risk_level = :low THEN 2 ELSE 1 END AS HIDDEN risk_order'
                )
                ->setParameter('high', DocumentOerRiskLevel::HIGH->value)
                ->setParameter('low', DocumentOerRiskLevel::LOW->value)
                ->orderBy('risk_order', 'ASC')
                ->addOrderBy('entity.download_count', 'DESC')
                ->addOrderBy('entity.id', 'DESC');
        }

        return $queryBuilder;
    }

    public function configureFields(string $pageName): iterable
    {
        if (Crud::PAGE_INDEX !== $pageName) {
            yield from parent::configureFields($pageName);

            return;
        }

        yield TextField::new('name');
        yield TextField::new('oer_status', 'Why')
            ->setTemplatePath('admin/field/flagged_reason.html.twig')
            ->setSortable(false);
        yield AssociationField::new('course');
        yield IntegerField::new('download_count', 'Downloads');
        yield TextField::new('file_name', 'Preview')
            ->setTemplatePath('admin/field/file_preview_toggle.html.twig')
            ->setSortable(false);
    }

    /** Keeps a file online and takes it off this list. */
    #[AdminRoute('/oer/allow', name: 'allow', options: ['methods' => ['POST']])]
    public function allow(
        AdminContext $context,
        EntityManagerInterface $entityManager,
        DocumentAnalysisRepository $analyses,
        DocumentRepository $documents,
        AdminUrlGenerator $adminUrlGenerator,
    ): RedirectResponse {
        $files = $this->documentsWithSameFile($context, $documents);
        foreach ($files as $document) {
            $analysis = $analyses->findLatestForDocument($document);
            if (DocumentOerStatus::FLAGGED === $analysis?->getStatus()) {
                $this->decide($analysis, DocumentAnalysisDisposition::DISMISSED);
            }
        }
        $entityManager->flush();
        foreach ($files as $document) {
            $documents->updateOerState((int) $document->getId(), (string) $document->getFileName(), DocumentOerStatus::DISMISSED);
        }
        if ([] !== $files) {
            $this->addFlash('success', sprintf('Allowed%s.', self::alsoOthers($files)));
        }

        return $this->redirect($this->listUrl($context, $adminUrlGenerator));
    }

    /**
     * Puts a document back under review: only moderators and its uploader still get to it, nothing
     * is deleted, and approving it brings it back. If Kenny flagged it, this confirms the flag.
     */
    #[AdminRoute('/oer/take-offline', name: 'takeOffline', options: ['methods' => ['POST']])]
    public function takeOffline(
        AdminContext $context,
        EntityManagerInterface $entityManager,
        DocumentAnalysisRepository $analyses,
        DocumentRepository $documents,
        AdminUrlGenerator $adminUrlGenerator,
    ): RedirectResponse {
        $files = $this->documentsWithSameFile($context, $documents);
        foreach ($files as $document) {
            $document->setUnderReview(true);
            $analysis = $analyses->findLatestForDocument($document);
            if (DocumentOerStatus::FLAGGED === $analysis?->getStatus()) {
                $this->decide($analysis, DocumentAnalysisDisposition::CONFIRMED);
            }
        }
        $entityManager->flush();
        if ([] !== $files) {
            $this->addFlash(
                'success',
                sprintf(
                    'Taken offline%s. Under Pending Documents you can delete it, or approve it to put it back.',
                    self::alsoOthers($files),
                )
            );
        }

        return $this->redirect($this->listUrl($context, $adminUrlGenerator));
    }

    /**
     * Queues a fresh Kenny OER screening + description + embedding pass for this document.
     * Works even if automatic screening is off.
     */
    #[AdminRoute('/oer/rescreen', name: 'rescreenOer', options: ['methods' => ['POST']])]
    public function rescreenOer(
        AdminContext $context,
        EntityManagerInterface $entityManager,
        DocumentRepository $documents,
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

        $documents->updateOerState((int) $document->getId(), $fileName, DocumentOerStatus::PENDING);
        $bus->dispatch(new ScreenDocumentForOer((int) $document->getId(), $fileName, true));
        $this->addFlash('success', 'Queued for Kenny OER screening & AI analysis.');

        return $this->redirect($editUrl);
    }

    private function decide(DocumentAnalysis $analysis, DocumentAnalysisDisposition $disposition): void
    {
        $moderator = $this->getUser();
        $analysis
            ->setModeratorDisposition($disposition)
            ->setReviewedBy($moderator instanceof User ? $moderator : null)
            ->setReviewedAt(new DateTimeImmutable('now'));
    }

    /**
     * The document this request is about and every other one that is online with the same stored
     * file (Seafile twins on identical courses): the decision is about the file. Empty, with a
     * message for the moderator, when there is nothing to decide.
     *
     * @return list<Document>
     */
    private function documentsWithSameFile(AdminContext $context, DocumentRepository $documents): array
    {
        $request = $context->getRequest();
        if (!$this->isCsrfTokenValid(AdminActionCsrf::INTENTION, (string) $request->request->get('_token'))) {
            $this->addFlash('danger', 'Invalid CSRF token, nothing was changed.');

            return [];
        }

        $document = $documents->find($request->query->getInt('entityId'));
        if (null === $document?->getFileName() || $document->isUnderReview()) {
            $this->addFlash('info', 'That document is not online any more.');

            return [];
        }

        return $documents->findBy(['file_name' => $document->getFileName(), 'under_review' => false]);
    }

    /** @param list<Document> $files */
    private static function alsoOthers(array $files): string
    {
        $others = count($files) - 1;

        return $others > 0 ? sprintf(', together with %d other document(s) with the same file', $others) : '';
    }
}
