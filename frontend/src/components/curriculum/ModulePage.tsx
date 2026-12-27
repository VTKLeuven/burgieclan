'use client';

import Loading, { RowsSkeleton } from '@/components/loading/LoadingPage';
import CurriculumLevel from '@/components/curriculum/CurriculumLevel';
import CurriculumOutline from '@/components/curriculum/CurriculumOutline';
import { usePublishCurriculumLocation } from '@/components/curriculum/CurriculumLocationContext';
import ErrorPage from '@/components/error/ErrorPage';
import DownloadButton from '@/components/ui/DownloadButton';
import CurriculumPageHeader from '@/components/ui/DynamicBreadcrumb';
import FavoriteButton from '@/components/ui/FavoriteButton';
import PageHead from '@/components/ui/PageHead';
import { useApi } from '@/hooks/useApi';
import CreateDocumentButton from '@/components/ui/CreateDocumentButton';
import { useCourseIndex } from '@/hooks/useCourseIndex';
import { usePreloadedApi } from '@/components/ApiSeed';
import type { Module } from '@/types/entities';
import { convertToModule } from '@/utils/convertToEntity';
import { Folder } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { totalsOf } from '@/utils/courseIndex';
import { apiEndpoints } from '@/utils/apiEndpoints';

export default function ModulePage({ id }: { id: number }) {
    const readPreloadedApi = usePreloadedApi();
    const { index, failed } = useCourseIndex();
    const { t } = useTranslation();
    const { request, loading, error } = useApi<unknown>();
    const endpoint = apiEndpoints.module(id);
    const [module, setModule] = useState<Module | null>(() => {
        const preloaded = readPreloadedApi(endpoint);
        return preloaded ? convertToModule(preloaded) : null;
    });

    useEffect(() => {
        if (module?.id === id) return;

        let cancelled = false;

        void (async () => {
            const data = await request('GET', endpoint);
            if (cancelled || !data) return;
            setModule(convertToModule(data));
        })();

        return () => { cancelled = true; };
    }, [endpoint, id, module?.id, request]);

    usePublishCurriculumLocation({ module: module ?? undefined });

    useEffect(() => {
        if (module?.name) {
            document.title = `${module.name} | Burgieclan`;
        }
    }, [module?.name]);

    const header = (actions?: React.ReactNode) => <CurriculumPageHeader actions={actions} />;

    if (error) return <ErrorPage status={error.status} detail={error.message} />;
    if (loading || !module) return <>{header()}<Loading variant="list" /></>;

    const indexed = index?.moduleById.get(module.id);
    const totals = indexed && totalsOf([indexed]);
    const credits = (module.courses ?? []).reduce((sum, course) => sum + (course.credits ?? 0), 0);

    return (
        <>
            {header(
                <CreateDocumentButton size={16} />
            )}
            <div className="vtk-shell">
                <PageHead
                    icon={Folder}
                    title={module.name}
                    actions={
                        <span className="flex items-center gap-1.5">
                            <FavoriteButton itemId={module.id} itemType="module" size={20} className="vtk-icon-button" />
                            <DownloadButton modules={[module]} showText className="vtk-button-sm" />
                        </span>
                    }
                    subtitle={[
                        totals && t('curriculum-navigator.meta-courses-count', { count: totals.courses }),
                        totals && t('courses-table.documents', { count: totals.documents }),
                        credits > 0 ? `${credits} ${t('credits')}` : null,
                    ].filter(Boolean).join('\u00a0· ')}
                />

                {index && indexed
                    ? <CurriculumOutline index={index} modules={indexed.modules} own={indexed} />
                    : index || failed
                        ? <CurriculumLevel modules={module.modules} courses={module.courses} moduleId={module.id} />
                        : <RowsSkeleton rows={8} className="mt-6" />}
            </div>
        </>
    );
}
