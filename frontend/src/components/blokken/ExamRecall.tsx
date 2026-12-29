'use client';

import Link, { localizedHref } from '@/components/ui/Link';
import { useCourseSearch } from '@/hooks/useCourseSearch';
import { cn } from '@/lib/utils';
import { courseTitle } from '@/utils/courseName';
import { Check, ChevronDown, ChevronRight, Hourglass, X } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BlokError, fetchExamRecall, fetchStudyExamsSoon, forget, messageFor, sendExamRecall, skipExamRecall, useBlokResource } from './api';
import { Card, CardTitle, Coins, Hint } from './Art';
import { useBlokken } from './BlokkenShell';
import { BrickWall } from './BrickWall';
import { blokLanguage, setBlokLanguage, shortDay, t } from './lib/lang';
import {
    STUDY_EXAM_QUESTION_MAX,
    STUDY_EXAM_RECALL_QUESTIONS,
    looksLikeExamQuestion,
    type AppStudyExamRecallAsk,
    type AppStudyExamRecallErrorCode,
    type AppStudyExamRecallResult,
} from './lib/vtkContract';

/**
 * "Wat vroegen ze?" (December 2026), the port of `screens/examenvragen/[id].tsx`, `examRecall.ts` and
 * `ExamRecallCard.tsx` in the app: from an hour after your exam you type the questions you still
 * remember, one field each, and they join the live reconstruction of that course here on Burgieclan.
 * vtk.be decides when it may, gives the bricks, and keeps the questions when they cannot be added yet
 * (`lib/app-api/studyExamRecall.ts`), so this page goes through it as well and never writes itself.
 *
 * What you type stays in this browser with every key, until it is sent.
 */

const QuestionText = dynamic(() => import('./QuestionText'), { ssr: false });

const SOON_KEY = 'examens-straks';

// -----------------------------------------------------------------------------
// What this browser keeps
// -----------------------------------------------------------------------------

type Draft = {
    /** A field per question; the last one is empty, for the next. */
    questions: string[];
    /** Only for a course you typed yourself: which one it is on Burgieclan. */
    course: { id: number; name: string } | null;
};

const draftKey = (id: string) => `blokken:examenvragen:${id}`;
/** With the day: an exam that moved is a new exam. And that it did not work, you still get to read. */
const goneKey = (exam: AppStudyExamRecallAsk) => `blokken:examenvragen-weg:${exam.id}:${exam.date}${exam.refused ? ':refused' : ''}`;

/** Here at once; vtk.be hears it as soon as that works, and then the app does not ask either. */
function dismiss(exam: AppStudyExamRecallAsk): void {
    write(goneKey(exam), '1');
    forget(SOON_KEY);
    skipExamRecall(exam.id).catch(() => {});
}

/** How many characters a question is too long; 0 when it fits. */
const tooLong = (text: string) => Math.max(0, text.trim().length - STUDY_EXAM_QUESTION_MAX);

const refusedText = () =>
    t('Je vragen konden er niet meer bij. Jammer, toch bedankt.', 'Your questions could no longer be added. A pity, but thank you.');

function read(key: string): string | null {
    try {
        return window.localStorage.getItem(key);
    } catch {
        return null;
    }
}

function write(key: string, value: string | null): void {
    try {
        if (value === null) window.localStorage.removeItem(key);
        else window.localStorage.setItem(key, value);
    } catch {
        // Without storage the page still works, only without a draft.
    }
}

/** The fields as they stand: no empty ones in between, and one at the end. */
function withEmptyLast(questions: string[]): string[] {
    const filled = questions.filter((text) => text.trim() !== '');
    return filled.length < STUDY_EXAM_RECALL_QUESTIONS ? [...filled, ''] : filled;
}

function readDraft(id: string): Draft {
    try {
        const raw = JSON.parse(read(draftKey(id)) ?? 'null') as Partial<Draft> | null;
        const questions = Array.isArray(raw?.questions) ? raw.questions.filter((text): text is string => typeof text === 'string') : [];
        return { questions: withEmptyLast(questions), course: raw?.course ?? null };
    } catch {
        return { questions: [''], course: null };
    }
}

