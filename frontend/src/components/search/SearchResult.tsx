import { ComboboxOption } from "@headlessui/react";
import CourseTile from '@/components/ui/CourseTile';
import KindTile from '@/components/ui/KindTile';
import type { Document, ExamQuestionSearchHit } from "@/types/entities";
import { cn } from '@/lib/utils';
import { useTranslation } from 'react-i18next';
import { courseTitle, matchedAlternateTitle } from '@/utils/courseName';
import { formatExamTitle } from '@/utils/examPeriods';
import { curriculumHref } from '@/components/curriculum/curriculumLinks';
import { preloadApi } from '@/hooks/useApi';
import { programsOf, type CourseHit, type IndexModule, type IndexProgram } from '@/utils/courseIndex';
import { programQualifier, treeProgramName } from '@/utils/curriculumLabels';
import { fileLook, kindLook } from '@/utils/documentKinds';
import { ArrowRight, GraduationCap, Layers, MessageCircleQuestion } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import type { ReactNode } from 'react';
import { OutdatedMarker } from '@/components/document/OutdatedFlag';

/** Drawing formulas takes KaTeX, which only a question that may hold one is worth loading for. */
const MathText = dynamic(() => import('@/components/ui/MathText'));
const MAYBE_MATH = /[\\_^$]/;

type SearchResultProps = {
    /** What it is, in one glance: the course's tile, the kind of document. */
    icon: ReactNode;
    title: ReactNode;
    detail?: ReactNode;
    /** At the right end, e.g. how many documents a course has. */
    extra?: ReactNode;
    redirect: string;
    apiEndpoint?: string;
};

function SearchResult({ icon, title, detail, extra, redirect, apiEndpoint }: SearchResultProps) {
    const router = useRouter();
    const prefetch = () => {
        router.prefetch(redirect.split('#')[0]);
        if (apiEndpoint) preloadApi(apiEndpoint);
    };

    return (
        <ComboboxOption
            value={{ redirect, apiEndpoint }}
            onMouseEnter={prefetch}
            onFocus={prefetch}
            className="flex cursor-pointer items-center gap-3 rounded-[9px] px-2 py-2 select-none data-focus:bg-neutral-150"
        >
            {icon}
            <span className="min-w-0 flex-1">
                <span className="line-clamp-2 leading-5 font-medium">{title}</span>
                {detail && <span className="block truncate text-caption text-fg-muted">{detail}</span>}
            </span>
            {extra && <span className="shrink-0 text-small text-fg-muted tabular">{extra}</span>}
        </ComboboxOption>
    );
}

const PlainTile = ({ children }: { children: ReactNode }) => (
    <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-[9px] bg-neutral-150 text-icon-strong [&_svg]:size-[18px]">
        {children}
    </span>
);

export function CourseSearchResult({ hit, query, ownPrograms }: { hit: CourseHit; query: string; ownPrograms: ReadonlySet<number> }) {
    const { t } = useTranslation();
    const { course, equivalents } = hit;
    const alternate = matchedAlternateTitle(course, query);
    const programs = programsOf(course, ownPrograms);
    const detail = [
        alternate && t('search.also_known_as', { title: alternate }),
        programs[0] && treeProgramName(programs[0].program.name)
            + (programs.length > 1 ? ` ${t('courses-table.more-programs', { count: programs.length - 1 })}` : ''),
        equivalents.length > 0 && t('courses-table.same-count', { count: equivalents.length }),
    ].filter(Boolean).join(' · ');

    return (
        <SearchResult
            icon={<CourseTile course={course} />}
            title={courseTitle(course) || course.code}
            detail={detail}
            extra={<span className={cn(course.documentCount === 0 && 'text-fg-placeholder')}>{t('courses-table.documents', { count: course.documentCount })}</span>}
            redirect={curriculumHref.course(course)}
            apiEndpoint={`/api/courses/${course.id}`}
        />
    );
}

/** The rest of the courses, on the page that has room for them. */
export function AllCoursesResult({ query, count }: { query: string; count: number }) {
    const { t } = useTranslation();
    return (
        <SearchResult
            icon={<PlainTile><ArrowRight /></PlainTile>}
            title={t('search.all_courses', { count })}
            redirect={`/courses?q=${encodeURIComponent(query)}`}
        />
    );
}

export function ModuleSearchResult({ module, program }: { module: IndexModule; program?: IndexProgram }) {
    return (
        <SearchResult
            icon={<PlainTile><Layers /></PlainTile>}
            title={module.name}
            detail={program && treeProgramName(program.name)}
            redirect={curriculumHref.module(module)}
        />
    );
}

export function ProgramSearchResult({ program }: { program: IndexProgram }) {
    return (
        <SearchResult
            icon={<PlainTile><GraduationCap /></PlainTile>}
            title={treeProgramName(program.name)}
            detail={programQualifier(program.name)}
            redirect={curriculumHref.program(program)}
        />
    );
}

export function DocumentSearchResult({ document }: { document: Document }) {
    const { i18n } = useTranslation();
    const file = fileLook(document.filename);
    return (
        <SearchResult
            icon={<KindTile look={document.category?.name ? kindLook(document.category) : file} />}
            title={(
                <>
                    {document.name || document.filename || `Document #${document.id}`}
                    {document.outdated && <span className="ml-1.5 inline-flex align-[-2px]"><OutdatedMarker /></span>}
                </>
            )}
            detail={[courseTitle(document.course), document.category?.name, document.year].filter(Boolean).join(' · ')}
            extra={file.label}
            redirect={`/document/${document.id}`}
            apiEndpoint={`/api/documents/${document.id}?lang=${i18n.language}`}
        />
    );
}

/**
 * A question of an exam reconstruction: what matched, and below it the course and the exam. Opens
 * the exam at the question (#q-{uid}), which the exam page scrolls to and highlights.
 */
export function ExamQuestionSearchResult({ hit, query }: { hit: ExamQuestionSearchHit; query?: string }) {
    const { t } = useTranslation();
    const alternate = matchedAlternateTitle(hit.course, query);
    const exam = formatExamTitle(hit, t, {
        courseSemesters: hit.course.semesters,
        variant: 'standalone',
    });

    return (
        <SearchResult
            icon={<PlainTile><MessageCircleQuestion /></PlainTile>}
            title={<span className="font-normal">{MAYBE_MATH.test(hit.snippet) ? <MathText text={hit.snippet} /> : hit.snippet}</span>}
            detail={[
                courseTitle(hit.course) || hit.course.code,
                alternate && t('search.also_known_as', { title: alternate }),
                exam,
            ].filter(Boolean).join(' · ')}
            redirect={`/course/${hit.course.id}/exams/${hit.examId}#q-${encodeURIComponent(hit.uid)}`}
        />
    );
}
