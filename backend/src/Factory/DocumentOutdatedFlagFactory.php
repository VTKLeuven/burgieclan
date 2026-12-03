<?php

namespace App\Factory;

use App\Constants\OutdatedReason;
use App\Entity\DocumentOutdatedFlag;
use Zenstruck\Foundry\Persistence\PersistentObjectFactory;

/**
 * @extends PersistentObjectFactory<DocumentOutdatedFlag>
 */
final class DocumentOutdatedFlagFactory extends PersistentObjectFactory
{
    public function __construct() {}

    #[\Override]
    public static function class(): string
    {
        return DocumentOutdatedFlag::class;
    }

    #[\Override]
    protected function defaults(): array|callable
    {
        return [
            'creator' => UserFactory::new(),
            'document' => DocumentFactory::new(['under_review' => false]),
            'reason' => self::faker()->randomElement(OutdatedReason::cases()),
            'note' => null,
        ];
    }
}