function saveDraft(id: string, draft: Draft): void {
    const empty = draft.course === null && draft.questions.every((text) => text.trim() === '');
    write(draftKey(id), empty ? null : JSON.stringify(draft));
}

function problemOf(error: unknown): string {
    const texts: Partial<Record<string, string>> = {
        NOT_FOUND: t('Dit examen staat niet meer in je planning.', 'This exam is no longer in your planning.'),
        EARLY: t('Je examen is nog bezig. Kom daarna terug.', 'Your exam is still going. Come back afterwards.'),
        CLOSED: t('Dit examen is te lang geleden.', 'This exam was too long ago.'),
        NO_COURSE: t('Dit vak staat niet op Burgieclan. Kies een ander.', 'This course is not on Burgieclan. Choose another one.'),
        NO_QUESTION: t('Er zit iets bij dat geen vraag lijkt.', 'Something in there does not look like a question.'),
        TOO_LONG: t('Een van je vragen is te lang. Splits ze in twee.', 'One of your questions is too long. Split it in two.'),
        LOCKED: t('De examenvragen van deze periode zijn afgesloten.', 'The exam questions of this period are closed.'),
    } satisfies Record<AppStudyExamRecallErrorCode, string>;
    // A 404 arrives without its code (`handleError` in lib/backendApi.server.ts).
    const code = error instanceof BlokError ? (error.code ?? (error.status === 404 ? 'NOT_FOUND' : null)) : null;
    const known = code ? texts[code] : undefined;
    return known ?? `${messageFor(error)} ${t('Wat je typte, blijft hier staan.', 'What you typed stays here.')}`;
}

// -----------------------------------------------------------------------------
// The page
// -----------------------------------------------------------------------------

type Sent = AppStudyExamRecallResult & {
    subject: string;
    /** What was added now. */
    bricks: number;
};

