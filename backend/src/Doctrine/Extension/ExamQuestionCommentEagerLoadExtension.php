<?php

namespace App\Doctrine\Extension;

use ApiPlatform\Doctrine\Orm\Extension\QueryCollectionExtensionInterface;
use ApiPlatform\Doctrine\Orm\Util\QueryNameGeneratorInterface;
use ApiPlatform\Metadata\Operation;
use App\Entity\ExamQuestionComment;
use Doctrine\ORM\QueryBuilder;

/**
 * Loads each comment's question, exam, and creator in the same query as the thread itself, so
 * mapping a thread does not run an extra SELECT per comment to read the author's name.
 */
class ExamQuestionCommentEagerLoadExtension implements QueryCollectionExtensionInterface
{
    public function applyToCollection(
        QueryBuilder $queryBuilder,
        QueryNameGeneratorInterface $queryNameGenerator,
        string $resourceClass,
        ?Operation $operation = null,
        array $context = []
    ): void {
        if (ExamQuestionComment::class !== $resourceClass) {
            return;
        }

        $rootAlias = $queryBuilder->getRootAliases()[0];
        $questionAlias = $queryNameGenerator->generateJoinAlias('question');
        $examAlias = $queryNameGenerator->generateJoinAlias('exam');
        $creatorAlias = $queryNameGenerator->generateJoinAlias('creator');

        $queryBuilder
            ->addSelect($questionAlias, $examAlias, $creatorAlias)
            ->join(sprintf('%s.question', $rootAlias), $questionAlias)
            ->join(sprintf('%s.exam', $questionAlias), $examAlias)
            ->leftJoin(sprintf('%s.creator', $rootAlias), $creatorAlias);
    }
}
