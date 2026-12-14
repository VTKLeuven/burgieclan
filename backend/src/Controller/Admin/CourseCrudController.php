<?php

namespace App\Controller\Admin;

use App\Controller\Admin\Filter\CaseInsensitiveTextFilter;
use App\Controller\Admin\Filter\EntityContainsFilter;
use App\Entity\Course;
use App\Entity\Module;
use App\Entity\User;
use App\Repository\ExamRepository;
use App\Service\Collab\CollabServerClient;
use App\Service\Collab\CollabServerException;
use App\Service\CoursePartsPruner;
use Doctrine\ORM\EntityManagerInterface;
use EasyCorp\Bundle\EasyAdminBundle\Config\Filters;
use EasyCorp\Bundle\EasyAdminBundle\Controller\AbstractCrudController;
use EasyCorp\Bundle\EasyAdminBundle\Field\ArrayField;
use EasyCorp\Bundle\EasyAdminBundle\Field\AssociationField;
use EasyCorp\Bundle\EasyAdminBundle\Field\ChoiceField;
use EasyCorp\Bundle\EasyAdminBundle\Field\IdField;
use EasyCorp\Bundle\EasyAdminBundle\Field\IntegerField;
use EasyCorp\Bundle\EasyAdminBundle\Field\TextField;
use Psr\Log\LoggerInterface;
use Symfony\Component\Security\Http\Attribute\IsGranted;

#[IsGranted(User::ROLE_ADMIN)]
class CourseCrudController extends AbstractCrudController
{
    public function __construct(
        private readonly ExamRepository $exams,
        private readonly CollabServerClient $collab,
        private readonly LoggerInterface $logger,
        private readonly CoursePartsPruner $coursePartsPruner,
    ) {}

    public static function getEntityFqcn(): string
    {
        return Course::class;
    }

    public function updateEntity(EntityManagerInterface $entityManager, $entityInstance): void
    {
        parent::updateEntity($entityManager, $entityInstance);

        if ($entityInstance instanceof Course) {
            $this->coursePartsPruner->pruneForCourse($entityInstance);
        }
    }

    public function deleteEntity(EntityManagerInterface $entityManager, object $entityInstance): void
    {
        $documents = $entityInstance instanceof Course
            ? $this->exams->documentNamesForCourse($entityInstance)
            : [];

        parent::deleteEntity($entityManager, $entityInstance);

        foreach ($documents as $document) {
            try {
                $this->collab->disconnect($document);
            } catch (CollabServerException $exception) {
                $this->logger->warning(
                    'Could not disconnect live editors for "{document}" after deleting course: {reason}',
                    ['document' => $document, 'reason' => $exception->getMessage()]
                );
                break;
            }
        }
    }

    public function configureFields(string $pageName): iterable
    {
        yield IdField::new('id')->onlyOnDetail();
        yield TextField::new('name');
        yield TextField::new('nameNl', 'Name (NL)')
            ->setHelp('Dutch title from KU Leuven. Empty falls back to Name.')
            ->hideOnIndex();
        yield TextField::new('nameEn', 'Name (EN)')
            ->setHelp('English title from KU Leuven. Empty falls back to Name.')
            ->hideOnIndex();
        yield TextField::new('code');
        yield ChoiceField::new('language')
            ->setChoices(
                [
                    'Dutch' => 'nl',
                    'English' => 'en',
                ]
            );
        yield AssociationField::new('modules')
            ->setFormTypeOption('by_reference', false);
        yield ArrayField::new('professors');
        yield ArrayField::new('parts')
            ->setHelp('Optional course parts (e.g. "Deel 1", "Deel 2"). Leave empty if the course has no parts.')
            ->hideOnIndex();
        yield ChoiceField::new('semesters')
            ->setChoices(Course::SEMESTERS)
            ->allowMultipleChoices()
            ->renderExpanded()
            ->setTemplatePath('admin/field/semesters.html.twig');
        yield IntegerField::new('credits');
        yield AssociationField::new('oldCourses')
            ->autocomplete()
            ->setFormTypeOption('by_reference', false);
        yield AssociationField::new('newCourses')
            ->autocomplete()
            ->setFormTypeOption('by_reference', false);
        yield AssociationField::new('identicalCourses')
            ->autocomplete()
            ->setFormTypeOption('by_reference', false);
        yield AssociationField::new('courseComments')
            ->hideOnForm();
    }

    public function configureFilters(Filters $filters): Filters
    {
        return $filters
            ->add(CaseInsensitiveTextFilter::new('name'))
            ->add(CaseInsensitiveTextFilter::new('code'))
            ->add('language')
            ->add(EntityContainsFilter::new('modules', Module::class))
            ->add('professors')
            ->add('semesters')
            ->add('credits')
            ->add(EntityContainsFilter::new('oldCourses', Course::class))
            ->add(EntityContainsFilter::new('newCourses', Course::class))
            ->add(EntityContainsFilter::new('identicalCourses', Course::class));
    }
}
