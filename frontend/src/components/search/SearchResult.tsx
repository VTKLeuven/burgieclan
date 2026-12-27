import { apiEndpoints } from '@/utils/apiEndpoints';
import { ComboboxOption } from "@headlessui/react";
import { Course, Document, ExamQuestionSearchHit, Module, Program } from "@/types/entities";
import IconTile from '@/components/ui/IconTile';
import { cn } from '@/lib/utils';
import { courseSymbol, programSymbol } from '@/utils/courseSymbol';
import { CornerDownLeft, FileText, Layers, NotebookPen, type LucideIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { courseTitle, matchedAlternateTitle } from '@/utils/courseName';
import { formatExamTitle } from '@/utils/examPeriods';
import { curriculumHref } from '@/components/curriculum/curriculumLinks';
import { preloadApi } from '@/hooks/useApi';
import { useRouter } from 'next/navigation';
import type { ReactNode } from 'react';
import { OutdatedMarker } from '@/components/document/OutdatedFlag';

type SearchResultProps = {
    icon: LucideIcon;
    mainResult: string;
    /** On a second line. */
    subtitle?: string;
    extraInfo?: string;
    redirect: string;
    apiEndpoint?: string;
    /** Something small after the name, e.g. the red flag of an outdated document. */
    marker?: ReactNode;
    /** A name stays on one line; the text of an exam question takes two. */
    long?: boolean;
};

/** One result. The one Enter opens is navy, with its symbol in yellow. */
function SearchResult({ icon: Icon, mainResult, subtitle, extraInfo, redirect, apiEndpoint, marker, long }: SearchResultProps) {
    const router = useRouter();
    const prefetch = () => {
        router.prefetch(redirect.split('#')[0]);
        if (apiEndpoint) preloadApi(apiEndpoint);
    };

    return <ComboboxOption
        value={{ redirect }}
        onMouseEnter={prefetch}
        onFocus={prefetch}
        className="flex min-h-11 cursor-pointer items-center gap-3 rounded-control px-3 py-1.5 select-none data-focus:bg-tile-navy"
    >
        {({ focus }) => (<>
            <IconTile tone={focus ? 'yellow' : 'soft'} className="transition-none!"><Icon /></IconTile>
            <span className="min-w-0 flex-1">
                <span className={cn('text-body font-medium', focus ? 'text-on-tile-navy' : 'text-fg', long ? 'line-clamp-2' : 'block truncate')}>
                    {mainResult}
                    {marker && <span className="ml-1.5 inline-flex align-[-2px]">{marker}</span>}
                </span>
                {subtitle && (
                    <span className={cn('block truncate text-caption', focus ? 'text-tile-navy-muted' : 'text-fg-muted')}>{subtitle}</span>
                )}
            </span>
            {extraInfo && (
                <span className={cn('shrink-0 text-small tabular', focus ? 'text-tile-navy-muted' : 'text-fg-muted')}>{extraInfo}</span>
            )}
            <CornerDownLeft className={cn('size-4 shrink-0 text-tile-navy-mark max-sm:hidden', !focus && 'invisible')} aria-hidden="true" />
        </>)}
    </ComboboxOption>
}

export function CourseSearchResult({ course, query }: { course: Course; query?: string }) {
    const { t } = useTranslation();
    const alt = matchedAlternateTitle(course, query);
    return <SearchResult
        icon={courseSymbol(course)}
        mainResult={courseTitle(course) || course.name || course.code || `${t('curriculum-navigator.course', { defaultValue: 'Vak' })} #${course.id}`}
        subtitle={alt ? t('search.also_known_as', { title: alt }) : undefined}
        extraInfo={course.code}
        redirect={curriculumHref.course(course)}
        apiEndpoint={`/api/courses/${course.id}`}
    />
}

export function ModuleSearchResult({ module }: { module: Module }) {
    const { t } = useTranslation();
    return <SearchResult
        icon={Layers}
        mainResult={module.name || `${t('curriculum-navigator.module', { defaultValue: 'Module' })} #${module.id}`}
        subtitle={module.program?.name}
        redirect={curriculumHref.module(module)}
        apiEndpoint={apiEndpoints.moduleTree(module.id)}
    />
}

export function ProgramSearchResult({ program }: { program: Program }) {
    const { t } = useTranslation();
    return <SearchResult
        icon={programSymbol(program.name)}
        mainResult={program.name || `${t('curriculum-navigator.program', { defaultValue: 'Richting' })} #${program.id}`}
        redirect={curriculumHref.program(program)}
        apiEndpoint={apiEndpoints.programTree(program.id)}
    />
}

export function DocumentSearchResult({ document }: { document: Document }) {
    const { i18n } = useTranslation();
    return <SearchResult
        icon={FileText}
        mainResult={document.name || document.filename || `Document #${document.id}`}
        subtitle={courseTitle(document.course)}
        extraInfo={document.course?.code}
        marker={document.outdated ? <OutdatedMarker /> : undefined}
        redirect={`/document/${document.id}`}
        apiEndpoint={`/api/documents/${document.id}?lang=${i18n.language}`}
    />
}

/**
 * A question of an exam reconstruction: what matched, and below it the course and the exam. Opens
 * the exam at the question (#q-{uid}), which the exam page scrolls to and highlights.
 */
export function ExamQuestionSearchResult({ hit, query }: { hit: ExamQuestionSearchHit; query?: string }) {
    const { t } = useTranslation();
    const alt = matchedAlternateTitle(hit.course, query);
    const exam = formatExamTitle(hit, t, {
        courseSemesters: hit.course.semesters,
        variant: 'standalone',
    });

    return <SearchResult
        icon={NotebookPen}
        mainResult={hit.snippet}
        long
        subtitle={[courseTitle(hit.course) || hit.course.code, alt && t('search.also_known_as', { title: alt }), exam].filter(Boolean).join(' · ')}
        redirect={`/course/${hit.course.id}/exams/${hit.examId}#q-${encodeURIComponent(hit.uid)}`}
    />
}
