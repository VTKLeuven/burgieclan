<?php

namespace App\Controller\Admin;

use App\Entity\ToledoItem;
use App\Entity\User;
use App\Repository\ToledoItemRepository;
use App\Service\Toledo\ToledoReview;
use Doctrine\ORM\QueryBuilder;
use EasyCorp\Bundle\EasyAdminBundle\Attribute\AdminRoute;
use EasyCorp\Bundle\EasyAdminBundle\Collection\FieldCollection;
use EasyCorp\Bundle\EasyAdminBundle\Collection\FilterCollection;
use EasyCorp\Bundle\EasyAdminBundle\Config\Action;
use EasyCorp\Bundle\EasyAdminBundle\Config\Actions;
use EasyCorp\Bundle\EasyAdminBundle\Config\Crud;
use EasyCorp\Bundle\EasyAdminBundle\Config\Filters;
use EasyCorp\Bundle\EasyAdminBundle\Controller\AbstractCrudController;
use EasyCorp\Bundle\EasyAdminBundle\Dto\BatchActionDto;
use EasyCorp\Bundle\EasyAdminBundle\Dto\EntityDto;
use EasyCorp\Bundle\EasyAdminBundle\Dto\SearchDto;
use EasyCorp\Bundle\EasyAdminBundle\Field\AssociationField;
use EasyCorp\Bundle\EasyAdminBundle\Field\DateTimeField;
use EasyCorp\Bundle\EasyAdminBundle\Field\Field;
use EasyCorp\Bundle\EasyAdminBundle\Field\TextField;
use EasyCorp\Bundle\EasyAdminBundle\Router\AdminUrlGenerator;
use Symfony\Component\HttpFoundation\RedirectResponse;
use Symfony\Component\Security\Http\Attribute\CurrentUser;
use Symfony\Component\Security\Http\Attribute\IsGranted;

/**
 * What students shared on the temporary Toledo tab, once a moderator approved it; what nobody looked
 * at yet is in ToledoItemPendingCrudController. All of it is on the site: here moderators delete
 * what does not belong there after all, put it under the right course, or have it reviewed again.
 */
#[IsGranted(User::ROLE_MODERATOR)]
class ToledoItemCrudController extends AbstractCrudController
{
    /** Which of the two lists this is. */
    protected const REVIEWED = true;

    public static function getEntityFqcn(): string
    {
        return ToledoItem::class;
    }

    public function configureCrud(Crud $crud): Crud
    {
        return $crud
            ->setEntityLabelInSingular('Toledo item')
            ->setEntityLabelInPlural('Toledo')
            ->setHelp(
                Crud::PAGE_INDEX,
                'Shared by students, anonymously, and approved by a moderator. Deleting an item deletes its file.'
            )
            ->setPageTitle(Crud::PAGE_INDEX, 'Toledo: reviewed')
            ->setDefaultSort(['createdAt' => 'DESC'])
            ->setSearchFields(['title', 'url', 'course.name', 'course.code'])
            ->showEntityActionsInlined();
    }

    public function configureActions(Actions $actions): Actions
    {
        $changeReview = static::REVIEWED
            ? Action::new('batchChangeReview', 'Mark as not reviewed', 'fa-solid fa-rotate-left')->addCssClass('btn btn-secondary')
            : Action::new('batchChangeReview', 'Mark as reviewed', 'fa-solid fa-check')->addCssClass('btn btn-success');

        return $actions
            // Added on the site, or moved here from the documents.
            ->disable(Action::NEW)
            ->addBatchAction($changeReview->linkToCrudAction('batchChangeReview'));
    }

    public function createIndexQueryBuilder(
        SearchDto $searchDto,
        EntityDto $entityDto,
        FieldCollection $fields,
        FilterCollection $filters
    ): QueryBuilder {
        return parent::createIndexQueryBuilder($searchDto, $entityDto, $fields, $filters)
            ->andWhere(static::REVIEWED ? 'entity.reviewedAt IS NOT NULL' : 'entity.reviewedAt IS NULL');
    }

    /** Moves the selected items to the other list: approves them, or has them reviewed again. */
    #[AdminRoute('/batch-change-review', name: 'batch_change_review', options: ['methods' => ['POST']])]
    public function batchChangeReview(
        BatchActionDto $batchActionDto,
        ToledoItemRepository $items,
        ToledoReview $review,
        AdminUrlGenerator $adminUrlGenerator,
        #[CurrentUser] User $user,
    ): RedirectResponse {
        $index = $adminUrlGenerator->unsetAll()->setController(static::class)->setAction(Crud::PAGE_INDEX)->generateUrl();
        $csrfTokenId = 'ea-batch-action-' . $batchActionDto->getName() . '-' . $batchActionDto->getEntityFqcn();
        if (!$this->isCsrfTokenValid($csrfTokenId, $batchActionDto->getCsrfToken())) {
            $this->addFlash('danger', 'Invalid CSRF token, nothing was changed.');

            return $this->redirect($index);
        }

        $selected = $items->findBy(['id' => $batchActionDto->getEntityIds()]);
        if (static::REVIEWED) {
            $review->putBack($selected);
        } else {
            $review->approve($selected, $user);
        }
        $this->addFlash(
            'success',
            sprintf('%d item(s) marked as %s.', count($selected), static::REVIEWED ? 'not reviewed' : 'reviewed')
        );

        return $this->redirect($index);
    }

    public function configureFields(string $pageName): iterable
    {
        yield TextField::new('title');
        yield AssociationField::new('course')->autocomplete();
        yield Field::new('id', 'File or link')
            ->setTemplatePath('admin/field/toledo_item.html.twig')
            ->setSortable(false)
            ->hideOnForm();
        yield DateTimeField::new('createdAt', 'Added')->hideOnForm();
        if (static::REVIEWED) {
            yield DateTimeField::new('reviewedAt', 'Reviewed')->hideOnForm();
            // Empty for documents that were approved on the regular site and moved here.
            yield AssociationField::new('reviewer', 'By')->hideOnForm();
        }
    }

    public function configureFilters(Filters $filters): Filters
    {
        return $filters
            ->add('course')
            ->add('title')
            ->add('createdAt');
    }
}