export function ExamRecallPage({ id }: { id: string }) {
    const { reload } = useBlokken();
    const router = useRouter();
    // Only mounted in the browser, once the overview is there, so storage can be read on the first render.
    const [draft, setDraft] = useState<Draft>(() => readDraft(id));
    const [sending, setSending] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    const [empty, setEmpty] = useState<number[]>([]);
    const [done, setDone] = useState<Sent | null>(null);
    const courseId = draft.course?.id ?? null;
    const resource = useBlokResource(`examenvragen:${id}:${courseId ?? ''}`, () => fetchExamRecall(id, courseId));
    const { data } = resource;

    const update = (next: Draft) => {
        setDraft(next);
        saveDraft(id, next);
    };

    if (done) return <Thanks result={done} />;

    if (!data || data.state === 'early' || data.state === 'closed' || data.state === 'refused') {
        return (
            <Column>
                <Card className="grid gap-2 p-5">
                    {!data ? (
                        resource.error ? (
                            <div className="grid justify-items-center gap-3 py-4 text-center">
                                <p className="m-0 text-body text-fg-muted">{problemOf(resource.error)}</p>
                                <button type="button" className="vtk-button" onClick={() => void resource.reload()}>
                                    {t('Opnieuw proberen', 'Try again')}
                                </button>
                            </div>
                        ) : (
                            <p className="m-0 py-4 text-center text-body text-fg-muted">{t('Bezig met laden...', 'Loading...')}</p>
                        )
                    ) : (
                        <>
                            <CardTitle>{data.exam.subject}</CardTitle>
                            <p className="m-0 text-body text-fg-secondary">
                                {data.state === 'early'
                                    ? t('Je examen is nog bezig. Kom daarna terug, dan staat dit voor je klaar. Succes!', 'Your exam is still going. Come back afterwards and this will be ready for you. Good luck!')
                                    : data.state === 'refused'
                                      ? refusedText()
                                      : t('Dit kan tot een week na je examen. Bij het vak zelf kan je er nog bij schrijven.', 'You can do this until a week after your exam. On the course itself you can still add to it.')}
                            </p>
                        </>
                    )}
                </Card>
            </Column>
        );
    }

    const { exam } = data;
    const needsCourse = data.courseId === null;
    const filled = draft.questions.filter((text) => text.trim() !== '');

    const typed = (index: number, text: string) => {
        const questions = draft.questions.map((entry, at) => (at === index ? text : entry));
        // The next field comes as soon as you start in the last one; empty ones in between stay while you type.
        const room = questions.filter((entry) => entry.trim() !== '').length < STUDY_EXAM_RECALL_QUESTIONS;
        if (questions[questions.length - 1].trim() !== '' && room) questions.push('');
        update({ ...draft, questions });
        setEmpty((previous) => previous.filter((at) => at !== index));
        setProblem(null);
    };

    const send = async () => {
        if (sending) return;
        const tidy = withEmptyLast(draft.questions);
        const saysNothing = tidy.flatMap((text, index) => (text.trim() !== '' && !looksLikeExamQuestion(text) ? [index] : []));
        update({ ...draft, questions: tidy });
        setEmpty(saysNothing);
        if (saysNothing.length > 0 || tidy.some(tooLong)) return;
        setProblem(null);
        setSending(true);
        try {
            const result = await sendExamRecall(id, {
                questions: tidy.map((text) => text.trim()).filter((text) => text !== ''),
                ...(courseId === null ? {} : { courseId }),
            });
            write(draftKey(id), null);
            forget(SOON_KEY);
            forget(`examenvragen:${id}:${courseId ?? ''}`);
            setDone({
                ...result,
                subject: exam.subject,
                // `coins` is what this exam gave in total; for a later question that is what you already had.
                bricks: Math.max(0, result.coins - data.earned),
            });
            void reload();
        } catch (error) {
            setProblem(problemOf(error));
        } finally {
            setSending(false);
        }
    };

    return (
        <Column>
            <div className="flex items-start gap-4">
                <div className="min-w-0 flex-1">
                    <h1 className="m-0 text-title-lg font-semibold text-page-title">{exam.subject}</h1>
                    <p className="m-0 mt-0.5 text-small text-fg-muted">{exam.time ? `${shortDay(exam.date)}, ${exam.time.replace(/^0(\d)/, '$1')}` : shortDay(exam.date)}</p>
                    <p className="m-0 mt-2 text-body text-fg-secondary">
                        {data.state === 'sent'
                            ? t('Je vragen staan erbij. Weet je er nog een?', 'Your questions are in. Do you remember another one?')
                            : t('Typ wat je nog weet. Een halve vraag helpt ook.', 'Type what you still remember. Half a question helps too.')}
                    </p>
                </div>
                {exam.coins > 0 ? <Coins amount={exam.coins} prefix="+" size={34} /> : null}
            </div>

            {data.state === 'waiting' ? (
                <p role="status" className="m-0 flex items-center gap-3 rounded-card bg-surface-muted px-4 py-3 text-small text-fg-secondary">
                    <Hourglass className="size-4 shrink-0" aria-hidden="true" />
                    {t('Je vorige vragen worden nog toegevoegd. Je hoeft niets te doen.', 'Your earlier questions are still being added. You do not have to do anything.')}
                </p>
            ) : null}

            {needsCourse || draft.course ? <PickCourse chosen={draft.course} onChoose={(course) => update({ ...draft, course })} /> : null}

            <form
                className="grid gap-3"
                onSubmit={(event) => {
                    event.preventDefault();
                    void send();
                }}
            >
                {draft.questions.map((text, index) => (
                    <Question key={index} number={index + 1} value={text} empty={empty.includes(index)} onChange={(next) => typed(index, next)} />
                ))}
                {problem ? (
                    <p role="alert" className="m-0 text-body text-danger-text">
                        {problem}
                    </p>
                ) : null}
                <button type="submit" className="vtk-button vtk-button-primary w-full justify-center" disabled={sending || filled.length === 0 || (needsCourse && !draft.course)}>
                    {sending ? t('Versturen...', 'Sending...') : t('Verstuur', 'Send')}
                </button>
                {data.state === 'open' && filled.length === 0 ? (
                    <button
                        type="button"
                        className="justify-self-center px-4 py-2 text-body text-fg-muted underline underline-offset-3 hover:text-fg"
                        onClick={() => {
                            dismiss(exam);
                            router.push(localizedHref('/blokken', blokLanguage()));
                        }}
                    >
                        {t('Ik weet niets meer', 'I do not remember anything')}
                    </button>
                ) : null}
            </form>
            {data.others && data.others.total > 0 ? <Others questions={data.others.questions} total={data.others.total} /> : null}
            <Hint className="text-center">
                {t(
                    'Iedereen ziet ze bij het vak, zonder je naam. Een formule zet je tussen dollartekens: $x^2$.',
                    'Everyone sees them with the course, without your name. Put a formula between dollar signs: $x^2$.',
                )}
            </Hint>
        </Column>
    );
}

