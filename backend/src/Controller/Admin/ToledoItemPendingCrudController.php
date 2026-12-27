<?php

namespace App\Controller\Admin;

use EasyCorp\Bundle\EasyAdminBundle\Config\Action;
use EasyCorp\Bundle\EasyAdminBundle\Config\Actions;
use EasyCorp\Bundle\EasyAdminBundle\Config\Crud;

/**
 * What is on the Toledo tab and no moderator looked at yet. ToledoReviewController goes through
 * these one by one; this is the list, to find one or to approve or delete many at once.
 */
class ToledoItemPendingCrudController extends ToledoItemCrudController
{
    protected const REVIEWED = false;

    public function configureCrud(Crud $crud): Crud
    {
        return parent::configureCrud($crud)
            ->setPageTitle(Crud::PAGE_INDEX, 'Toledo: not reviewed yet')
            ->setHelp(
                Crud::PAGE_INDEX,
                'Shared by students, anonymously. These are on the site already, but no moderator looked at them yet.'
            )
            ->setDefaultSort(['createdAt' => 'ASC']);
    }

    public function configureActions(Actions $actions): Actions
    {
        return parent::configureActions($actions)
            ->add(
                Crud::PAGE_INDEX,
                Action::new('startReview', 'Start reviewing', 'fa-solid fa-play')
                    ->linkToUrl(fn (): string => $this->generateUrl('admin_toledo_review'))
                    ->createAsGlobalAction()
                    ->addCssClass('btn btn-primary')
            );
    }
}
