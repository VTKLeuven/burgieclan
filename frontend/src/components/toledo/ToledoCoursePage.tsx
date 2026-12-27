'use client';

import PageHeader from '@/components/layout/PageHeader';
import { RowsSkeleton } from '@/components/loading/LoadingPage';
import ToledoShareDialog from '@/components/toledo/ToledoShareDialog';
import FavoriteButton from '@/components/ui/FavoriteButton';
import Link from '@/components/ui/Link';
import SectionHeader from '@/components/ui/SectionHeader';
import { useToast } from '@/components/ui/Toast';
import { recordToledoLinkOpened, toledoFileUrl, useToledoCourse } from '@/hooks/useToledo';
import type { ToledoItem } from '@/types/entities';
import { numericId } from '@/utils/apiEndpoints';
import { courseTitle } from '@/utils/courseName';
import { formatFileSize } from '@/utils/fileSize';
import { previewKindFor } from '@/utils/previewableFile';
import { ExternalLink, FileText, FolderDown, Link2, Plus, Search } from 'lucide-react';
import { useParams } from 'next/navigation';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

const rowClass = 'vtk-list-row w-full text-left disabled:opacity-60';

function useAddedOn() {
    const { t, i18n } = useTranslation();
    return (item: ToledoItem) => {
        const date = new Date(`${item.addedOn}T12:00:00`);
        return t('toledo.course.added', {
            date: date.toLocaleDateString(i18n.language === 'nl' ? 'nl-BE' : 'en-GB', { day: 'numeric', month: 'long' }),
        });
    };
}

function FileRow({ item }: { item: ToledoItem }) {
    const { t } = useTranslation();
    const { showToast } = useToast();
    const addedOn = useAddedOn();
    const [opening, setOpening] = useState(false);

    const open = async () => {
        // A tab must open while the click still counts as one; browsers block it after a wait.
        // The backend serves the same types inline (PreviewableFile), everything else downloads.
        const tab = previewKindFor(`file.${item.extension}`) ? window.open('', '_blank') : null;
        setOpening(true);
        const url = await toledoFileUrl(item.id);
        setOpening(false);
        if (!url) {
            tab?.close();
            showToast(t('toledo.course.open_failed'), 'error');
        } else if (tab) {
            tab.opener = null;
            tab.location.href = url;
        } else {
            window.location.href = url;
        }
    };

    return (
        <li>
            <button type="button" onClick={open} disabled={opening} className={rowClass}>
                <span className="grid h-6 w-11 shrink-0 place-items-center overflow-hidden rounded-[6px] border border-border bg-surface-muted text-micro font-semibold text-fg-muted">
                    {item.extension?.slice(0, 5).toUpperCase()}
                </span>
                <span className="min-w-0 flex-1">
                    <span className="block break-words text-body font-medium text-fg">{item.title}</span>
                    <span className="block text-caption text-fg-muted tabular">
                        {[item.size !== null && formatFileSize(item.size), addedOn(item)].filter(Boolean).join(' · ')}
                    </span>
                </span>
            </button>
        </li>
    );
}

function LinkRow({ item }: { item: ToledoItem & { url: string } }) {
    const addedOn = useAddedOn();
    return (
        <li>
            <a
                href={item.url}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className={rowClass}
                onClick={() => recordToledoLinkOpened(item.id)}
                // The middle button opens it too, but is not a click.
                onAuxClick={(event) => { if (event.button === 1) recordToledoLinkOpened(item.id); }}
            >
                <Link2 className="size-4 shrink-0 text-icon" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                    <span className="block break-words text-body font-medium text-fg">{item.title}</span>
                    {/* The address itself, so nobody has to click to see where a stranger's link goes. */}
                    <span className="block truncate text-caption text-fg-muted" title={item.url}>{item.url}</span>
                    <span className="block text-caption text-fg-muted">{addedOn(item)}</span>
                </span>
                <ExternalLink className="size-3.5 shrink-0 text-fg-placeholder" aria-hidden="true" />
            </a>
        </li>
    );
}

