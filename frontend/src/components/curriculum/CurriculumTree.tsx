'use client';

import TableFavoriteAllButton from '@/components/courses/TableFavoriteAllButton';
import ProfessorDiv from '@/components/coursepage/ProfessorDiv';
import { buildTree, filterTree, openAtFirst, treeKeys, uniqueCourses, type TreeNode } from '@/utils/curriculumTree';
import ApiPrefetchLink from '@/components/ui/ApiPrefetchLink';
import Collapse from '@/components/ui/Collapse';
import DownloadButton from '@/components/ui/DownloadButton';
import FavoriteButton from '@/components/ui/FavoriteButton';
import Input from '@/components/ui/Input';
import { cn } from '@/lib/utils';
import type { Course, Module } from '@/types/entities';
import { curriculumHref } from '@/components/curriculum/curriculumLinks';
import { rememberBranch } from '@/utils/curriculumBranch';
import { courseTitle } from '@/utils/courseName';
import { searchCourses } from '@/utils/courseSearch';
import { ChevronRight, Search, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

interface CurriculumTreeProps {
    /** Names this page in the memory below. */
    page: string;
    modules?: Module[];
    /** The courses this page's own module teaches, above the groups below it. */
    courses?: Course[];
    /** The module those courses hang under, so a course page knows which branch it was opened from. */
    moduleId?: number;
}

interface View {
    open: ReadonlySet<string>;
    query: string;
}

/**
 * What was open on each page, for as long as the tab lives: back from a course, the list stands as
 * it was left. Only ever written from a click or a keystroke, so never on the server, where it
 * would be shared between readers.
 */
const lastViews = new Map<string, View>();

const CARD = 'overflow-clip rounded-control border border-border bg-surface';

/** The download button beside the title of a programme or module; only its icon on a phone. */
export const TITLE_DOWNLOAD = 'vtk-button-sm shrink-0 max-sm:[&>span]:sr-only';

const NOTHING_CLOSED: ReadonlySet<string> = new Set();

const toggled = (keys: ReadonlySet<string>, key: string) => {
    const next = new Set(keys);
    if (!next.delete(key)) next.add(key);
    return next;
};

/**
 * Everything below a programme or a module on one page: each group a grey section that opens in
 * place, with white cards for what is inside it and a filter over all of it.
 */
export default function CurriculumTree({ page, modules, courses, moduleId }: CurriculumTreeProps) {
    const { t } = useTranslation();
    const tree = useMemo(() => buildTree(modules ?? []), [modules]);
    const own = useMemo(() => courses ?? [], [courses]);

    const [view, setView] = useState<View>(() => lastViews.get(page) ?? {
        open: new Set(own.length > 0 ? [] : openAtFirst(tree)),
        query: '',
    });
    const show = (next: View) => {
        lastViews.set(page, next);
        setView(next);
    };
    // While filtering everything found is open; what the reader closes there is kept apart, so
    // clearing the filter brings the list back as it was.
    const [closedInFilter, setClosedInFilter] = useState(NOTHING_CLOSED);

    const query = view.query.trim();
    const found = useMemo(() => {
        if (!query) return null;
        const matches = searchCourses(uniqueCourses(tree, own), query);
        return new Set(matches.map((course) => course.id));
    }, [query, tree, own]);
    const shownTree = useMemo(() => (found ? filterTree(tree, found) : tree), [tree, found]);
    const shownOwn = found ? own.filter((course) => found.has(course.id)) : own;

    if (tree.length === 0 && own.length === 0) {
        return <div className="vtk-panel vtk-empty mt-6">{t('curriculum-navigator.no-courses-in-module')}</div>;
    }

    const search = (value: string) => {
        setClosedInFilter(NOTHING_CLOSED);
        show({ ...view, query: value });
    };
    const isOpen = (key: string) => (found ? !closedInFilter.has(key) : view.open.has(key));
    const toggle = (key: string) => {
        if (found) setClosedInFilter(toggled(closedInFilter, key));
        else show({ ...view, open: toggled(view.open, key) });
    };
    const setAll = (open: boolean) => {
        if (found) setClosedInFilter(open ? NOTHING_CLOSED : new Set(treeKeys(shownTree)));
        else show({ ...view, open: new Set(open ? treeKeys(tree) : []) });
    };
    const shared = { isOpen, toggle, filtered: found !== null };

    return (
        <div className="mt-6">
            <div className="mb-4 flex flex-wrap items-center gap-2">
                <div className="relative w-full sm:w-auto sm:max-w-[420px] sm:flex-1">
                    <Input
                        type="text"
                        aria-label={t('curriculum-navigator.filter-placeholder')}
                        placeholder={t('curriculum-navigator.filter-placeholder')}
                        value={view.query}
                        onChange={(event) => search(event.target.value)}
                        onKeyDown={(event) => { if (event.key === 'Escape') search(''); }}
                        icon={Search}
                    />
                    {view.query && (
                        <button
                            type="button"
                            onClick={() => search('')}
                            className="absolute inset-y-0 right-2 my-auto grid size-6 place-items-center rounded-[6px] text-icon transition-colors hover:bg-neutral-150 hover:text-fg"
                            title={t('curriculum-navigator.clear-search')}
                            aria-label={t('curriculum-navigator.clear-search')}
                        >
                            <X size={14} aria-hidden="true" />
                        </button>
                    )}
                </div>
                {shownTree.length > 0 && (
                    <div className="flex gap-2 sm:ml-auto">
                        <button type="button" className="vtk-button" onClick={() => setAll(true)}>
                            {t('curriculum-navigator.expand-all')}
                        </button>
                        <button type="button" className="vtk-button" onClick={() => setAll(false)}>
                            {t('curriculum-navigator.collapse-all')}
                        </button>
                    </div>
                )}
            </div>

            <div className="grid gap-3">
                {shownOwn.length > 0 && (
                    <div className={CARD}>
                        <CourseTable courses={shownOwn} moduleId={moduleId} />
                    </div>
                )}
                {shownTree.map((node) => <Section key={node.key} node={node} {...shared} />)}
            </div>

            <p className="sr-only" role="status">
                {found ? t('curriculum-navigator.meta-courses-count', { count: found.size }) : ''}
            </p>
            {found?.size === 0 && (
                <div className="vtk-panel vtk-empty">{t('curriculum-navigator.no-courses')}</div>
            )}
        </div>
    );
}

interface NodeProps {
    node: TreeNode;
    isOpen: (key: string) => boolean;
    toggle: (key: string) => void;
    filtered: boolean;
}

/** A group directly under the page: grey, with its courses and groups as white cards inside. */
function Section(props: NodeProps) {
    const { node, isOpen } = props;
    const open = isOpen(node.key);

    return (
        <section className="rounded-[14px] bg-surface-muted dark:bg-surface-raised px-1.5 sm:px-2">
            <NodeHeader {...props} open={open} level="section" />
            <Collapse open={open} id={contentId(node)}>
                <div className="grid gap-2 pb-1.5 sm:pb-2">
                    {node.courses.length > 0 && (
                        <div className={CARD}>
                            <CourseTable courses={node.courses} moduleId={node.module.id} />
                        </div>
                    )}
                    {node.children.map((child) => <Card key={child.key} {...props} node={child} />)}
                </div>
            </Collapse>
        </section>
    );
}

function Card(props: NodeProps) {
    const { node, isOpen } = props;
    const open = isOpen(node.key);

    return (
        <section className={CARD}>
            <NodeHeader {...props} open={open} level="card" />
            <Collapse open={open} id={contentId(node)}>
                <NodeContent {...props} />
            </Collapse>
        </section>
    );
}

/** What is inside a card, however deep: the courses, then each deeper group under a grey strip. */
function NodeContent(props: NodeProps) {
    const { node, isOpen } = props;

    return (
        <>
            {node.courses.length > 0 && (
                <div className="border-t border-border">
                    <CourseTable courses={node.courses} moduleId={node.module.id} />
                </div>
            )}
            {node.children.map((child) => {
                const open = isOpen(child.key);
                return (
                    <section key={child.key} className="border-t border-border">
                        <NodeHeader {...props} node={child} open={open} level="strip" />
                        <Collapse open={open} id={contentId(child)}>
                            <NodeContent {...props} node={child} />
                        </Collapse>
                    </section>
                );
            })}
        </>
    );
}

const contentId = (node: TreeNode) => `group-${node.key}`;

const LEVELS = {
    section: { row: 'min-h-15 px-2.5 sm:px-3', name: 'text-[17px] leading-6', chevron: 'size-4.5' },
    card: { row: 'min-h-13.5 px-3 sm:px-5', name: 'text-[15px] leading-5', chevron: 'size-4' },
    strip: { row: 'min-h-11 bg-surface-muted dark:bg-surface-raised px-3 sm:px-5', name: 'text-small', chevron: 'size-3.5' },
} as const;

function NodeHeader({ node, open, level, toggle, filtered }: NodeProps & { open: boolean; level: keyof typeof LEVELS }) {
    const { t } = useTranslation();
    const { module, count, credits } = node;
    const style = LEVELS[level];
    const Heading = level === 'section' ? 'h2' : level === 'card' ? 'h3' : 'h4';
    const meta = [
        t('curriculum-navigator.meta-courses-count', { count }),
        // A part of the courses says nothing about how many credits the group is worth.
        credits !== null && !filtered ? `${credits} ${t('curriculum-navigator.credits-short')}` : null,
    ].filter(Boolean).join(' · ');

    return (
        <div className={cn('group/row relative flex items-center gap-2', style.row)}>
            <Heading className="m-0 flex min-w-0 flex-1 self-stretch">
                <button
                    type="button"
                    onClick={() => toggle(node.key)}
                    aria-expanded={open}
                    aria-controls={contentId(node)}
                    // The whole row answers, also beside the words.
                    className="flex min-w-0 flex-1 items-center gap-2.5 py-2 text-left after:absolute after:inset-0"
                >
                    <ChevronRight
                        className={cn('shrink-0 text-icon transition-transform motion-reduce:transition-none', style.chevron, open && 'rotate-90')}
                        aria-hidden="true"
                    />
                    <span className="min-w-0 flex-1">
                        <span className={cn('block font-semibold text-primary-text', style.name)}>{module.name}</span>
                        <span className="block text-caption font-normal text-fg-muted tabular sm:hidden">{meta}</span>
                    </span>
                    <span className="hide-on-hover hidden shrink-0 text-small font-normal text-fg-muted tabular sm:block">{meta}</span>
                </button>
            </Heading>
            {/* Takes the place of the count under the mouse; on a touch screen it stands beside it. */}
            <div className="reveal-on-hover z-[1] flex shrink-0 items-center gap-0.5 [@media(hover:hover)]:absolute [@media(hover:hover)]:right-2 sm:[@media(hover:hover)]:right-3">
                {node.courses.length > 0 && <TableFavoriteAllButton courses={node.courses} className="max-sm:hidden" />}
                <DownloadButton modules={[module]} className="size-7" />
                <FavoriteButton itemId={module.id} itemType="module" size={16} className="vtk-icon-button size-7" />
            </div>
        </div>
    );
}

function CourseTable({ courses, moduleId }: { courses: Course[]; moduleId?: number }) {
    const { t } = useTranslation();

    return (
        <div role="table" aria-label={t('courses')}>
            <div role="row" className="sr-only">
                <span role="columnheader">{t('curriculum-navigator.course')}</span>
                <span role="columnheader">{t('curriculum-navigator.code')}</span>
                <span role="columnheader">{t('curriculum-navigator.credits')}</span>
                <span role="columnheader">{t('curriculum-navigator.semester')}</span>
                <span role="columnheader">{t('course-page.teachers')}</span>
                <span role="columnheader">{t('curriculum-navigator.actions')}</span>
            </div>
            <div className="vtk-rows" role="rowgroup">
                {courses.map((course) => <CourseLine key={course.id} course={course} moduleId={moduleId} />)}
            </div>
        </div>
    );
}

function CourseLine({ course, moduleId }: { course: Course; moduleId?: number }) {
    const { t, i18n } = useTranslation();
    const semesters = course.semesters ?? [];
    const when = semesters.length > 1 ? t('curriculum-navigator.whole-year') : semesters[0];

    return (
        <div
            role="row"
            className="relative flex min-h-12 items-center gap-3 py-1.5 pr-1.5 pl-3 transition-colors hover:bg-surface-hover sm:pr-3 sm:pl-5"
        >
            <div role="cell" className="min-w-0 flex-1">
                <ApiPrefetchLink
                    href={curriculumHref.course(course)}
                    apiEndpoints={[
                        `/api/courses/${course.id}`,
                        `/api/document_categories?lang=${i18n.language}`,
                        `/api/comment_categories?lang=${i18n.language}`,
                        `/api/courses/${course.id}/ratings`,
                    ]}
                    // The branch the reader walked, so the course page's breadcrumb names the
                    // programme they came from rather than whichever one lists the course first.
                    onClick={moduleId === undefined ? undefined : () => rememberBranch(course.id, moduleId)}
                    className="block text-body font-medium text-fg after:absolute after:inset-0 hover:underline sm:truncate"
                >
                    {courseTitle(course) ?? course.code}
                </ApiPrefetchLink>
            </div>
            <div role="cell" className="hidden w-18 shrink-0 text-small text-fg-muted tabular sm:block">{course.code}</div>
            <div role="cell" className="w-10 shrink-0 text-right text-small font-semibold whitespace-nowrap text-primary-text tabular">
                {course.credits !== undefined && `${course.credits} ${t('curriculum-navigator.credits-short')}`}
            </div>
            <div role="cell" className="hidden w-20 shrink-0 text-small text-fg-muted md:block">{when}</div>
            <div role="cell" className="relative z-[1] hidden w-20 shrink-0 -space-x-1 hover:z-50 lg:flex">
                {course.professors?.map((unumber, index) => (
                    <ProfessorDiv key={unumber} unumber={unumber} index={index} size={24} linkToProfile={false} />
                ))}
            </div>
            <div role="cell" className="relative z-[1] flex shrink-0 items-center gap-0.5">
                <DownloadButton courses={[course]} className="size-7" />
                <FavoriteButton itemId={course.id} itemType="course" size={16} className="vtk-icon-button size-7" />
            </div>
        </div>
    );
}
