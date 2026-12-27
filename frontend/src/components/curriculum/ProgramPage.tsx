'use client';

import Loading, { RowsSkeleton } from '@/components/loading/LoadingPage';
import CurriculumLevel from '@/components/curriculum/CurriculumLevel';
import CurriculumOutline from '@/components/curriculum/CurriculumOutline';
import { usePublishCurriculumLocation } from '@/components/curriculum/CurriculumLocationContext';
import ErrorPage from '@/components/error/ErrorPage';
import CurriculumPageHeader from '@/components/ui/DynamicBreadcrumb';
import FavoriteButton from '@/components/ui/FavoriteButton';
import PageHead from '@/components/ui/PageHead';
import DownloadButton from '@/components/ui/DownloadButton';
import { GraduationCap } from 'lucide-react';
import { useApi } from '@/hooks/useApi';
import CreateDocumentButton from '@/components/ui/CreateDocumentButton';
import { useCourseIndex } from '@/hooks/useCourseIndex';
import { usePreloadedApi } from '@/components/ApiSeed';
import type { Program } from '@/types/entities';
import { convertToProgram } from '@/utils/convertToEntity';
import { programQualifier, shortProgramName } from '@/utils/curriculumLabels';
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { totalsOf } from '@/utils/courseIndex';
import { apiEndpoints } from '@/utils/apiEndpoints';

export default function ProgramPage({ id }: { id: number }) {
    const readPreloadedApi = usePreloadedApi();
    const { index, failed } = useCourseIndex();
    const { t } = useTranslation();
    const { request, loading, error } = useApi<unknown>();
    const endpoint = apiEndpoints.program(id);
    const [program, setProgram] = useState<Program | null>(() => {
        const preloaded = readPreloadedApi(endpoint);
        return preloaded ? convertToProgram(preloaded) : null;
    });

    useEffect(() => {
        if (program?.id === id) return;

        let cancelled = false;

        void (async () => {
            const data = await request('GET', endpoint);
            if (cancelled || !data) return;
            setProgram(convertToProgram(data));
        })();

        return () => { cancelled = true; };
    }, [endpoint, id, program?.id, request]);

    usePublishCurriculumLocation({ program: program ?? undefined });

    useEffect(() => {
        if (program?.name) {
            document.title = `${program.name} | Burgieclan`;
        }
    }, [program?.name]);

    const header = (actions?: React.ReactNode) => <CurriculumPageHeader actions={actions} />;

    if (error) return <ErrorPage status={error.status} detail={error.message} />;
    if (loading || !program) return <>{header()}<Loading variant="list" /></>;

    const indexed = index?.programById.get(program.id);
    const totals = indexed && totalsOf(indexed.modules);

    return (
        <>
            {header(
                <CreateDocumentButton size={16} />
            )}
            <div className="vtk-shell">
                {/* The bracketed qualifier moves under the title, where it does not turn a
                    programme name into three lines of heading. */}
                <PageHead
                    icon={GraduationCap}
                    title={shortProgramName(program.name)}
                    actions={
                        <span className="flex items-center gap-1.5">
                            <FavoriteButton itemId={program.id} itemType="program" size={20} className="vtk-icon-button" />
                            <DownloadButton programs={[program]} showText className="vtk-button-sm" />
                        </span>
                    }
                    subtitle={[
                        programQualifier(program.name),
                        totals && t('curriculum-navigator.meta-courses-count', { count: totals.courses }),
                        totals && t('courses-table.documents', { count: totals.documents }),
                    ].filter(Boolean).join('\u00a0· ')}
                />

                {/* The parts with their courses, from the index; without it, a page per level as a fallback. */}
                {index && indexed
                    ? <CurriculumOutline index={index} modules={indexed.modules} />
                    : index || failed ? <CurriculumLevel modules={program.modules} /> : <RowsSkeleton rows={8} className="mt-6" />}
            </div>
        </>
    );
}
