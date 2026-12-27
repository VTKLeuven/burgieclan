<?php

namespace App\Controller\Admin;

use App\Entity\ToledoItem;
use App\Entity\User;
use EasyCorp\Bundle\EasyAdminBundle\Config\Action;
use EasyCorp\Bundle\EasyAdminBundle\Config\Actions;
use EasyCorp\Bundle\EasyAdminBundle\Config\Crud;
use EasyCorp\Bundle\EasyAdminBundle\Config\Filters;
use EasyCorp\Bundle\EasyAdminBundle\Controller\AbstractCrudController;
use EasyCorp\Bundle\EasyAdminBundle\Field\AssociationField;
use EasyCorp\Bundle\EasyAdminBundle\Field\DateTimeField;
use EasyCorp\Bundle\EasyAdminBundle\Field\Field;
use EasyCorp\Bundle\EasyAdminBundle\Field\TextField;
use Symfony\Component\Security\Http\Attribute\IsGranted;

/**
 * What students shared on the temporary Toledo tab. It shows on the site at once, so this is where
 * moderators delete what does not belong there, or put it under the right course.
 */
#[IsGranted(User::ROLE_MODERATOR)]
class ToledoItemCrudController extends AbstractCrudController
{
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
                'Shared by students, anonymously and without review. Deleting an item deletes its file.'
            )
            ->setDefaultSort(['createdAt' => 'DESC'])
            ->setSearchFields(['title', 'url', 'course.name', 'course.code'])
            ->showEntityActionsInlined();
    }

    public function configureActions(Actions $actions): Actions
    {
        // Added on the site, or moved here from the documents.
        return $actions->disable(Action::NEW);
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
    }

    public function configureFilters(Filters $filters): Filters
    {
        return $filters
            ->add('course')
            ->add('title')
            ->add('createdAt');
    }
}