function Column({ children }: { children: React.ReactNode }) {
    return <div className="mx-auto grid w-full max-w-2xl gap-4">{children}</div>;
}

function Question({ number, value, empty, onChange }: { number: number; value: string; empty: boolean; onChange: (text: string) => void }) {
    const area = useRef<HTMLTextAreaElement>(null);
    // As tall as what is in it.
    useLayoutEffect(() => {
        const element = area.current;
        if (!element) return;
        element.style.height = '0px';
        element.style.height = `${element.scrollHeight}px`;
    }, [value]);
    const label = t(`Vraag ${number}`, `Question ${number}`);
    const hint = `examenvraag-${number}`;
    // Too long is said while you type or paste; cutting it off would silently drop what you wrote.
    const over = tooLong(value);
    const wrong = over
        ? t(`${over} ${over === 1 ? 'teken' : 'tekens'} te lang. Splits dit in twee vragen.`, `${over} ${over === 1 ? 'character' : 'characters'} too long. Split this in two questions.`)
        : empty
          ? t('Hier kan een ander niets mee. Typ wat er gevraagd werd, of laat dit leeg.', 'This does not help anyone else. Type what was asked, or leave this empty.')
          : null;
    return (
        <label className={cn('vtk-panel flex cursor-text gap-3 p-4 focus-within:border-primary focus-within:ring-1 focus-within:ring-primary', wrong && 'border-danger')}>
            <span
                aria-hidden="true"
                className={cn(
                    'flex size-6 shrink-0 items-center justify-center rounded-full text-small font-semibold',
                    value.trim() === '' ? 'bg-surface-muted text-fg-muted' : 'bg-vtk-yellow text-neutral-950',
                )}
            >
                {number}
            </span>
            <span className="min-w-0 flex-1">
                <textarea
                    ref={area}
                    rows={1}
                    value={value}
                    onChange={(event) => onChange(event.target.value)}
                    aria-label={label}
                    aria-invalid={wrong !== null || undefined}
                    aria-describedby={wrong ? hint : undefined}
                    placeholder={number === 1 ? t('Welke vraag weet je nog?', 'Which question do you remember?') : t('Nog een vraag', 'Another question')}
                    className="block w-full resize-none overflow-hidden border-0 bg-transparent p-0 text-title leading-6 text-fg placeholder:text-fg-muted focus:ring-0 focus:outline-none"
                />
                {wrong ? (
                    <span id={hint} role="status" className="mt-1 block text-small text-danger-text">
                        {wrong}
                    </span>
                ) : null}
            </span>
        </label>
    );
}

/** What is already there, below the fields and closed: first you type yourself, then you can see what is missing. */
function Others({ questions, total }: { questions: string[]; total: number }) {
    const [open, setOpen] = useState(false);
    return (
        <section className="rounded-card bg-surface-muted px-4">
            <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-11 w-full items-center justify-between text-left text-body font-semibold text-fg">
                {total === 1 ? t('Er staat al 1 vraag', '1 question is already in') : t(`Er staan al ${total} vragen`, `${total} questions are already in`)}
                <ChevronDown className={cn('size-4 text-fg-muted transition-transform', open && 'rotate-180')} aria-hidden="true" />
            </button>
            {open ? (
                <ul className="m-0 list-none divide-y divide-border p-0 pb-1">
                    {questions.map((text, index) => (
                        <li key={index} className="py-2 text-small break-words text-fg-secondary">
                            <QuestionText text={text} />
                        </li>
                    ))}
                </ul>
            ) : null}
        </section>
    );
}

