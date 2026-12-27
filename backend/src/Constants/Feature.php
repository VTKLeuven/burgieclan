<?php

namespace App\Constants;

/**
 * A part of the site that admins switch on and off in the admin (Settings › Features), for work
 * that is not ready yet or only needed part of the year.
 *
 * A feature without a stored row is off: adding a case here never switches anything on by itself.
 * The frontend reads the switches from GET /api/features, keyed by these values.
 */
enum Feature: string
{
    /** Exam reconstructions: the section on course pages, the exam pages, and their questions in search. */
    case EXAM_RECONSTRUCTIONS = 'exam_reconstructions';

    /** Exchanges: the destinations and reports of students who studied abroad, and the short options. */
    case EXCHANGE = 'exchange';

    /** The temporary Toledo tab, where students share course material while Toledo is down. */
    case TOLEDO = 'toledo';

    /** On refuses videos on the Toledo tab. Links to videos elsewhere stay possible. */
    case TOLEDO_BLOCK_VIDEOS = 'toledo_block_videos';

    /** On refuses links on the Toledo tab, so only files can be shared. */
    case TOLEDO_BLOCK_LINKS = 'toledo_block_links';

    /** On queues uploaded documents for OER screening, AI summary, and embedding on Kenny. */
    case DOCUMENT_OER_SCREENING = 'document_oer_screening';

    public function label(): string
    {
        return match ($this) {
            self::EXAM_RECONSTRUCTIONS => 'Exam reconstructions',
            self::EXCHANGE => 'Exchanges',
            self::TOLEDO => 'Toledo',
            self::TOLEDO_BLOCK_VIDEOS => 'Toledo: block video uploads',
            self::TOLEDO_BLOCK_LINKS => 'Toledo: block links',
            self::DOCUMENT_OER_SCREENING => 'Kenny OER document screening',
        };
    }

    public function description(): string
    {
        return match ($this) {
            self::EXAM_RECONSTRUCTIONS => 'Students reconstruct exams together after taking them. '
                . 'Off hides the section on course pages, the exam pages, the home page prompt and exam '
                . 'questions in search, and the API refuses exam requests. Moderators keep access in the admin.',
            self::EXCHANGE => 'The Uitwisselingen pages: exchange destinations with the reports of students who went '
                . 'there, and the shorter options abroad. Off hides the sidebar item and the pages, and the API '
                . 'refuses exchange requests. Moderators keep reviewing reports in the admin.',
            self::TOLEDO => 'The temporary Toledo tab: students share course material per course, anonymously, '
                . 'while Toledo is down. It shows at once and moderators review it afterwards. Off hides the '
                . 'sidebar item and the pages, and the API refuses Toledo requests. Nothing is deleted, and '
                . 'moderators keep access in the admin.',
            self::TOLEDO_BLOCK_VIDEOS => 'On refuses video files on the Toledo tab. Videos already there stay, and '
                . 'links to videos elsewhere stay possible.',
            self::TOLEDO_BLOCK_LINKS => 'On refuses links on the Toledo tab, so students can only share files. Links '
                . 'already there stay.',
            self::DOCUMENT_OER_SCREENING => 'Automatically queues newly uploaded documents for OER/copyright '
                . 'screening, AI description, and optional embedding on Kenny (requires AI_API_URL). Strictly '
                . 'advisory: never deletes documents or blocks manual approval. Manual re-screens and the CLI '
                . 'remain available when switched off.',
        };
    }
}
