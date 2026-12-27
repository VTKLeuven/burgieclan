'use client';

import Loading from '@/components/loading/LoadingPage';
import CurriculumTree, { TITLE_DOWNLOAD } from '@/components/curriculum/CurriculumTree';
import { usePublishCurriculumLocation } from '@/components/curriculum/CurriculumLocationContext';
import ErrorPage from '@/components/error/ErrorPage';
import CurriculumPageHeader from '@/components/ui/DynamicBreadcrumb';
import FavoriteButton from '@/components/ui/FavoriteButton';
import PageHead from '@/components/ui/PageHead';
import DownloadButton from '@/components/ui/DownloadButton';
import { useApi } from '@/hooks/useApi';
import { usePreloadedApi } from '@/components/ApiSeed';
import type { Program } from '@/types/entities';
import { convertToProgram } from '@/utils/convertToEntity';
import { programSymbol } from '@/utils/courseSymbol';
import { programQualifier, shortProgramName } from '@/utils/curriculumLabels';
import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiEndpoints } from '@/utils/apiEndpoints';
import { buildTree, uniqueCourses } from '@/utils/curriculumTree';

export default function ProgramPage({ id }: { id: number }) {
    const readPreloadedApi = usePreloadedApi();
    const { t } = useTranslation();
    const { request, loading, error } = useApi<unknown>();
    const endpoint = apiEndpoints.programTree(id);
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

    const courseCount = useMemo(() => uniqueCourses(buildTree(program?.modules ?? [])).length, [program?.modules]);

    const header = (actions?: React.ReactNode) => <CurriculumPageHeader actions={actions} />;

    if (error) return <ErrorPage status={error.status} detail={error.message} />;
    if (loading || !program) return <>{header()}<Loading variant="list" /></>;

    const moduleCount = program.modules?.length ?? 0;

    return (
        <>
            {header(
                <FavoriteButton itemId={program.id} itemType="program" size={18} className="vtk-icon-button" />
            )}
            <div className="vtk-shell">
                {/* The bracketed qualifier moves under the title, where it does not turn a
                    programme name into three lines of heading. */}
                <PageHead
                    band
                    icon={programSymbol(program.name)}
                    title={shortProgramName(program.name)}
                    actions={<DownloadButton programs={[program]} showText size={16} className={TITLE_DOWNLOAD} />}
                    subtitle={[
                        programQualifier(program.name),
                        t('curriculum-navigator.meta-modules-count', { count: moduleCount }),
                        courseCount > 0 ? t('curriculum-navigator.meta-courses-count', { count: courseCount }) : null,
                    ].filter(Boolean).join(' · ')}
                />

                <CurriculumTree key={program.id} page={`program-${program.id}`} modules={program.modules} />
            </div>
        </>
    );
}