/** Only for a course you typed yourself in your planner: which one is it here? */
function PickCourse({ chosen, onChoose }: { chosen: Draft['course']; onChoose: (course: Draft['course']) => void }) {
    const [query, setQuery] = useState('');
    const { courses, isSearching, failed } = useCourseSearch(query, 6);
    if (chosen) {
        return (
            <div className="vtk-panel flex items-center gap-3 px-4 py-3">
                <Check className="size-4 shrink-0 text-success-text" aria-hidden="true" />
                <span className="min-w-0 flex-1 text-body font-semibold text-fg">{chosen.name}</span>
                <button type="button" className="vtk-button vtk-button-sm" onClick={() => onChoose(null)}>
                    {t('Wijzig', 'Change')}
                </button>
            </div>
        );
    }
    return (
        <div className="grid gap-2">
            <label htmlFor="examenvragen-vak" className="text-body font-semibold text-fg">
                {t('Welk vak is dit op Burgieclan?', 'Which course is this on Burgieclan?')}
            </label>
            <input
                id="examenvragen-vak"
                className="vtk-input w-full"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                autoComplete="off"
                placeholder={t('Zoek op naam of code', 'Search by name or code')}
            />
            {query.trim() === '' || isSearching ? null : failed ? (
                <Hint>{t('Zoeken lukt nu even niet.', 'Searching does not work right now.')}</Hint>
            ) : courses.length === 0 ? (
                <Hint>{t('Geen vak gevonden.', 'No course found.')}</Hint>
            ) : (
                <ul className="vtk-panel m-0 list-none divide-y divide-border p-0">
                    {courses.map((course) => {
                        const name = courseTitle(course);
                        return (
                            <li key={course.id}>
                                <button type="button" className="flex w-full items-baseline justify-between gap-3 px-4 py-2.5 text-left hover:bg-surface-hover" onClick={() => onChoose({ id: Number(course.id), name })}>
                                    <span className="min-w-0 text-body text-fg">{name}</span>
                                    <span className="shrink-0 text-small text-fg-muted">{course.code}</span>
                                </button>
                            </li>
                        );
                    })}
                </ul>
            )}
        </div>
    );
}

/** After sending: your bricks, or the promise that they will follow. */
function Thanks({ result }: { result: Sent }) {
    const { overview } = useBlokken();
    const you = overview.groups.flatMap((group) => group.members).find((member) => member.isYou) ?? null;
    const waiting = result.state === 'waiting';
    const { count, subject } = result;
    // Nobody goes anywhere, so a screen reader only notices this page when the focus moves to it.
    const title = useRef<HTMLHeadingElement>(null);
    useEffect(() => title.current?.focus(), []);
    return (
        <div className="mx-auto grid w-full max-w-md justify-items-center gap-6 overflow-x-clip py-2 text-center">
            {!waiting && result.bricks > 0 ? (
                <BrickWall amount={result.bricks} you={you} />
            ) : (
                <span className="mt-6 flex size-20 items-center justify-center rounded-full bg-surface-muted text-page-title">
                    {waiting ? <Hourglass className="size-8" aria-hidden="true" /> : <Check className="size-9" aria-hidden="true" />}
                </span>
            )}
            <div className="grid gap-2">
                <h1 ref={title} tabIndex={-1} aria-describedby="examenvragen-bedankt" className="focus:outline-none m-0 text-title-lg font-semibold text-page-title">{waiting ? t('We houden ze bij', 'We are keeping them') : t('Bedankt!', 'Thank you!')}</h1>
                <p id="examenvragen-bedankt" className="m-0 text-body text-fg-secondary">
                    {!waiting && result.bricks > 0 ? <span className="sr-only">{t(`Je kreeg ${result.bricks} bakstenen. `, `You got ${result.bricks} bricks. `)}</span> : null}
                    {waiting
                        ? `${t('Ze toevoegen lukt nu even niet. We proberen het vanzelf opnieuw.', 'Adding them does not work right now. We will try again by ourselves.')} ${
                              result.coming > 0
                                  ? t(
                                        `Lukt het, dan krijg je ${result.coming} bakstenen. Lukt het niet, dan zeggen we het in je planning.`,
                                        `If it works, you get ${result.coming} bricks. If not, we will tell you in your planner.`,
                                    )
                                  : t('Lukt het niet, dan zeggen we het in je planning.', 'If it does not work, we will tell you in your planner.')
                          }`
                        : count === 1
                          ? t(`Je vraag staat nu bij ${subject}. Volgend jaar is iemand je dankbaar.`, `Your question is now with ${subject}. Someone will thank you next year.`)
                          : t(`Je ${count} vragen staan nu bij ${subject}. Volgend jaar is iemand je dankbaar.`, `Your ${count} questions are now with ${subject}. Someone will thank you next year.`)}
                </p>
            </div>
            <div className="flex flex-wrap justify-center gap-2">
                <Link href="/blokken" className="vtk-button vtk-button-primary">
                    {t('Klaar', 'Done')}
                </Link>
                {result.url ? (
                    <a href={result.url} className="vtk-button">
                        {t('Bekijk ze', 'See them')}
                    </a>
                ) : null}
            </div>
        </div>
    );
}

