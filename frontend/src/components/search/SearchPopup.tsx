'use client';

import { useFeature } from '@/components/FeaturesContext';
import { RowsSkeleton } from '@/components/loading/LoadingPage';
import {
    AllCoursesResult,
    CourseSearchResult,
    DocumentSearchResult,
    ExamQuestionSearchResult,
    ModuleSearchResult,
    ProgramSearchResult,
} from '@/components/search/SearchResult';
import { localizedHref } from '@/components/ui/Link';
import { useApi } from '@/hooks/useApi';
import { useCourseIndex } from '@/hooks/useCourseIndex';
import { useOwnPrograms } from '@/hooks/useOwnPrograms';
import type { Document, ExamQuestionSearchHit } from '@/types/entities';
import { convertToDocument, convertToExamQuestionSearchHit } from '@/utils/convertToEntity';
import { searchCourses, searchModules, searchPrograms } from '@/utils/courseIndex';
import { Combobox, ComboboxInput, ComboboxOptions, Dialog, DialogBackdrop, DialogPanel } from '@headlessui/react';
import { LoaderCircle, Search as SearchIcon, SearchX, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { i18nConfig } from '../../../i18nConfig';

type SearchPopupProps = {
    open: boolean;
    setOpen: (open: boolean) => void;
};

type SearchApiResponse = Partial<Record<'documents' | 'examQuestions', unknown[]>>;

/** What only the server can find, with the search it answers. */
interface ServerResults {
    query: string;
    documents: Document[];
    examQuestions: ExamQuestionSearchHit[];
}

const NOTHING: ServerResults = { query: '', documents: [], examQuestions: [] };
/** Shorter than this and half of all documents match. */
const SERVER_MIN_LENGTH = 3;
const MAX_COURSES = 6;
const MAX_CURRICULUM = 3;
const MAX_DOCUMENTS = 6;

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

function Group({ title, children }: { title: string; children: ReactNode }) {
    return (
        <li role="presentation" className="list-none">
            <div role="presentation" className="px-2 pt-2.5 pb-1 text-caption font-semibold text-fg-muted">{title}</div>
            <ul role="presentation" className="m-0 list-none p-0 text-body text-fg">{children}</ul>
        </li>
    );
}

/**
 * The search window. Courses, programmes and modules come from the curriculum in the browser's
 * memory, so they answer on every letter from the first; each course is one row, however many
 * programmes teach it. Documents and exam questions follow from the server once typing pauses.
 */
export default function SearchPopup({ open, setOpen }: SearchPopupProps) {
    const closeRef = useRef<HTMLButtonElement>(null);
    const [query, setQuery] = useState('');
    const [server, setServer] = useState<ServerResults>(NOTHING);
    const { error, request } = useApi<SearchApiResponse | null>();
    const { t, i18n } = useTranslation();
    const { index } = useCourseIndex();
    const ownPrograms = useOwnPrograms(index);
    const examsEnabled = useFeature('exam_reconstructions');
    const router = useRouter();

    const search = useDeferredValue(query.trim());
    const local = useMemo(() => {
        if (!index || !search) return null;
        return {
            courses: searchCourses(index, search, { ownPrograms }),
            programs: searchPrograms(index, search, MAX_CURRICULUM),
            modules: searchModules(index, search, MAX_CURRICULUM),
        };
    }, [index, search, ownPrograms]);

    const asksServer = search.length >= SERVER_MIN_LENGTH;
    useEffect(() => {
        if (!open || !asksServer) return;
        let current = true;
        const timer = setTimeout(async () => {
            const result = await request('GET', `/api/search?searchText=${encodeURIComponent(search)}`);
            if (!current) return;
            setServer({
                query: search,
                documents: result?.documents?.map(convertToDocument) ?? [],
                examQuestions: result?.examQuestions?.map(convertToExamQuestionSearchHit) ?? [],
            });
        }, 200);
        return () => {
            current = false;
            clearTimeout(timer);
        };
    }, [open, asksServer, search, request]);

    const waiting = asksServer && server.query !== search;
    // The previous answer stays while the next is on its way, so the list does not jump per letter.
    const { documents, examQuestions } = asksServer ? server : NOTHING;
    const found = (local ? local.courses.length + local.programs.length + local.modules.length : 0)
        + documents.length + examQuestions.length;

    const close = () => {
        setOpen(false);
        setQuery('');
        setServer(NOTHING);
    };

    return (
        <Dialog transition className="relative z-[60]" open={open} onClose={close} aria-label={t('search.short')}>
            <DialogBackdrop
                transition
                className="fixed inset-0 bg-neutral-900/25 transition-opacity data-closed:opacity-0 data-enter:duration-200 data-leave:duration-150 data-enter:ease-out data-leave:ease-in"
            />

            <div className="fixed inset-0 z-[60] w-screen overflow-y-auto p-4 sm:p-6 sm:pt-[10vh]">
                <DialogPanel
                    transition
                    className="mx-auto max-w-[720px] transform overflow-hidden rounded-panel border border-border bg-surface shadow-dialog transition-all data-closed:scale-[0.98] data-closed:opacity-0 data-enter:duration-200 data-leave:duration-150 data-enter:ease-out data-leave:ease-in"
                >
                    <Combobox
                        onChange={(param: { redirect: string } | null) => {
                            if (!param?.redirect) return;
                            close();
                            if (isOnThisPage(param.redirect)) {
                                // router.push would change only the hash, with pushState, which
                                // fires no hashchange: the exam page would neither scroll to
                                // the question nor highlight it. Do what an anchor does.
                                window.history.pushState(null, '', new URL(param.redirect, window.location.href).hash);
                                window.dispatchEvent(new HashChangeEvent('hashchange'));
                            } else {
                                router.push(localizedHref(param.redirect, i18n.language));
                            }
                        }}
                    >
                        <div className="relative">
                            <SearchIcon className="pointer-events-none absolute top-[17px] left-4 size-[18px] text-icon" aria-hidden="true" />
                            <ComboboxInput
                                autoFocus
                                autoComplete="off"
                                className="h-[52px] w-full border-0 bg-transparent pr-20 pl-11 text-nav text-fg placeholder:text-fg-placeholder focus:ring-0"
                                placeholder={t('search.placeholder')}
                                aria-label={t('search.placeholder')}
                                onKeyDown={(event) => {
                                    // The combobox would open the marked result on Tab; only Enter does.
                                    if (event.key !== 'Tab') return;
                                    event.preventDefault();
                                    requestAnimationFrame(() => closeRef.current?.focus());
                                }}
                                onChange={(event) => setQuery(event.target.value)}
                            />
                            {waiting && (
                                <LoaderCircle className="absolute top-[17px] right-13 size-[18px] animate-spin text-icon" aria-hidden="true" />
                            )}
                            <button
                                ref={closeRef}
                                type="button"
                                onClick={close}
                                className="vtk-icon-button absolute top-2 right-2 size-9!"
                                aria-label={t('dialog.close')}
                                title={t('dialog.close')}
                            >
                                <X className="size-[18px]" aria-hidden="true" />
                            </button>
                        </div>

                        <p role="status" className="sr-only">
                            {search && !waiting && index ? t('search.found', { count: found }) : ''}
                        </p>

                        {!search ? (
                            <p className="m-0 border-t border-border px-4 py-4 text-small text-fg-muted">
                                {t(examsEnabled ? 'search.info' : 'search.info_no_exams')}
                            </p>
                        ) : found > 0 ? (
                            <ComboboxOptions
                                modal={false}
                                static
                                as="ul"
                                aria-label={t('search.results')}
                                className="m-0 max-h-[min(68vh,640px)] list-none scroll-py-2 overflow-y-auto border-t border-border p-2 pt-0 scrollbar-thin"
                            >
                                {local && local.courses.length > 0 && (
                                    <Group title={t('courses')}>
                                        {local.courses.slice(0, MAX_COURSES).map((hit) => (
                                            <CourseSearchResult key={hit.course.id} hit={hit} query={search} ownPrograms={ownPrograms} />
                                        ))}
                                        {local.courses.length > MAX_COURSES && (
                                            <AllCoursesResult query={search} count={local.courses.length} />
                                        )}
                                    </Group>
                                )}
                                {local && local.programs.length + local.modules.length > 0 && (
                                    <Group title={t('search.curriculum')}>
                                        {local.programs.map((program) => <ProgramSearchResult key={`p${program.id}`} program={program} />)}
                                        {local.modules.map((module) => (
                                            <ModuleSearchResult key={`m${module.id}`} module={module} program={index?.programOfModule.get(module.id)} />
                                        ))}
                                    </Group>
                                )}
                                {documents.length > 0 && (
                                    <Group title={t('documents')}>
                                        {documents.slice(0, MAX_DOCUMENTS).map((document) => (
                                            <DocumentSearchResult key={document.id} document={document} />
                                        ))}
                                    </Group>
                                )}
                                {examQuestions.length > 0 && (
                                    <Group title={t('search.exam_questions')}>
                                        {examQuestions.slice(0, MAX_DOCUMENTS).map((hit) => (
                                            <ExamQuestionSearchResult key={`${hit.examId}-${hit.uid}`} hit={hit} query={search} />
                                        ))}
                                    </Group>
                                )}
                            </ComboboxOptions>
                        ) : waiting || !index ? (
                            <RowsSkeleton rows={3} className="m-3" />
                        ) : (
                            <div className="border-t border-border px-6 py-10 text-center text-body sm:px-14">
                                <SearchX className="mx-auto size-5 text-icon" aria-hidden="true" />
                                <p className="m-0 mt-3 font-semibold text-fg">{error ? t('unexpected') : t('search.no_results')}</p>
                                <p className="m-0 mt-1 text-fg-muted">{error ? error.message : t('search.no_results_sub')}</p>
                            </div>
                        )}
                    </Combobox>
                </DialogPanel>
            </div>
        </Dialog>
    );
}
