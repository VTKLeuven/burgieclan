<?php

namespace App\Tests\Entity;

use App\Entity\Announcement;
use App\Entity\User;
use DateTime;
use Symfony\Bundle\FrameworkBundle\Test\KernelTestCase;
use Symfony\Component\Validator\Validator\ValidatorInterface;

class AnnouncementTest extends KernelTestCase
{
    public function testSetTitleNl(): void
    {
        $user = $this->createStub(User::class);
        $announcement = new Announcement($user);
        $announcement->setTitleNl("Dutch Announcement");

        $this->assertSame("Dutch Announcement", $announcement->getTitleNl());
    }

    public function testSetTitleEn(): void
    {
        $user = $this->createStub(User::class);
        $announcement = new Announcement($user);
        $announcement->setTitleEn("English Announcement");

        $this->assertSame("English Announcement", $announcement->getTitleEn());
    }

    public function testSetContentNl(): void
    {
        $user = $this->createStub(User::class);
        $announcement = new Announcement($user);
        $announcement->setContentNl("Dutch announcement content");

        $this->assertSame("Dutch announcement content", $announcement->getContentNl());
    }

    public function testSetContentEn(): void
    {
        $user = $this->createStub(User::class);
        $announcement = new Announcement($user);
        $announcement->setContentEn("English announcement content");

        $this->assertSame("English announcement content", $announcement->getContentEn());

        $announcement->setContentEn(null);

        $this->assertNull($announcement->getContentEn());
    }

    public function testSetStartTime(): void
    {
        $user = $this->createStub(User::class);
        $announcement = new Announcement($user);
        $starttime = new DateTime();
        $announcement->setStartTime($starttime);

        $this->assertSame($starttime, $announcement->getStartTime());
    }

    public function testSetEndTime(): void
    {
        $user = $this->createStub(User::class);
        $announcement = new Announcement($user);
        $endtime = new DateTime();
        $announcement->setEndTime($endtime);

        $this->assertSame($endtime, $announcement->getEndTime());
    }

    public function testSetPriority(): void
    {
        $user = $this->createStub(User::class);
        $announcement = new Announcement($user);
        $announcement->setPriority(true);

        $this->assertTrue($announcement->isPriority());

        $announcement->setPriority(false);
        $this->assertFalse($announcement->isPriority());
    }

    public function testPastStartTimeIsValidWhenEndTimeIsLater(): void
    {
        self::bootKernel();
        $validator = static::getContainer()->get(ValidatorInterface::class);
        assert($validator instanceof ValidatorInterface);

        $user = $this->createStub(User::class);
        $announcement = new Announcement($user);
        $announcement->setPriority(false);
        $announcement->setTitleNl('Running announcement');
        $announcement->setContentNl('<p>Content</p>');
        $announcement->setStartTime(new DateTime('-1 hour'));
        $announcement->setEndTime(new DateTime('+1 hour'));

        $this->assertCount(0, $validator->validate($announcement));
    }

    public function testEndTimeMustBeAfterStartTime(): void
    {
        self::bootKernel();
        $validator = static::getContainer()->get(ValidatorInterface::class);
        assert($validator instanceof ValidatorInterface);

        $user = $this->createStub(User::class);
        $announcement = new Announcement($user);
        $announcement->setPriority(false);
        $announcement->setTitleNl('Invalid announcement');
        $announcement->setContentNl('<p>Content</p>');
        $start = new DateTime('-1 hour');
        $announcement->setStartTime($start);
        $announcement->setEndTime(clone $start);

        $this->assertGreaterThan(0, count($validator->validate($announcement)));
    }
}