// -----------------------------------------------------------------------------
// The quiet place: where your exams are
// -----------------------------------------------------------------------------

/** Two exams of one course on a day (theory and exercises) are told apart by their hour. */
function hourOf(exam: AppStudyExamRecallAsk, all: AppStudyExamRecallAsk[]): string {
    const twin = all.some((other) => other.id !== exam.id && other.date === exam.date && other.subject === exam.subject);
    return twin && exam.time ? `, ${exam.time.replace(/^0(\d)/, '$1')}` : '';
}

/**
 * In the Blok tab of the study planner, for a week after an exam you did not send anything for yet
 * (`recall`). The cross puts it away in this browser. Nothing to ask, nothing here.
 */
export function ExamRecallCard({ className }: { className?: string }) {
    const { i18n } = useTranslation();
    // Outside BlokkenShell, so the language is set here.
    setBlokLanguage(i18n.language);
    const [exams, setExams] = useState<AppStudyExamRecallAsk[]>([]);
    useEffect(() => {
        let live = true;
        fetchStudyExamsSoon().then(
            (soon) => live && setExams((soon.recall ?? []).filter((exam) => read(goneKey(exam)) === null)),
            () => {},
        );
        return () => {
            live = false;
        };
    }, [i18n.language]);
    if (exams.length === 0) return null;
    return (
        <section aria-label={t('Wat vroegen ze?', 'What did they ask?')} className={cn('vtk-panel divide-y divide-border', className)}>
            {exams.map((exam) => (
                <div key={exam.id} className="flex items-center gap-2 pr-3">
                    {exam.refused ? (
                        <p className="m-0 min-w-0 flex-1 px-4 py-3">
                            <span className="block text-body font-semibold text-fg">{exam.subject}</span>
                            <span className="block text-small text-fg-muted">{refusedText()}</span>
                        </p>
                    ) : (
                        <Link href={`/blokken/examenvragen/${encodeURIComponent(exam.id)}`} className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3 no-underline hover:bg-surface-hover">
                            <span className="min-w-0 flex-1">
                                <span className="block text-body font-semibold text-fg">{t(`Wat vroegen ze op ${exam.subject}${hourOf(exam, exams)}?`, `What did they ask on ${exam.subject}${hourOf(exam, exams)}?`)}</span>
                                <span className="block text-small text-fg-muted">{t('Typ wat je nog weet, dan heeft iedereen er volgend jaar iets aan.', 'Type what you still remember, so everyone can use it next year.')}</span>
                            </span>
                            {exam.coins > 0 ? <Coins amount={exam.coins} prefix="+" /> : null}
                            <ChevronRight className="size-4 shrink-0 text-fg-muted" aria-hidden="true" />
                        </Link>
                    )}
                    <button
                        type="button"
                        aria-label={exam.refused ? t('Begrepen', 'Got it') : t(`Niet voor ${exam.subject}${hourOf(exam, exams)}`, `Not for ${exam.subject}${hourOf(exam, exams)}`)}
                        className="inline-flex size-8 shrink-0 items-center justify-center rounded-full text-fg-muted hover:bg-surface-hover hover:text-fg"
                        onClick={() => {
                            dismiss(exam);
                            setExams((previous) => previous.filter((entry) => entry.id !== exam.id));
                        }}
                    >
                        <X className="size-4" aria-hidden="true" />
                    </button>
                </div>
            ))}
        </section>
    );
}
