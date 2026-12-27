'use client';

import { cn } from '@/lib/utils';
import { dismissZipDownload, isZipRunning, startZipDownload, useZipDownloads, type ZipDownload } from '@/utils/zipDownloads';
import { AlertCircle, CheckCircle, FileArchive, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';

/**
 * The zips on their way, as cards in the bottom right corner: there from the click until the
 * download has started, on whatever page the reader is by then.
 */
export default function ZipDownloads() {
    const downloads = useZipDownloads();
    const { t } = useTranslation();

    return (
        <section
            aria-label={t('download.zip.title')}
            className="pointer-events-none fixed right-4 bottom-4 z-[65] flex w-[min(340px,calc(100vw-2rem))] flex-col gap-2 print:hidden"
        >
            {downloads.map((download) => <ZipCard key={download.key} download={download} />)}
        </section>
    );
}

function ZipCard({ download }: { download: ZipDownload }) {
    const { t } = useTranslation();
    const { status, done, total } = download;
    const running = isZipRunning(download);
    const Icon = status === 'failed' ? AlertCircle : status === 'ready' ? CheckCircle : FileArchive;

    const message = status === 'failed'
        ? t(`download.zip.failure.${download.failure ?? 'error'}`)
        : status === 'building'
            ? t('download.zip.building', { done, total })
            : t(`download.zip.${status}`);

    return (
        <div className="pointer-events-auto animate-[vtk-fade-in_160ms_var(--ease-out)] rounded-card border border-border bg-surface p-3.5 shadow-popover motion-reduce:animate-none">
            <div className="flex items-start gap-2.5">
                <Icon
                    className={cn(
                        'mt-0.5 size-4 shrink-0',
                        status === 'failed' ? 'text-danger' : status === 'ready' ? 'text-success' : 'text-icon',
                    )}
                    aria-hidden="true"
                />
                <div className="min-w-0 flex-1">
                    <p className="m-0 truncate text-body font-medium text-fg" title={download.label}>{download.label}</p>
                    {/* The count changes every few seconds; the bar tells a screen reader that. */}
                    <p className="m-0 text-small text-fg-muted tabular" role={running ? undefined : 'status'}>{message}</p>
                </div>
                <button
                    type="button"
                    onClick={() => dismissZipDownload(download.key)}
                    className="vtk-icon-button -mt-1 -mr-1 size-7!"
                    aria-label={running ? t('download.zip.cancel') : t('download.zip.close')}
                    title={running ? t('download.zip.cancel') : t('download.zip.close')}
                >
                    <X size={14} aria-hidden="true" />
                </button>
            </div>

            {running && (
                <>
                    <div
                        role="progressbar"
                        aria-label={download.label}
                        aria-valuetext={message}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={status === 'building' && total > 0 ? Math.floor(done / total * 100) : undefined}
                        className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-neutral-150"
                    >
                        {status === 'building' && total > 0 ? (
                            <div
                                className="h-full rounded-full bg-primary transition-[width] duration-500 ease-out"
                                // Never quite empty, so it reads as a bar that has started.
                                style={{ width: `${Math.max(3, done / total * 100)}%` }}
                            />
                        ) : (
                            <div className="progress-indeterminate" />
                        )}
                    </div>
                    <p className="m-0 mt-2 text-caption text-fg-muted">{t('download.zip.hint')}</p>
                </>
            )}
            {!running && download.failure !== 'empty' && (
                <button
                    type="button"
                    onClick={() => startZipDownload(download.selection, download.label)}
                    className="vtk-link mt-1.5 ml-[26px] cursor-pointer text-small font-semibold"
                >
                    {status === 'ready' ? t('download.zip.again') : t('download.zip.retry')}
                </button>
            )}
        </div>
    );
}
