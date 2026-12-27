import {
    CourseSearchResult,
    DocumentSearchResult,
    ExamQuestionSearchResult,
    ModuleSearchResult,
    ProgramSearchResult
} from "@/components/search/SearchResult";
import { useApi } from '@/hooks/useApi';
import { loadCourseIndex, useCourseSearch } from '@/hooks/useCourseSearch';
import type { Course, Document, ExamQuestionSearchHit, Module, Program } from '@/types/entities';
import {
    convertToCourse,
    convertToDocument,
    convertToExamQuestionSearchHit,
    convertToModule,
    convertToProgram,
} from '@/utils/convertToEntity';
import { Combobox, ComboboxInput, ComboboxOption, ComboboxOptions, Dialog, DialogBackdrop, DialogPanel } from '@headlessui/react';
import {
    BookOpen,
    ChevronRight,
    FileText,
    GraduationCap,
    Layers,
    LoaderCircle,
    NotebookPen,
    Search as SearchIcon,
    SearchX,
    TriangleAlert,
    X,
    type LucideIcon,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useFeature } from '@/components/FeaturesContext';
import { localizedHref } from '@/components/ui/Link';
import { Bone } from '@/components/loading/LoadingPage';
import { useUser } from '@/components/UserContext';
import { cn } from '@/lib/utils';
import { sortCoursesByName } from '@/utils/courseName';
import { i18nConfig } from '../../../i18nConfig';

type SearchPopupProps = {
    open: boolean;
    setOpen: (open: boolean) => void;
};

type SearchResults = {
    courses: Course[];
    modules: Module[];
    programs: Program[];
    documents: Document[];
    examQuestions: ExamQuestionSearchHit[];
};

const NO_RESULTS: SearchResults = { courses: [], modules: [], programs: [], documents: [], examQuestions: [] };

type SearchApiResponse = Partial<Record<keyof SearchResults, unknown[]>>;

/** From how many letters on documents, modules and the rest are searched too; courses from one. */
const SERVER_MIN_LENGTH = 3;
const MAX_COURSES = 50;
/** The server stops at this many of each kind. */
const MAX_FROM_SERVER = 20;
/** How many of each kind stand under "Everything"; the rest is one key or click away. */
const PREVIEW = 4;

type Kind = keyof SearchResults;
type Scope = 'all' | Kind;

/** What there is to search, in the order of the buttons and of the groups under "Everything". */
const KINDS: { kind: Kind; icon: LucideIcon; label: string }[] = [
    { kind: 'courses', icon: BookOpen, label: 'courses' },
    { kind: 'documents', icon: FileText, label: 'documents' },
    { kind: 'examQuestions', icon: NotebookPen, label: 'search.exam_questions' },
    { kind: 'programs', icon: GraduationCap, label: 'programs' },
    { kind: 'modules', icon: Layers, label: 'modules' },
];

const LOCALE_PREFIX = new RegExp(`^/(?:${i18nConfig.locales.join('|')})(?=/|$)`);

/**
 * Whether a result only moves within the page you are on, like a question of the exam you have
 * open. Results link without a locale; the address bar may have one (`/en/...`).
 */
function isOnThisPage(redirect: string): boolean {
    const target = new URL(redirect, window.location.href);
    const current = window.location.pathname.replace(LOCALE_PREFIX, '') || '/';
    return target.hash !== '' && target.pathname === current;
}

type Choice = { redirect: string } | { scope: Scope };

