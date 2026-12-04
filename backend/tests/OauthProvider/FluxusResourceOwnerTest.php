<?php

namespace App\Tests\OauthProvider;

use App\OauthProvider\FluxusResourceOwner;
use PHPUnit\Framework\TestCase;

class FluxusResourceOwnerTest extends TestCase
{
    public function testReadsIdentityClaims(): void
    {
        $owner = new FluxusResourceOwner(
            [
            'sub' => 'user-123',
            'email' => 'jasper.vanelsacker@student.kuleuven.be',
            'name' => 'Jasper Van Elsacker',
            'picture' => 'https://vtk.be/photo.png',
            ]
        );

        $this->assertSame('user-123', $owner->getId());
        $this->assertSame('jasper.vanelsacker@student.kuleuven.be', $owner->getEmail());
        $this->assertSame('Jasper Van Elsacker', $owner->getFullName());
        $this->assertSame('https://vtk.be/photo.png', $owner->getPicture());
    }

    public function testDistinguishesAbsentFromEmptyPermissions(): void
    {
        $absent = new FluxusResourceOwner(['sub' => 'user-123']);
        $this->assertFalse($absent->hasPermissionsClaim());
        $this->assertSame([], $absent->getPermissions());

        $empty = new FluxusResourceOwner(['sub' => 'user-123', 'permissions' => []]);
        $this->assertTrue($empty->hasPermissionsClaim());
        $this->assertSame([], $empty->getPermissions());
    }

    public function testReadsPrefixedStudyClaims(): void
    {
        $owner = new FluxusResourceOwner(
            [
            'vtk:study_programmes' => ['COMPUTER_SCIENCE', 'ARTIFICIAL_INTELLIGENCE'],
            'vtk:study_years' => ['MASTER_1'],
            'vtk:student_number' => 'r0812345',
            ]
        );

        $this->assertTrue($owner->hasStudyProgrammesClaim());
        $this->assertTrue($owner->hasStudyYearsClaim());
        $this->assertSame(['COMPUTER_SCIENCE', 'ARTIFICIAL_INTELLIGENCE'], $owner->getStudyProgrammes());
        $this->assertSame(['MASTER_1'], $owner->getStudyYears());
        $this->assertSame('r0812345', $owner->getStudentNumber());
    }

    public function testStudentNumberIsNullWhenRefusedOrUnknown(): void
    {
        // The scope is sensitive and unticked by default, so an account created
        // without it must still get a username.
        $this->assertNull((new FluxusResourceOwner(['sub' => 'user-123']))->getStudentNumber());
        $this->assertNull((new FluxusResourceOwner(['vtk:student_number' => '   ']))->getStudentNumber());
        $this->assertNull((new FluxusResourceOwner(['vtk:student_number' => 12345]))->getStudentNumber());
    }

    public function testDiscardsNonStringEntries(): void
    {
        $owner = new FluxusResourceOwner(
            [
            'permissions' => ['burgieclan.admin', 42, null, ['nested']],
            ]
        );

        $this->assertSame(['burgieclan.admin'], $owner->getPermissions());
    }

    public function testMissingClaimsAreNull(): void
    {
        $owner = new FluxusResourceOwner([]);

        $this->assertNull($owner->getId());
        $this->assertNull($owner->getEmail());
        $this->assertNull($owner->getFullName());
        $this->assertFalse($owner->hasStudyProgrammesClaim());
        $this->assertFalse($owner->hasStudyYearsClaim());
        $this->assertSame([], $owner->getStudyProgrammes());
        $this->assertSame([], $owner->getStudyYears());
    }
}
