'use client';

import Loading from '@/components/loading/LoadingPage';
import CurriculumTree, { TITLE_DOWNLOAD } from '@/components/curriculum/CurriculumTree';
import { usePublishCurriculumLocation } from '@/components/curriculum/CurriculumLocationContext';
import ErrorPage from '@/components/error/ErrorPage';
import DownloadButton from '@/components/ui/DownloadButton';
import CurriculumPageHeader from '@/components/ui/DynamicBreadcrumb';
import FavoriteButton from '@/components/ui/FavoriteButton';
import PageHead from '@/components/ui/PageHead';
import { useApi } from '@/hooks/useApi';
import { usePreloadedApi } from '@/components/ApiSeed';
import type { Module } from '@/types/entities';
import { convertToModule } from '@/utils/convertToEntity';
import { Layers } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiEndpoints } from '@/utils/apiEndpoints';
import { buildTree } from '@/utils/curriculumTree';

export default function ModulePage({ id }: { id: number }) {
    const readPreloadedApi = usePreloadedApi();
    const { t } = useTranslation();
    const { request, loading, error } = useApi<unknown>();
    const endpoint = apiEndpoints.moduleTree(id);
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

    // The page's own module, counted like the groups on it.
    const totals = useMemo(() => (module ? buildTree([module])[0] : null), [module]);

    const header = (actions?: React.ReactNode) => <CurriculumPageHeader actions={actions} />;

    if (error) return <ErrorPage status={error.status} detail={error.message} />;
    if (loading || !module) return <>{header()}<Loading variant="list" /></>;

    const courseCount = totals?.count ?? 0;
    const groupCount = module.modules?.length ?? 0;
    const credits = totals?.credits ?? 0;

    return (
        <>
            {header(
                <FavoriteButton itemId={module.id} itemType="module" size={18} className="vtk-icon-button" />
            )}
            <div className="vtk-shell">
                <PageHead
                    band
                    icon={Layers}
                    title={module.name}
                    actions={<DownloadButton modules={[module]} showText size={16} className={TITLE_DOWNLOAD} />}
                    subtitle={[
                        groupCount > 0 ? t('curriculum-navigator.meta-modules-count', { count: groupCount }) : null,
                        courseCount > 0 ? t('curriculum-navigator.meta-courses-count', { count: courseCount }) : null,
                        credits > 0 ? `${credits} ${t('credits')}` : null,
                    ].filter(Boolean).join(' · ')}
                />

                <CurriculumTree
                    key={module.id}
                    page={`module-${module.id}`}
                    modules={module.modules}
                    courses={module.courses}
                    moduleId={module.id}
                />
            </div>
        </>
    );
}
