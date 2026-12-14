<?php

namespace App\Doctrine\Dql;

use Doctrine\ORM\Query\AST\Functions\FunctionNode;
use Doctrine\ORM\Query\AST\Node;
use Doctrine\ORM\Query\Parser;
use Doctrine\ORM\Query\SqlWalker;
use Doctrine\ORM\Query\TokenType;

/**
 * PostgreSQL JSONB containment check: JSONB_CONTAINS(left, right) -> (CAST(left AS jsonb) @> CAST(right AS jsonb)).
 */
class JsonbContainsFunction extends FunctionNode
{
    private Node $left;
    private Node $right;

    public function parse(Parser $parser): void
    {
        $parser->match(TokenType::T_IDENTIFIER);
        $parser->match(TokenType::T_OPEN_PARENTHESIS);
        $this->left = $parser->ArithmeticPrimary();
        $parser->match(TokenType::T_COMMA);
        $this->right = $parser->ArithmeticPrimary();
        $parser->match(TokenType::T_CLOSE_PARENTHESIS);
    }

    public function getSql(SqlWalker $sqlWalker): string
    {
        return sprintf(
            '(CAST(%s AS jsonb) @> CAST(%s AS jsonb))',
            $this->left->dispatch($sqlWalker),
            $this->right->dispatch($sqlWalker)
        );
    }
}