export default function SearchPopup({ open, setOpen }: SearchPopupProps) {
    const [query, setQuery] = useState('');
    const [scope, setScope] = useState<Scope>('all');
    const inputRef = useRef<HTMLInputElement>(null);
    const listRef = useRef<HTMLDivElement>(null);
    const { user } = useUser();
    // What the server found, and for which search: until the next answer is there, the last one
    // stays, so the list does not blink with every letter.
    const [answer, setAnswer] = useState<{ query: string; items: SearchResults }>({ query: '', items: NO_RESULTS });
    const { error, isRedirecting, request } = useApi<SearchApiResponse | null>();
    const { t, i18n } = useTranslation();
    const examsEnabled = useFeature('exam_reconstructions');
    const router = useRouter();

    function convertToObjects(obj: SearchApiResponse): SearchResults {
        const items: SearchResults = { courses: [], modules: [], programs: [], documents: [], examQuestions: [] };
        obj['courses']?.forEach((course) => {
            items.courses.push(convertToCourse(course));
        });
        obj['modules']?.forEach((module) => {
            items.modules.push(convertToModule(module));
        });
        obj['programs']?.forEach((program) => {
            items.programs.push(convertToProgram(program));
        });
        obj['documents']?.forEach((document) => {
            items.documents.push(convertToDocument(document));
        });
        obj['examQuestions']?.forEach((hit) => {
            items.examQuestions.push(convertToExamQuestionSearchHit(hit));
        });
        return items;
    }

    const search = query.trim();
    const asksServer = search.length >= SERVER_MIN_LENGTH;

    // Courses are what most people look for: found in the browser, on every letter.
    const { courses: found, failed: indexFailed } = useCourseSearch(open ? search : '', MAX_COURSES);
    useEffect(() => {
        if (open) loadCourseIndex();
    }, [open]);

    useEffect(() => {
        if (!asksServer) return;
        let active = true;
        const timer = setTimeout(async () => {
            const result = await request('GET', `/api/search?searchText=${encodeURIComponent(search)}`);
            // An answer to a search that was typed over since would put back old results.
            if (active) setAnswer({ query: search, items: result ? convertToObjects(result) : NO_RESULTS });
        }, 150);

        return () => {
            active = false;
            clearTimeout(timer);
        };
    }, [search, asksServer, request]);

    const searching = asksServer && answer.query !== search;
    const items: SearchResults = asksServer ? { ...answer.items } : { ...NO_RESULTS };
    if (!indexFailed) items.courses = found;
    // With all the counts there, the last buttons can be out of view when Tab gets to them.
    const kindsRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
        kindsRef.current?.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }, [scope]);

    const hasResults = Object.values(items).some((list) => list.length > 0);

    const kinds = KINDS.filter(({ kind }) => kind !== 'examQuestions' || examsEnabled);
    const scopes: Scope[] = ['all', ...kinds.map(({ kind }) => kind)];
    const current = kinds.find(({ kind }) => kind === scope);
    const shown = kinds.filter(({ kind }) => (scope === 'all' || kind === scope) && items[kind].length > 0);
    // Before the first letter: your own courses, the ones most searches are for.
    const suggestions = search === '' && (scope === 'all' || scope === 'courses')
        ? sortCoursesByName(user?.favoriteCourses ?? [], i18n.language).slice(0, 8)
        : [];
    const tooShort = search !== '' && !asksServer && scope !== 'all' && scope !== 'courses';

    const close = () => {
        setOpen(false);
        setQuery('');
        setScope('all');
    };

    const pickScope = (next: Scope) => {
        setScope(next);
        listRef.current?.scrollTo({ top: 0 });
        inputRef.current?.focus();
    };

    const choose = (choice: Choice | null) => {
        if (!choice) return;
        if ('scope' in choice) {
            pickScope(choice.scope);
            return;
        }
        close();
        if (isOnThisPage(choice.redirect)) {
            // router.push would change only the hash, with pushState, which fires no hashchange:
            // the exam page would neither scroll to the question nor highlight it. Do what an
            // anchor does.
            window.history.pushState(null, '', new URL(choice.redirect, window.location.href).hash);
            window.dispatchEvent(new HashChangeEvent('hashchange'));
        } else {
            router.push(localizedHref(choice.redirect, i18n.language));
        }
    };

    // Caught before the combobox sees it, which would open the highlighted result on Tab.
    const onKeyDownCapture = (event: KeyboardEvent) => {
        if (event.key === 'Tab' && !event.altKey && !event.ctrlKey && !event.metaKey) {
            event.preventDefault();
            event.stopPropagation();
            const step = event.shiftKey ? -1 : 1;
            pickScope(scopes[(scopes.indexOf(scope) + step + scopes.length) % scopes.length]);
        } else if (event.key === 'Backspace' && query === '' && scope !== 'all') {
            pickScope('all');
        }
    };

    const rows = (kind: Kind, limit?: number): ReactNode => {
        switch (kind) {
            case 'courses':
                return items.courses.slice(0, limit).map((course) => <CourseSearchResult key={course.id} course={course} query={search} />);
            case 'documents':
                return items.documents.slice(0, limit).map((document) => <DocumentSearchResult key={document.id} document={document} />);
            case 'examQuestions':
                return items.examQuestions.slice(0, limit).map((hit) => <ExamQuestionSearchResult key={`${hit.examId}-${hit.uid}`} hit={hit} query={search} />);
            case 'programs':
                return items.programs.slice(0, limit).map((program) => <ProgramSearchResult key={program.id} program={program} />);
            case 'modules':
                return items.modules.slice(0, limit).map((module) => <ModuleSearchResult key={module.id} module={module} />);
        }
    };

    const label = (kind: Scope) => (kind === 'all' ? t('search.everything') : t(KINDS.find((entry) => entry.kind === kind)!.label));
    const count = (kind: Kind) => {
        const found = items[kind].length;
        return found >= (kind === 'courses' && !indexFailed ? MAX_COURSES : MAX_FROM_SERVER) ? `${found}+` : `${found}`;
    };

    let message: ReactNode = null;
    if (isRedirecting) {
        message = <Message icon={<LoaderCircle className="animate-spin" />} title={t('redirecting')} text={t('session_expired')} />;
    } else if (tooShort) {
        message = <Message icon={<SearchIcon />} title={t('search.keep_typing')} text={t('search.keep_typing_sub', { count: SERVER_MIN_LENGTH })} />;
    } else if (search === '' && suggestions.length === 0) {
        message = current
            ? <Message icon={<current.icon />} title={t('search.search_in', { kind: label(scope).toLowerCase() })} />
            : <Message icon={<SearchIcon />} title={t(examsEnabled ? 'search.info' : 'search.info_no_exams')} text={t('search.info_sub')} />;
    } else if (search !== '' && shown.length === 0 && !searching) {
        message = error && !hasResults
            ? <Message icon={<TriangleAlert />} title={t('unexpected')} text={error.message} />
            : hasResults
                ? (
                    <Message icon={<SearchX />} title={t('search.none_of_kind', { kind: label(scope).toLowerCase(), query: search })}>
                        <button type="button" className="vtk-button mt-4" onClick={() => pickScope('all')}>{t('search.search_everything')}</button>
                    </Message>
                )
                : <Message icon={<SearchX />} title={t('search.no_results')} text={t('search.no_results_sub')} />;
    } else if (search !== '' && shown.length === 0) {
        message = <ResultsSkeleton />;
    }

    return (
        <Dialog transition className="relative z-[60]" open={open} onClose={close}>
            <DialogBackdrop
                transition
                className="fixed inset-0 bg-neutral-900/45 transition-opacity data-closed:opacity-0 data-enter:duration-200 data-leave:duration-150 data-enter:ease-out data-leave:ease-in"
            />

            <div className="fixed inset-0 z-[60] w-screen overflow-y-auto p-3 sm:p-6 sm:pt-[10vh]">
                <DialogPanel
                    transition
                    className="mx-auto max-w-[720px] transform overflow-hidden rounded-panel border border-border-strong bg-surface shadow-dialog transition-all data-closed:scale-[0.98] data-closed:opacity-0 data-enter:duration-200 data-leave:duration-150 data-enter:ease-out data-leave:ease-in"
                    onKeyDownCapture={onKeyDownCapture}
                >
                    {/* Never holds a value: choosing something opens it. */}
                    <Combobox<Choice | null> value={null} onChange={choose}>
                        <div className="relative">
                            <SearchIcon className="pointer-events-none absolute top-[18px] left-5 size-5 text-icon-strong" aria-hidden="true" />
                            <ComboboxInput
                                ref={inputRef}
                                autoFocus
                                aria-label={t('search.placeholder')}
                                className="h-14 w-full border-0 bg-transparent pr-12 pl-13 text-[18px] font-medium text-fg placeholder:font-normal placeholder:text-fg-placeholder focus:ring-0"
                                placeholder={current ? t('search.search_in', { kind: label(scope).toLowerCase() }) : t('search.placeholder')}
                                // What was typed stays when the kind changes.
                                displayValue={() => query}
                                onChange={(event) => setQuery(event.target.value)}
                            />
                            {searching ? (
                                <LoaderCircle className="absolute top-[18px] right-5 size-5 animate-spin text-icon" aria-hidden="true" />
                            ) : query !== '' && (
                                <button
                                    type="button"
                                    tabIndex={-1}
                                    onClick={() => { setQuery(''); inputRef.current?.focus(); }}
                                    className="vtk-icon-button absolute top-3 right-3 size-8"
                                    title={t('curriculum-navigator.clear-search')}
                                    aria-label={t('curriculum-navigator.clear-search')}
                                >
                                    <X className="size-4" aria-hidden="true" />
                                </button>
                            )}
                        </div>

                        {/* What to search: chosen with a click or Tab, before or after typing. */}
                        <div ref={kindsRef} role="group" aria-label={t('search.what')} className="flex [scrollbar-width:none] gap-1.5 overflow-x-auto border-b border-border px-4 pb-3">
                            {scopes.map((option) => {
                                const Icon = KINDS.find(({ kind }) => kind === option)?.icon;
                                const active = option === scope;
                                const empty = option !== 'all' && search !== '' && items[option].length === 0;
                                return (
                                    <button
                                        key={option}
                                        type="button"
                                        tabIndex={-1}
                                        aria-pressed={active}
                                        onMouseDown={(event) => event.preventDefault()}
                                        onClick={() => pickScope(option)}
                                        className={cn(
                                            'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-control px-3 text-small font-medium transition-colors [&_svg]:size-4',
                                            active
                                                ? 'bg-tile-navy text-on-tile-navy [&_svg]:text-tile-navy-mark'
                                                : cn('bg-tile-soft hover:bg-surface-hover', empty ? 'text-fg-muted' : 'text-on-tile-soft'),
                                        )}
                                    >
                                        {Icon && <Icon aria-hidden="true" />}
                                        {label(option)}
                                        {option !== 'all' && !empty && search !== '' && (
                                            <span className={cn('text-caption tabular', active ? 'text-tile-navy-muted' : 'text-tile-soft-muted')}>{count(option)}</span>
                                        )}
                                    </button>
                                );
                            })}
                        </div>
                        <p className="sr-only" role="status">
                            {search !== '' && !searching ? shown.map(({ kind }) => `${label(kind)}: ${count(kind)}`).join(', ') : ''}
                        </p>

                        {message}

                        {!message && (
                            <ComboboxOptions
                                ref={listRef}
                                static
                                // Otherwise everything outside the list, the kinds above it too, stops answering clicks.
                                modal={false}
                                as="div"
                                className="max-h-[min(60vh,560px)] scroll-py-10 overflow-y-auto px-2 pb-2 focus:outline-hidden"
                            >
                                {search === '' ? (
                                    <Group icon={KINDS[0].icon} title={t('sidebar.my_courses')}>
                                        {suggestions.map((course) => <CourseSearchResult key={course.id} course={course} />)}
                                    </Group>
                                ) : shown.map(({ kind, icon }) => (
                                    <Group key={kind} icon={icon} title={label(kind)} count={count(kind)}>
                                        {rows(kind, scope === 'all' ? PREVIEW : undefined)}
                                        {scope === 'all' && items[kind].length > PREVIEW && (
                                            <ComboboxOption
                                                value={{ scope: kind }}
                                                className="flex h-9 cursor-pointer items-center gap-3 rounded-control px-3 text-small font-medium text-fg-secondary select-none data-focus:bg-tile-navy data-focus:text-on-tile-navy"
                                            >
                                                <ChevronRight className="mx-1.5 size-4" aria-hidden="true" />
                                                {t('search.show_all', { shown: count(kind) })}
                                            </ComboboxOption>
                                        )}
                                    </Group>
                                ))}
                            </ComboboxOptions>
                        )}

                        <div className="hidden items-center gap-4 border-t border-border bg-surface-muted px-4 py-2 text-caption text-fg-muted sm:flex [@media(hover:none)]:hidden" aria-hidden="true">
                            <Hint keys={['↑', '↓']}>{t('search.hint_move')}</Hint>
                            <Hint keys={['↵']}>{t('search.hint_open')}</Hint>
                            <Hint keys={['Tab']}>{t('search.hint_kind')}</Hint>
                            <span className="ml-auto"><Hint keys={['Esc']}>{t('search.hint_close')}</Hint></span>
                        </div>
                    </Combobox>
                </DialogPanel>
            </div>
        </Dialog>
    );
}

