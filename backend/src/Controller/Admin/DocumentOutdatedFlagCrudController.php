<?php

namespace App\Controller\Admin;

use App\Constants\OutdatedReason;
use App\Entity\DocumentOutdatedFlag;
use App\Entity\User;
use EasyCorp\Bundle\EasyAdminBundle\Config\Action;
use EasyCorp\Bundle\EasyAdminBundle\Config\Actions;
use EasyCorp\Bundle\EasyAdminBundle\Config\Crud;
use EasyCorp\Bundle\EasyAdminBundle\Config\Filters;
use EasyCorp\Bundle\EasyAdminBundle\Controller\AbstractCrudController;
use EasyCorp\Bundle\EasyAdminBundle\Field\AssociationField;
use EasyCorp\Bundle\EasyAdminBundle\Field\ChoiceField;
use EasyCorp\Bundle\EasyAdminBundle\Field\DateTimeField;
use EasyCorp\Bundle\EasyAdminBundle\Field\TextField;
use EasyCorp\Bundle\EasyAdminBundle\Filter\ChoiceFilter;
use EasyCorp\Bundle\EasyAdminBundle\Filter\NumericFilter;
use Symfony\Component\Security\Http\Attribute\IsGranted;

/**
 * Who flagged which document as outdated, and why. Only moderators see who; the site shows the
 * reasons without names. Deleting a flag here takes it back for that person. To clear all of a
 * document's flags at once, use "Clear outdated flags" on the document.
 */
#[IsGranted(User::ROLE_MODERATOR)]
class DocumentOutdatedFlagCrudController extends AbstractCrudController
{
    public static function getEntityFqcn(): string
    {
        return DocumentOutdatedFlag::class;
    }

    public function configureCrud(Crud $crud): Crud
    {
        return $crud
            ->setEntityLabelInSingular('Outdated flag')
            ->setEntityLabelInPlural('Outdated flags')
            ->setDefaultSort(['createdAt' => 'DESC']);
    }

    public function configureActions(Actions $actions): Actions
    {
        return $actions
            ->disable(Action::NEW, Action::EDIT);
    }

    public function configureFields(string $pageName): iterable
    {
        yield AssociationField::new('document');
        yield ChoiceField::new('reason')
            ->setChoices(self::reasonChoices());
        yield TextField::new('note')
            ->setMaxLength(Crud::PAGE_INDEX === $pageName ? 80 : 1024);
        yield AssociationField::new('creator', 'Flagged by');
        yield DateTimeField::new('createdAt', 'Flagged on');
    }

    public function configureFilters(Filters $filters): Filters
    {
        return $filters
            // By id rather than an entity picker, which would list every document. The "Show outdated
            // flags" action on a document links here with it filled in.
            ->add(NumericFilter::new('document', 'Document ID'))
            ->add(ChoiceFilter::new('reason')->setChoices(self::reasonChoices()));
    }

    /** @return array<string, OutdatedReason> */
    private static function reasonChoices(): array
    {
        $choices = [];
        foreach (OutdatedReason::cases() as $reason) {
            $choices[$reason->label()] = $reason;
        }

        return $choices;
    }
}
