<?php

namespace App\Controller\Admin;

use App\Controller\Admin\Filter\ArrayContainsFilter;
use App\Controller\Admin\Filter\EntityContainsFilter;
use App\Entity\Course;
use App\Entity\Document;
use App\Entity\Module;
use App\Entity\Program;
use App\Entity\User;
use Doctrine\ORM\EntityManagerInterface;
use EasyCorp\Bundle\EasyAdminBundle\Config\Crud;
use EasyCorp\Bundle\EasyAdminBundle\Config\Filters;
use EasyCorp\Bundle\EasyAdminBundle\Controller\AbstractCrudController;
use EasyCorp\Bundle\EasyAdminBundle\Field\ArrayField;
use EasyCorp\Bundle\EasyAdminBundle\Field\AssociationField;
use EasyCorp\Bundle\EasyAdminBundle\Field\AvatarField;
use EasyCorp\Bundle\EasyAdminBundle\Field\ChoiceField;
use EasyCorp\Bundle\EasyAdminBundle\Field\DateTimeField;
use EasyCorp\Bundle\EasyAdminBundle\Field\EmailField;
use EasyCorp\Bundle\EasyAdminBundle\Field\IdField;
use EasyCorp\Bundle\EasyAdminBundle\Field\TextField;
use Symfony\Component\Form\Extension\Core\Type\PasswordType;
use Symfony\Component\PasswordHasher\Hasher\UserPasswordHasherInterface;
use Symfony\Component\Security\Http\Attribute\IsGranted;
use Symfony\Component\Validator\Constraints\NotBlank;

#[IsGranted(User::ROLE_SUPER_ADMIN)]
class UserCrudController extends AbstractCrudController
{
    public function __construct(
        private UserPasswordHasherInterface $passwordHasher
    ) {}

    public static function getEntityFqcn(): string
    {
        return User::class;
    }

    public function configureFields(string $pageName): iterable
    {
        yield IdField::new('id')->onlyOnDetail();
        yield AvatarField::new('email')->setIsGravatarEmail()->hideOnForm();
        yield TextField::new('fullName');
        yield TextField::new('username');
        yield EmailField::new('email');

        // Show password field on new and edit pages
        if (in_array($pageName, [Crud::PAGE_NEW, Crud::PAGE_EDIT])) {
            $passwordField = TextField::new('plainPassword')
                ->setFormType(PasswordType::class)
                ->setRequired($pageName === Crud::PAGE_NEW)
                ->setLabel($pageName === Crud::PAGE_NEW ? 'Password' : 'New Password (leave empty to keep current)');

            // setRequired() only enforces client-side validation. We need NotBlank here to prevent
            // 500 errors on empty submits (e.g. "Create and add another").
            if ($pageName === Crud::PAGE_NEW) {
                $passwordField->setFormTypeOption(
                    'constraints',
                    [
                    new NotBlank(message: 'Password is required for new users.'),
                    ]
                );
            }

            yield $passwordField;
        }

        // Local overrides only. These can add to what VTK grants but never take it
        // away; see User::getRoles() for the effective set.
        //
        // Bound to `localRoles`, not `roles`: the property accessor reads `roles`
        // through getRoles(), which returns the union with the VTK-granted ones, so
        // this form would show them pre-ticked and write them into the local column
        // on save — permanently, since a later resync can no longer revoke them.
        yield ChoiceField::new('localRoles', 'Roles (local)')
            ->setChoices(array_combine(User::getAvailableRoles(), User::getAvailableRoles()))
            ->allowMultipleChoices()
            ->renderExpanded()
            ->renderAsBadges()
            ->setHelp(
                'Assigned here, in Burgieclan. Granted on top of the roles that come from VTK, ' .
                'and never removed by a resync.'
            );

        // Read-only: this is written by FluxusRoleSynchronizer on login. Without it an
        // admin cannot see why someone is a moderator.
        yield ChoiceField::new('ssoRoles', 'Roles (from VTK)')
            ->setChoices(array_combine(User::getAvailableRoles(), User::getAvailableRoles()))
            ->allowMultipleChoices()
            ->renderAsBadges()
            ->setDisabled()
            ->setHelp(
                'Derived from the permissions VTK reports at login. Change these in the ' .
                'VTK admin under Rollen, not here.'
            );
        yield ArrayField::new('studyYears', 'Study years (VTK)')
            ->hideOnForm();
        yield ArrayField::new('studyProgrammes', 'Study programmes (VTK)')
            ->hideOnForm();
        yield DateTimeField::new('lastLoginAt', 'Last VTK login')
            ->hideOnForm();
        yield AssociationField::new('favoritePrograms')
            ->setFormTypeOptions(['by_reference' => false])
            ->autocomplete()
            ->setLabel('Favorite Programs');
        yield AssociationField::new('favoriteModules')
            ->setFormTypeOptions(['by_reference' => false])
            ->autocomplete()
            ->setLabel('Favorite Modules');
        yield AssociationField::new('favoriteCourses')
            ->setFormTypeOptions(['by_reference' => false])
            ->autocomplete()
            ->setLabel('Favorite Courses');
        yield AssociationField::new('favoriteDocuments')
            ->setFormTypeOptions(['by_reference' => false])
            ->autocomplete()
            ->setLabel('Favorite Documents');
    }

    public function createEntity(string $entityFqcn): User
    {
        $user = new User();
        // Set a temporary password that will be replaced by the form submission
        $user->setPassword('temp');
        return $user;
    }

    public function persistEntity(EntityManagerInterface $entityManager, $entityInstance): void
    {
        /** @var User $user */
        $user = $entityInstance;
        if (!$user->getPlainPassword()) {
            throw new \RuntimeException('Password is required for new users');
        }
        $this->hashPassword($user);
        parent::persistEntity($entityManager, $entityInstance);
    }

    public function updateEntity(EntityManagerInterface $entityManager, $entityInstance): void
    {
        $this->hashPassword($entityInstance);
        parent::updateEntity($entityManager, $entityInstance);
    }

    private function hashPassword(User $user): void
    {
        if ($plainPassword = $user->getPlainPassword()) {
            $hashedPassword = $this->passwordHasher->hashPassword($user, $plainPassword);
            $user->setPassword($hashedPassword);
            // The plainPassword is a transient property and will be garbage collected after the request
            $user->setPlainPassword('');
        }
    }

    public function configureFilters(Filters $filters): Filters
    {
        return $filters
            ->add('fullName')
            ->add('username')
            ->add('email')
            ->add(
                ArrayContainsFilter::new(
                    'roles',
                    array_combine(User::getAvailableRoles(), User::getAvailableRoles())
                )
            )
            ->add(EntityContainsFilter::new('favoritePrograms', Program::class))
            ->add(EntityContainsFilter::new('favoriteModules', Module::class))
            ->add(EntityContainsFilter::new('favoriteCourses', Course::class))
            ->add(EntityContainsFilter::new('favoriteDocuments', Document::class));
    }
}
