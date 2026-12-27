'use client';

import { useFeature } from '@/components/FeaturesContext';
import CoursePicker, { courseLabel, type PickedCourse } from '@/components/toledo/CoursePicker';
import { droppedFiles } from '@/components/toledo/droppedFiles';
import { Dialog, DialogTitle } from '@/components/ui/Dialog';
import { useToast } from '@/components/ui/Toast';
import { notifyToledoChanged, shareToledoFile, shareToledoLink, type ToledoProblem } from '@/hooks/useToledo';
import { cn } from '@/lib/utils';
import { ALLOWED_FILE_EXTENSIONS, FILE_SIZE_LIMIT, FILE_SIZE_MB, getFileExtension, VIDEO_EXTENSIONS } from '@/utils/constants/upload';
import { formatFileSize } from '@/utils/fileSize';
import { Check, Loader2, Upload, X } from 'lucide-react';
import { useId, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';

interface Entry {
    key: number;
    file: File;
    /** Null follows the course chosen for all of them. */
    course: PickedCourse | null;
    state: 'waiting' | 'uploading' | 'shared' | 'duplicate' | { problem: ToledoProblem };
}

const isFinished = (entry: Entry) => entry.state === 'shared' || entry.state === 'duplicate';
const MAX_NAMES_SHOWN = 3;

/**
 * Shares files or a link on the Toledo tab. One course for everything, which a single file can
 * differ from, so a whole folder goes up in one go. Files go one by one: one that fails stays in
 * the list with its reason, and sharing again only sends what is left.
 */
function ShareForm({ initialCourse, busy, setBusy, onClose }: {
    initialCourse: PickedCourse | null;
    busy: boolean;
    setBusy: (busy: boolean) => void;
    onClose: () => void;
}) {
    const { t } = useTranslation();
    const { showToast } = useToast();
    const videosBlocked = useFeature('toledo_block_videos');
    const linksBlocked = useFeature('toledo_block_links');
    const id = useId();
    const [tab, setTab] = useState<'files' | 'link'>('files');
    const [course, setCourse] = useState<PickedCourse | null>(initialCourse);
    const [entries, setEntries] = useState<Entry[]>([]);
    const [editing, setEditing] = useState<number | null>(null);
    const [skipped, setSkipped] = useState<string[]>([]);
    const [dragging, setDragging] = useState(false);
    const [url, setUrl] = useState('');
    const [title, setTitle] = useState('');
    const [problem, setProblem] = useState<ToledoProblem | null>(null);
    const nextKey = useRef(0);
    const stopped = useRef(false);

    const extensions = [
        ...ALLOWED_FILE_EXTENSIONS.filter((extension) => !VIDEO_EXTENSIONS.includes(extension)),
        ...(videosBlocked ? [] : VIDEO_EXTENSIONS),
    ];
    const remaining = entries.filter((entry) => !isFinished(entry));
    const missingCourse = remaining.some((entry) => !(entry.course ?? course));

    const add = (files: File[]) => {
        const refused: string[] = [];
        const accepted: Entry[] = [];
        for (const file of files) {
            if (!extensions.includes(getFileExtension(file.name)) || file.size > FILE_SIZE_LIMIT) {
                refused.push(file.name);
            } else if (!entries.some(({ file: other }) => other.name === file.name && other.size === file.size && other.lastModified === file.lastModified)) {
                accepted.push({ key: nextKey.current++, file, course: null, state: 'waiting' });
            }
        }
        setSkipped(refused);
        setProblem(null);
        setEntries((current) => [...current, ...accepted]);
    };

    const update = (key: number, change: Partial<Entry>) => {
        setEntries((current) => current.map((entry) => (entry.key === key ? { ...entry, ...change } : entry)));
    };

    const shareFiles = async () => {
        if (missingCourse) {
            setProblem('course');
            return;
        }
        setBusy(true);
        setEditing(null);
        stopped.current = false;
        let shared = 0;
        let failed = 0;
        for (const entry of remaining) {
            if (stopped.current) break;
            const target = entry.course ?? course;
            if (!target) continue;
            // Fixed from here on, so changing the course for the rest does not relabel this one.
            update(entry.key, { state: 'uploading', course: target });
            const result = await shareToledoFile(target.id, entry.file);
            update(entry.key, { state: result });
            if (result === 'shared') shared += 1;
            if (typeof result === 'object') {
                failed += 1;
                // These would only fail again for every file after it.
                if (result.problem === 'rate' || result.problem === 'unavailable') break;
            }
        }
        setBusy(false);
        if (shared > 0) {
            notifyToledoChanged();
            showToast(t('toledo.form.shared', { count: shared }), 'success');
        }
        if (failed === 0 && !stopped.current) {
            if (shared === 0) showToast(t('toledo.form.all_duplicate'), 'success');
            onClose();
        }
    };

    const shareLink = async () => {
        if (!course) {
            setProblem('course');
            return;
        }
        setBusy(true);
        const result = await shareToledoLink(course.id, url.trim(), title.trim());
        setBusy(false);
        if (typeof result === 'object') {
            setProblem(result.problem);
            return;
        }
        notifyToledoChanged();
        showToast(t(result === 'shared' ? 'toledo.form.link_shared' : 'toledo.form.link_duplicate'), 'success');
        onClose();
    };

    const submit = (event: FormEvent) => {
        event.preventDefault();
        setProblem(null);
        void (tab === 'files' ? shareFiles() : shareLink());
    };

    return (
        <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5 sm:px-8">
                {!linksBlocked && (
                    <div role="tablist" className="mb-5 flex gap-5 border-b border-border">
                        {(['files', 'link'] as const).map((key) => (
                            <button
                                key={key}
                                type="button"
                                role="tab"
                                aria-selected={tab === key}
                                disabled={busy}
                                onClick={() => { setTab(key); setProblem(null); }}
                                className={cn(
                                    '-mb-px h-9 border-b-2 text-body font-medium transition-colors',
                                    tab === key ? 'border-primary text-primary-text' : 'border-transparent text-fg-muted hover:text-fg',
                                )}
                            >
                                {t(`toledo.form.${key}_tab`)}
                            </button>
                        ))}
                    </div>
                )}

                <span className="mb-1.5 block text-small font-medium text-fg">{t('toledo.form.course')}</span>
                <CoursePicker value={course} onChange={(next) => { setCourse(next); setProblem(null); }} disabled={busy} />

                {tab === 'files' ? (
                    <>
                        {entries.length > 1 && <p className="m-0 mt-1.5 text-caption text-fg-muted">{t('toledo.form.course_hint')}</p>}
                        {!busy && (
                            <div
                                onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
                                onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false); }}
                                onDrop={(event) => {
                                    event.preventDefault();
                                    setDragging(false);
                                    void droppedFiles(event.dataTransfer).then(add);
                                }}
                                className={cn(
                                    'mt-4 flex flex-col items-center gap-1.5 rounded-card border border-dashed px-4 py-6 text-center transition-colors',
                                    dragging ? 'border-primary bg-surface-selected' : 'border-border-strong hover:bg-surface-hover',
                                )}
                            >
                                <Upload className="size-5 text-icon" aria-hidden="true" />
                                <p className="m-0 text-body text-fg-secondary">
                                    {t('toledo.form.drop')}{' '}
                                    <label htmlFor={`${id}-files`} className="vtk-link cursor-pointer font-medium">{t('toledo.form.choose')}</label>
                                </p>
                                <p className="m-0 text-caption text-fg-muted">
                                    {t(videosBlocked ? 'toledo.form.types_no_video' : 'toledo.form.types', { size: FILE_SIZE_MB })}
                                </p>
                                <input
                                    id={`${id}-files`}
                                    type="file"
                                    multiple
                                    accept={extensions.join(',')}
                                    className="sr-only"
                                    onChange={(event) => {
                                        add(Array.from(event.target.files ?? []));
                                        // The same file can be chosen again after it was removed.
                                        event.target.value = '';
                                    }}
                                />
                            </div>
                        )}
                        {skipped.length > 0 && (
                            <p role="alert" className="m-0 mt-2 text-small text-danger-text">
                                {t('toledo.form.skipped', {
                                    count: skipped.length,
                                    names: skipped.slice(0, MAX_NAMES_SHOWN).join(', ') + (skipped.length > MAX_NAMES_SHOWN ? ', …' : ''),
                                })}
                                {' '}{t(videosBlocked ? 'toledo.form.skipped_hint_no_video' : 'toledo.form.skipped_hint')}
                            </p>
                        )}

                        {entries.length > 0 && (
                            <ul className="m-0 mt-4 flex list-none flex-col gap-1.5 p-0">
                                {entries.map((entry) => {
                                    const target = entry.course ?? course;
                                    const fixed = busy || isFinished(entry);
                                    return (
                                        <li key={entry.key} className="rounded-control border border-border px-3 py-2">
                                            <div className="flex items-center gap-3">
                                                <span className="min-w-0 flex-1">
                                                    <span className="block truncate text-body font-medium text-fg" title={entry.file.name}>{entry.file.name}</span>
                                                    <span className="flex min-w-0 items-center gap-1.5 text-caption text-fg-muted">
                                                        <span className="shrink-0 tabular">{formatFileSize(entry.file.size)}</span>
                                                        <span aria-hidden="true">·</span>
                                                        <button
                                                            type="button"
                                                            disabled={fixed}
                                                            aria-expanded={editing === entry.key}
                                                            onClick={() => setEditing(editing === entry.key ? null : entry.key)}
                                                            className="min-w-0 truncate text-caption text-fg-secondary underline decoration-dotted underline-offset-2 hover:text-fg disabled:no-underline"
                                                        >
                                                            {target ? courseLabel(target) : t('toledo.form.choose_course')}
                                                        </button>
                                                    </span>
                                                    {typeof entry.state === 'object' && (
                                                        <span className="block text-caption text-danger-text">{t(`toledo.form.errors.${entry.state.problem}`)}</span>
                                                    )}
                                                </span>
                                                {entry.state === 'uploading' && <Loader2 className="size-4 shrink-0 animate-spin text-icon" aria-hidden="true" />}
                                                {entry.state === 'duplicate' && <span className="shrink-0 text-caption text-fg-muted">{t('toledo.form.duplicate')}</span>}
                                                {isFinished(entry) && <Check className="size-4 shrink-0 text-success-text" aria-hidden="true" />}
                                                {!fixed && (
                                                    <button
                                                        type="button"
                                                        className="vtk-icon-button"
                                                        aria-label={t('toledo.form.remove')}
                                                        title={t('toledo.form.remove')}
                                                        onClick={() => setEntries((current) => current.filter(({ key }) => key !== entry.key))}
                                                    >
                                                        <X className="size-4" aria-hidden="true" />
                                                    </button>
                                                )}
                                            </div>
                                            {editing === entry.key && !fixed && (
                                                <div className="mt-2">
                                                    <CoursePicker
                                                        value={target}
                                                        onChange={(next) => {
                                                            update(entry.key, { course: next });
                                                            if (next) setEditing(null);
                                                        }}
                                                    />
                                                </div>
                                            )}
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                    </>
                ) : (
                    <div className="mt-4 grid gap-4">
                        <label className="grid gap-1.5 text-small font-medium text-fg">
                            {t('toledo.form.url')}
                            <input
                                type="url"
                                required
                                maxLength={2048}
                                className="vtk-input"
                                placeholder="https://"
                                value={url}
                                onChange={(event) => { setUrl(event.target.value); setProblem(null); }}
                                disabled={busy}
                            />
                        </label>
                        <label className="grid gap-1.5 text-small font-medium text-fg">
                            {t('toledo.form.title_label')}
                            <input
                                type="text"
                                maxLength={200}
                                className="vtk-input"
                                placeholder={t('toledo.form.title_placeholder')}
                                value={title}
                                onChange={(event) => setTitle(event.target.value)}
                                disabled={busy}
                            />
                        </label>
                    </div>
                )}
            </div>

            <div className="flex shrink-0 flex-col gap-3 border-t border-border px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-8">
                <p className={cn('m-0 text-small', problem ? 'text-danger-text' : 'text-fg-muted')} role={problem ? 'alert' : undefined}>
                    {problem
                        ? t(`toledo.form.errors.${problem}`)
                        : busy && tab === 'files'
                            ? t('toledo.form.uploading', { done: entries.length - remaining.length, total: entries.length })
                            : t('toledo.anonymous')}
                </p>
                {busy && tab === 'files' ? (
                    <button type="button" className="vtk-button shrink-0" onClick={() => { stopped.current = true; }}>
                        {t('toledo.form.stop')}
                    </button>
                ) : (
                    <button type="submit" className="vtk-button vtk-button-primary shrink-0" disabled={busy || (tab === 'files' && remaining.length === 0)}>
                        {tab === 'files' ? t('toledo.form.submit_files', { count: remaining.length }) : t('toledo.form.submit_link')}
                    </button>
                )}
            </div>
        </form>
    );
}

export default function ToledoShareDialog({ open, initialCourse = null, onClose }: {
    open: boolean;
    initialCourse?: PickedCourse | null;
    onClose: () => void;
}) {
    const { t } = useTranslation();
    const [busy, setBusy] = useState(false);
    // Kept open while files go up: closing it would hide which ones failed.
    const close = () => { if (!busy) onClose(); };

    return (
        <Dialog
            isOpen={open}
            onClose={close}
            size="2xl"
            className="flex max-h-[calc(100dvh-2rem)] flex-col overflow-hidden p-0! sm:max-h-[calc(100dvh-4rem)] sm:p-0!"
        >
            <div className="shrink-0 px-5 pt-5 pr-16 sm:px-8 sm:pr-16">
                <DialogTitle className="m-0! px-0!">{t('toledo.form.title')}</DialogTitle>
            </div>
            <ShareForm initialCourse={initialCourse} busy={busy} setBusy={setBusy} onClose={onClose} />
        </Dialog>
    );
}
