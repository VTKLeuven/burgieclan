<?php

namespace App\Factory;

use App\Entity\User;
use Symfony\Component\PasswordHasher\Hasher\UserPasswordHasherInterface;
use Zenstruck\Foundry\Persistence\PersistentObjectFactory;

/**
 * @extends PersistentObjectFactory<User>
 */
final class UserFactory extends PersistentObjectFactory
{
    // Precomputed bcrypt cost-4 hash of 'password' so fixtures/tests avoid hashing unless plainPassword is given.
    private const DEFAULT_PASSWORD_HASH = '$2y$04$ZXKDqoGfxFTpymgAwIhM1.7JVabku.CaS4qs01hzTX18MTejGiqfy';

    /**
     * @see https://symfony.com/bundles/ZenstruckFoundryBundle/current/index.html#factories-as-services
     */
    public function __construct(private readonly UserPasswordHasherInterface $passwordHasher) {}

    #[\Override]
    public static function class(): string
    {
        return User::class;
    }

    /**
     * @see https://symfony.com/bundles/ZenstruckFoundryBundle/current/index.html#model-factories
     */
    #[\Override]
    protected function defaults(): array|callable
    {
        return [
            'email' => self::faker()->email(),
            'fullName' => self::faker()->name(),
            'password' => self::DEFAULT_PASSWORD_HASH,
            'roles' => [User::ROLE_USER],
            'username' => self::faker()->numerify('r0######'),
        ];
    }

    /**
     * @see https://symfony.com/bundles/ZenstruckFoundryBundle/current/index.html#initialization
     */
    #[\Override]
    protected function initialize(): static
    {
        return $this
            ->afterInstantiate(
                function (User $user) {
                    if ($plainPassword = $user->getPlainPassword()) {
                        $user->setPassword(
                            $this->passwordHasher->hashPassword($user, $plainPassword)
                        );
                    }
                }
            );
    }
}