/** /toledo/{course}: the files and links shared for one course. */
export default function ToledoCoursePage() {
    const { t, i18n } = useTranslation();
    const params = useParams<{ id: string }>();
    const { detail, failed } = useToledoCourse(numericId(params.id));
    const [query, setQuery] = useState('');
    const [sharing, setSharing] = useState(false);

    const { files, links } = useMemo(() => {
        const collator = new Intl.Collator(i18n.language, { sensitivity: 'base', numeric: true });
        const needle = query.trim().toLowerCase();
        const shown = (detail?.items ?? [])
            .filter((item) => `${item.title} ${item.extension ?? ''} ${item.url ?? ''}`.toLowerCase().includes(needle))
            .sort((a, b) => collator.compare(a.title, b.title));
        return {
            files: shown.filter((item) => item.url === null),
            links: shown.filter((item): item is ToledoItem & { url: string } => item.url !== null),
        };
    }, [detail, query, i18n.language]);

    const name = detail ? courseTitle(detail.course) || detail.course.code || '' : '';

    return (
        <>
            <PageHeader
                crumbs={[{ label: t('toledo.title'), href: '/toledo', icon: <FolderDown /> }, { label: name }]}
                actions={detail && (
                    <button type="button" onClick={() => setSharing(true)} className="vtk-button vtk-button-primary vtk-button-sm">
                        <Plus className="size-4" aria-hidden="true" />
                        {t('toledo.share')}
                    </button>
                )}
            />

            <div className="vtk-shell vtk-shell-narrow">
                {failed ? (
                    <p role="alert" className="vtk-panel vtk-empty m-0">{t('toledo.load_failed')}</p>
                ) : !detail ? (
                    <RowsSkeleton rows={6} />
                ) : (
                    <>
                        <div className="flex items-center gap-2.5">
                            <h1 className="vtk-page-title min-w-0">{name}</h1>
                            <FavoriteButton itemId={detail.course.id} itemType="course" size={20} className="vtk-icon-button shrink-0" />
                        </div>
                        <p className="vtk-page-subtitle m-0">
                            {detail.course.code} ·{' '}
                            <Link href={`/course/${detail.course.id}`} className="vtk-link">{t('toledo.course.to_course')}</Link>
                        </p>

                        {detail.items.length === 0 ? (
                            <div className="vtk-panel vtk-empty mt-6">
                                <p className="m-0">{t('toledo.course.empty')}</p>
                                <button type="button" onClick={() => setSharing(true)} className="vtk-button vtk-button-sm mt-3">
                                    {t('toledo.share')}
                                </button>
                            </div>
                        ) : (
                            <>
                                <label className="relative mt-6 flex">
                                    <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-icon" aria-hidden="true" />
                                    <input
                                        type="search"
                                        className="vtk-input pl-8!"
                                        placeholder={t('toledo.course.search')}
                                        aria-label={t('toledo.course.search')}
                                        value={query}
                                        onChange={(event) => setQuery(event.target.value)}
                                    />
                                </label>
                                <div className="mt-6 grid gap-8">
                                    {links.length > 0 && (
                                        <section>
                                            <SectionHeader icon={<Link2 />} title={t('toledo.course.links')} count={links.length} />
                                            <ul className="vtk-list m-0 list-none p-0">{links.map((item) => <LinkRow key={item.id} item={item} />)}</ul>
                                        </section>
                                    )}
                                    {files.length > 0 && (
                                        <section>
                                            <SectionHeader icon={<FileText />} title={t('toledo.course.files')} count={files.length} />
                                            <ul className="vtk-list m-0 list-none p-0">{files.map((item) => <FileRow key={item.id} item={item} />)}</ul>
                                        </section>
                                    )}
                                    {links.length + files.length === 0 && <p className="m-0 text-body text-fg-muted">{t('toledo.course.no_match')}</p>}
                                </div>
                            </>
                        )}

                        <ToledoShareDialog open={sharing} initialCourse={detail.course} onClose={() => setSharing(false)} />
                    </>
                )}
            </div>
        </>
    );
}
