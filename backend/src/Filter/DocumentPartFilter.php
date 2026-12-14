<?php

namespace App\Filter;

use ApiPlatform\Doctrine\Orm\Filter\AbstractFilter;
use ApiPlatform\Doctrine\Orm\Util\QueryNameGeneratorInterface;
use ApiPlatform\Metadata\Operation;
use Doctrine\ORM\QueryBuilder;
use Symfony\Component\TypeInfo\TypeIdentifier;

/**
 * Filters Document collections to rows whose JSONB `parts` array contains the requested course part.
 * Runs in PostgreSQL via JSONB containment so pagination, totals, and non-ASCII labels stay exact.
 */
final class DocumentPartFilter extends AbstractFilter
{
    protected function filterProperty(
        string $property,
        $value,
        QueryBuilder $queryBuilder,
        QueryNameGeneratorInterface $queryNameGenerator,
        string $resourceClass,
        ?Operation $operation = null,
        array $context = []
    ): void {
        if ($property !== 'part' || !$this->isPropertyEnabled($property, $resourceClass)) {
            return;
        }

        if (!is_string($value)) {
            return;
        }

        $part = trim(str_replace("\u{00A0}", ' ', $value));
        if ($part === '') {
            return;
        }

        if (class_exists(\Normalizer::class)) {
            $normalized = \Normalizer::normalize($part, \Normalizer::FORM_C);
            if (is_string($normalized)) {
                $part = $normalized;
            }
        }

        $alias = $queryBuilder->getRootAliases()[0];
        $paramName = $queryNameGenerator->generateParameterName('part');

        $queryBuilder
            ->andWhere(sprintf('JSONB_CONTAINS(%s.parts, :%s) = true', $alias, $paramName))
            ->setParameter($paramName, json_encode([$part], JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR));
    }

    public function getDescription(string $resourceClass): array
    {
        if (!$this->properties || !array_key_exists('part', $this->properties)) {
            return [];
        }

        return [
            'part' => [
                'property' => 'part',
                'type' => TypeIdentifier::STRING->value,
                'required' => false,
                'description' => 'Filter documents tagged with a specific course part',
                'schema' => [
                    'type' => 'string',
                ],
            ],
        ];
    }
}
