<?php

namespace App\Tests\Utils;

use App\Utils\ExamContent;
use PHPUnit\Framework\TestCase;

class ExamContentTest extends TestCase
{
    private const CONTENT = [
        'type' => 'doc',
        'content' => [
            ['type' => 'paragraph', 'content' => [['type' => 'text', 'text' => 'Algemene info']]],
            [
                'type' => 'examQuestion',
                'attrs' => ['id' => 'q1', 'sittings' => ['a']],
                'content' => [
                    [
                        'type' => 'paragraph',
                        'content' => [
                            ['type' => 'text', 'text' => 'Bereken '],
                            ['type' => 'inlineMath', 'attrs' => ['latex' => '\\int_0^1 x\\,dx']],
                        ],
                    ],
                    [
                        'type' => 'bulletList',
                        'content' => [
                            ['type' => 'listItem', 'content' => [
                                ['type' => 'paragraph', 'content' => [['type' => 'text', 'text' => 'deel a']]],
                            ]],
                            ['type' => 'listItem', 'content' => [
                                ['type' => 'paragraph', 'content' => [['type' => 'text', 'text' => 'deel b']]],
                            ]],
                        ],
                    ],
                ],
            ],
            ['type' => 'examQuestion', 'attrs' => ['id' => 'q2', 'sittings' => []], 'content' => [['type' => 'paragraph']]],
        ],
    ];

    public function testCountsOnlyQuestions(): void
    {
        $this->assertSame(2, ExamContent::countQuestions(self::CONTENT));
        $this->assertSame(0, ExamContent::countQuestions(null));
        $this->assertSame(0, ExamContent::countQuestions(['type' => 'doc', 'content' => 'nonsense']));
    }

    public function testQuestionTexts(): void
    {
        $this->assertSame(
            ['Bereken $\\int_0^1 x\\,dx$ deel a deel b', ''],
            ExamContent::questionTexts(self::CONTENT)
        );
        $this->assertSame(['Bereken $\\int…'], ExamContent::questionTexts(['content' => [self::CONTENT['content'][1]]], 14));

        $withBreak = [
            'type' => 'doc',
            'content' => [[
                'type' => 'examQuestion',
                'attrs' => ['id' => 'q-br'],
                'content' => [[
                    'type' => 'paragraph',
                    'content' => [
                        ['type' => 'text', 'text' => 'Eerste regel'],
                        ['type' => 'hardBreak'],
                        ['type' => 'text', 'text' => 'Tweede regel'],
                    ],
                ]],
            ]],
        ];
        $this->assertSame(['Eerste regel Tweede regel'], ExamContent::questionTexts($withBreak));
    }

    public function testQuestionsKeepTheirIdWholeTextAndDays(): void
    {
        $this->assertSame(
            [
                ['uid' => 'q1', 'text' => 'Bereken $\\int_0^1 x\\,dx$ deel a deel b', 'sittings' => ['a']],
                ['uid' => 'q2', 'text' => '', 'sittings' => []],
            ],
            ExamContent::questions(self::CONTENT)
        );

        // Written by browsers, so never trusted: no id, invalid id, or days that are not a list of strings.
        $malformed = ['content' => [
            ['type' => 'examQuestion', 'attrs' => ['sittings' => 'a'], 'content' => []],
            ['type' => 'examQuestion', 'attrs' => ['id' => '', 'sittings' => ['a', 3, 'a', 'b']]],
            ['type' => 'examQuestion', 'attrs' => ['id' => 'q1/../x', 'sittings' => []]],
        ]];
        $this->assertSame(
            [
                ['uid' => null, 'text' => '', 'sittings' => []],
                ['uid' => null, 'text' => '', 'sittings' => ['a', 'b']],
                ['uid' => null, 'text' => '', 'sittings' => []],
            ],
            ExamContent::questions($malformed)
        );
    }

    public function testSittingsSkipsMalformedEntries(): void
    {
        $fields = ['sittings' => [
            ['id' => 'a', 'label' => 'ma 20 jan'],
            ['id' => 'b'],
            'junk',
            ['id' => 'c', 'label' => 'mondeling dag 2'],
        ]];

        $this->assertSame(
            [['id' => 'a', 'label' => 'ma 20 jan'], ['id' => 'c', 'label' => 'mondeling dag 2']],
            ExamContent::sittings($fields)
        );
        $this->assertSame([], ExamContent::sittings(null));
    }

    public function testImageUuidsFindsNestedImagesAndSkipsMalformed(): void
    {
        $topUuid = '11111111-1111-4111-8111-111111111111';
        $nestedUuid = '22222222-2222-4222-8222-222222222222';
        $listUuid = '33333333-3333-4333-8333-333333333333';

        $content = [
            'type' => 'doc',
            'content' => [
                ['type' => 'examImage', 'attrs' => ['uuid' => $topUuid]],
                [
                    'type' => 'examQuestion',
                    'attrs' => ['id' => 'q1'],
                    'content' => [
                        ['type' => 'examImage', 'attrs' => ['uuid' => $nestedUuid]],
                        ['type' => 'examImage', 'attrs' => ['uuid' => $nestedUuid]],
                        ['type' => 'examImage', 'attrs' => ['uuid' => 'not-a-uuid']],
                        ['type' => 'examImage', 'attrs' => ['uuid' => strtoupper($topUuid)]],
                        ['type' => 'examImage', 'attrs' => []],
                        [
                            'type' => 'bulletList',
                            'content' => [
                                [
                                    'type' => 'listItem',
                                    'content' => [
                                        ['type' => 'examImage', 'attrs' => ['uuid' => $listUuid]],
                                    ],
                                ],
                            ],
                        ],
                    ],
                ],
            ],
        ];

        $this->assertSame([$topUuid, $nestedUuid, $listUuid], ExamContent::imageUuids($content));
        $this->assertSame([], ExamContent::imageUuids(null));
        $this->assertSame([], ExamContent::imageUuids(['type' => 'doc', 'content' => 'nonsense']));
    }
}
