'use client';

import { curriculumHref } from '@/components/curriculum/curriculumLinks';
import ApiPrefetchLink from '@/components/ui/ApiPrefetchLink';
import DownloadButton from '@/components/ui/DownloadButton';
import FavoriteButton from '@/components/ui/FavoriteButton';
import { cn } from '@/lib/utils';
import type { Program } from '@/types/entities';
import { totalsOf, type CourseIndex } from '@/utils/courseIndex';
import { programQualifier, shortProgramName } from '@/utils/curriculumLabels';
import { ChevronRight, GraduationCap } from 'lucide-react';
import { useTranslation } from 'react-i18next';

/** A programme in the list, with how many courses and documents are behind it. */
export default function ProgramRow({ program, index, own }: { program: Program; index: CourseIndex | null; own?: boolean }) {
    const { t } = useTranslation();
    const indexed = index?.programById.get(program.id);
    const totals = indexed && totalsOf(indexed.modules);
    const qualifier = programQualifier(program.name);

    return (
        <div className="group/row vtk-list-row vtk-list-row-hover py-0 pr-2">
            <ApiPrefetchLink
                href={curriculumHref.program(program)}
                apiEndpoints={`/api/programs/${program.id}`}
                className="flex min-h-14 min-w-0 flex-1 items-center gap-3 py-2"
            >
                <span
                    aria-hidden="true"
                    className={cn('grid size-8 shrink-0 place-items-center rounded-[9px]', own ? 'bg-primary text-on-primary' : 'bg-info-bg text-info-text')}
                >
                    <GraduationCap className="size-[18px]" />
                </span>
                <span className="min-w-0 flex-1">
                    <span className="block text-body font-medium text-fg">{shortProgramName(program.name)}</span>
                    {qualifier && <span className="block text-caption text-fg-muted">{qualifier}</span>}
                </span>
                {totals && (
                    <span className="hidden shrink-0 text-right text-small text-fg-muted tabular sm:block">
                        {t('curriculum-navigator.meta-courses-count', { count: totals.courses })}
                        {' · '}
                        {t('courses-table.documents', { count: totals.documents })}
                    </span>
                )}
            </ApiPrefetchLink>
            <span className="reveal-on-hover max-sm:hidden">
                <DownloadButton programs={[program]} />
            </span>
            <FavoriteButton itemId={program.id} itemType="program" size={16} className="vtk-icon-button" />
            <ChevronRight className="size-4 shrink-0 text-fg-placeholder" aria-hidden="true" />
        </div>
    );
}