/** One kind of result; its heading stays in view while you scroll through it. */
function Group({ icon: Icon, title, count, children }: { icon: LucideIcon; title: string; count?: string; children: ReactNode }) {
    const id = useId();
    return (
        <div role="group" aria-labelledby={id}>
            <div id={id} className="sticky top-0 z-[1] flex h-10 items-center gap-2 bg-surface px-3 pt-1 text-small font-semibold text-fg">
                <Icon className="size-4 text-icon-strong" aria-hidden="true" />
                {title}
                {count && <span className="font-normal text-fg-muted tabular">{count}</span>}
            </div>
            {children}
        </div>
    );
}

function Message({ icon, title, text, children }: { icon: ReactNode; title: string; text?: string; children?: ReactNode }) {
    return (
        <div className="px-6 py-12 text-center text-body sm:px-14 [&>svg]:mx-auto [&>svg]:size-6 [&>svg]:text-icon">
            {icon}
            <p className="m-0 mt-3 font-semibold text-fg">{title}</p>
            {text && <p className="m-0 mt-1 text-fg-muted">{text}</p>}
            {children}
        </div>
    );
}

/** While the server has not answered yet: rows in the shape of what is coming. */
function ResultsSkeleton() {
    return (
        <div className="skeleton-in grid gap-2 px-5 py-4" aria-hidden="true">
            {[60, 45, 70, 52].map((width) => (
                <div key={width} className="flex h-9 items-center gap-3">
                    <Bone className="size-7 rounded-chip" />
                    <Bone className="h-3.5" style={{ width: `${width}%` }} />
                </div>
            ))}
        </div>
    );
}

function Hint({ keys, children }: { keys: string[]; children: ReactNode }) {
    return (
        <span className="inline-flex items-center gap-1">
            {keys.map((key) => <kbd key={key} className="vtk-kbd">{key}</kbd>)}
            <span className="ml-0.5">{children}</span>
        </span>
    );
}
