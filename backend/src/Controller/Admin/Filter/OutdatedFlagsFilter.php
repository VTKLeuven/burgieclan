<?php

namespace App\Controller\Admin\Filter;

use App\Entity\DocumentOutdatedFlag;
use Doctrine\ORM\QueryBuilder;
use EasyCorp\Bundle\EasyAdminBundle\Contracts\Filter\FilterInterface;
use EasyCorp\Bundle\EasyAdminBundle\Dto\EntityDto;
use EasyCorp\Bundle\EasyAdminBundle\Dto\FieldDto;
use EasyCorp\Bundle\EasyAdminBundle\Dto\FilterDataDto;
use EasyCorp\Bundle\EasyAdminBundle\Filter\FilterTrait;
use EasyCorp\Bundle\EasyAdminBundle\Form\Filter\Type\BooleanFilterType;

/**
 * Documents the site shows as outdated (Yes), or not (No): at least DocumentOutdatedFlag::THRESHOLD
 * flags. Counted in a subquery, since the documents table holds no count.
 */
class OutdatedFlagsFilter implements FilterInterface
{
    use FilterTrait;

    public static function new(string $propertyName = 'outdatedFlags', ?string $label = null): self
    {
        return (new self())
            ->setFilterFqcn(__CLASS__)
            ->setProperty($propertyName)
            ->setLabel($label ?? sprintf('Outdated (%d+ flags)', DocumentOutdatedFlag::THRESHOLD))
            ->setFormType(BooleanFilterType::class);
    }

    public function apply(
        QueryBuilder $queryBuilder,
        FilterDataDto $filterDataDto,
        ?FieldDto $fieldDto,
        EntityDto $entityDto
    ): void {
        $alias = $filterDataDto->getEntityAlias();
        $parameter = $filterDataDto->getParameterName();
        $count = sprintf(
            '(SELECT COUNT(%1$s_f.id) FROM %2$s %1$s_f WHERE %1$s_f.document = %3$s)',
            $parameter,
            DocumentOutdatedFlag::class,
            $alias
        );

        $queryBuilder
            ->andWhere(sprintf('%s %s :%s', $count, $filterDataDto->getValue() ? '>=' : '<', $parameter))
            ->setParameter($parameter, DocumentOutdatedFlag::THRESHOLD);
    }
}
