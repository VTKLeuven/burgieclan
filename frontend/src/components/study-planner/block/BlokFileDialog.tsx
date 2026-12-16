'use client';

import { Dialog } from '@/components/ui/Dialog';
import { cn } from '@/lib/utils';
import { DialogTitle } from '@headlessui/react';
import { Download, FileJson, FileText, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { dayMonth } from '../time';
import type { PlannerApi } from '../useStudyPlanner';
import { downloadBlokPdf } from './blokPdf';
import { blokTemplate, downloadJson, exportBlok, parseBlokFile, type BlokParseError, type ParsedBlok } from './blokFile';
import type { BlokView } from './model';

/** Problems listed before the rest is summed up. */
const SHOWN_PROBLEMS = 8;

/**
 * The "Blok" calendar as a JSON file: a template to start from, the plan as it is now, and
 * importing one (a file or pasted text), with what it holds shown before anything changes.
 */
export default function BlokFileDialog({
    isOpen,
    onClose,
    view,
    api,
}: {
    isOpen: boolean;
    onClose: () => void;
    view: BlokView;
    api: PlannerApi;
}) {
    const { t, i18n } = useTranslation();
    const locale = i18n.language;
    const { state, run, busy, error } = api;
    const fileInput = useRef<HTMLInputElement>(null);
    const [source, setSource] = useState('');
    const [fileName, setFileName] = useState<string | null>(null);
    const [printing, setPrinting] = useState(false);
    const [replace, setReplace] = useState(false);
    const result: { ok: true; parsed: ParsedBlok } | { ok: false; error: BlokParseError } | null = source.trim() ? parseBlokFile(source, view) : null;

    const about = t('study_planner.block.file.about');
    const close = () => {
        setSource('');
        setFileName(null);
        setReplace(false);
        onClose();
    };
    const read = async (file: File) => {
        setFileName(file.name);
        setSource(await file.text());
    };
    const submit = async () => {
        if (!result?.ok) return;
        if (await run({ op: 'importBlok', import: { ...result.parsed.plan, replace: replace && !view.empty } })) close();
    };

    const counts = result?.ok
        ? [
              t('study_planner.block.file.n_exams', { count: result.parsed.plan.exams.length }),
              t('study_planner.block.file.n_tasks', { count: result.parsed.plan.tasks.length }),
              t('study_planner.block.file.n_free', { count: result.parsed.plan.freeDays.length }),
          ]
        : [];

    return (
        <Dialog isOpen={isOpen} onClose={close} size="lg">
            <div className="flex flex-col gap-5 text-left">
                <div>
                    <DialogTitle as="h2" className="m-0 pr-10 text-title-lg font-semibold text-fg">
                        {t('study_planner.block.file.title')}
                    </DialogTitle>
                    <p className="m-0 mt-1 text-body text-fg-secondary">{t('study_planner.block.file.intro')}</p>
                </div>

                <div className="flex flex-wrap gap-2">
                    <button
                        type="button"
                        onClick={() =>
                            downloadJson(
                                'burgieclan-blok-template.json',
                                blokTemplate(view.today, about, {
                                    first: t('study_planner.block.file.example_first'),
                                    second: t('study_planner.block.file.example_second'),
                                    review: t('study_planner.block.file.example_review'),
                                    old: t('study_planner.block.file.example_old'),
                                }),
                            )
                        }
                        className="vtk-button vtk-button-sm"
                    >
                        <FileJson className="size-4" aria-hidden="true" />
                        {t('study_planner.block.file.template')}
                    </button>
                    <button
                        type="button"
                        disabled={view.empty}
                        onClick={() => downloadJson(`burgieclan-blok-${view.today}.json`, exportBlok(state, view, about))}
                        className="vtk-button vtk-button-sm"
                    >
                        <Download className="size-4" aria-hidden="true" />
                        {t('study_planner.block.file.export')}
                    </button>
                    <button
                        type="button"
                        disabled={view.empty || printing}
                        onClick={async () => {
                            setPrinting(true);
                            try {
                                await downloadBlokPdf(view, locale, {
                                    title: t('study_planner.block.pdf.title'),
                                    summary: [
                                        t('study_planner.block.file.n_exams', { count: state.block.exams.length }),
                                        t('study_planner.block.file.n_tasks', { count: state.block.tasks.length }),
                                    ].join(' · '),
                                    exams: t('study_planner.block.pdf.exams'),
                                    date: t('study_planner.block.pdf.date'),
                                    day: t('study_planner.block.pdf.day'),
                                    course: t('study_planner.block.pdf.course'),
                                    what: t('study_planner.block.pdf.what'),
                                    done: t('study_planner.block.pdf.done'),
                                    exam: t('study_planner.block.pdf.exam'),
                                    free: t('study_planner.block.pdf.free'),
                                    pageOf: (page, total) => t('study_planner.block.pdf.page', { page, total }),
                                    fileName: `${t('study_planner.block.pdf.file')}-${view.today}.pdf`,
                                });
                            } finally {
                                setPrinting(false);
                            }
                        }}
                        className="vtk-button vtk-button-sm"
                    >
                        <FileText className="size-4" aria-hidden="true" />
                        {t('study_planner.block.pdf.button')}
                    </button>
                </div>

                <section className="flex flex-col gap-3 border-t border-border pt-4">
                    <h3 className="m-0 text-body font-semibold text-fg">{t('study_planner.block.file.import')}</h3>
                    <div className="flex flex-wrap items-center gap-3">
                        <button type="button" onClick={() => fileInput.current?.click()} className="vtk-button vtk-button-sm">
                            <Upload className="size-4" aria-hidden="true" />
                            {t('study_planner.block.file.choose')}
                        </button>
                        {fileName && <span className="min-w-0 truncate text-small text-fg-muted">{fileName}</span>}
                        <input
                            ref={fileInput}
                            type="file"
                            accept="application/json,.json"
                            className="sr-only"
                            tabIndex={-1}
                            onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (file) void read(file);
                                e.target.value = '';
                            }}
                        />
                    </div>
                    <label className="vtk-field">
                        <span className="vtk-field-label">{t('study_planner.block.file.paste')}</span>
                        <textarea
                            value={source}
                            onChange={(e) => {
                                setSource(e.target.value);
                                setFileName(null);
                            }}
                            rows={5}
                            spellCheck={false}
                            placeholder='{ "format": "burgieclan-blok", "version": 1, … }'
                            className="vtk-input w-full font-mono text-small"
                        />
                    </label>

                    {result && !result.ok && (
                        <p role="alert" className="m-0 text-body text-danger-text">
                            {t(`study_planner.block.file.error.${result.error}`)}
                        </p>
                    )}

                    {result?.ok && (
                        <div className="flex flex-col gap-3 rounded-card border border-border bg-surface-muted p-4">
                            <div>
                                {result.parsed.title && <p className="m-0 text-body font-semibold text-fg">{result.parsed.title}</p>}
                                <p className="m-0 text-body text-fg-secondary">
                                    {counts.join(' · ')}
                                    {result.parsed.from && result.parsed.to && (
                                        <span className="text-fg-muted">
                                            {' · '}
                                            {dayMonth(result.parsed.from, locale)} – {dayMonth(result.parsed.to, locale)}
                                        </span>
                                    )}
                                </p>
                            </div>
                            {result.parsed.courses.length > 0 && (
                                <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
                                    {result.parsed.courses.map((c) => (
                                        <li key={c.name} className="rounded-full border border-border bg-surface px-2.5 py-0.5 text-small text-fg">
                                            {c.name}
                                            <span className="ml-1.5 text-fg-muted">
                                                {c.known
                                                    ? t('study_planner.block.file.course_known')
                                                    : c.linked
                                                      ? t('study_planner.block.file.course_linked')
                                                      : t('study_planner.block.file.course_new')}
                                            </span>
                                        </li>
                                    ))}
                                </ul>
                            )}
                            {result.parsed.problems.length > 0 && (
                                <div className="text-small text-warning-text">
                                    <p className="m-0 font-semibold">{t('study_planner.block.file.problems', { count: result.parsed.problems.length })}</p>
                                    <ul className="m-0 mt-1 list-disc pl-5">
                                        {result.parsed.problems.slice(0, SHOWN_PROBLEMS).map((p) => (
                                            <li key={`${p.list}-${p.index}`}>
                                                {t(`study_planner.block.file.where.${p.list}`, { n: p.index })}: {t(`study_planner.block.file.reason.${p.reason}`)}
                                            </li>
                                        ))}
                                        {result.parsed.problems.length > SHOWN_PROBLEMS && (
                                            <li>{t('study_planner.block.file.more', { count: result.parsed.problems.length - SHOWN_PROBLEMS })}</li>
                                        )}
                                    </ul>
                                </div>
                            )}
                        </div>
                    )}

                    {result?.ok && !view.empty && (
                        <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
                            <legend className="sr-only">{t('study_planner.block.file.mode')}</legend>
                            {([false, true] as const).map((value) => (
                                <label
                                    key={String(value)}
                                    className={cn(
                                        'flex cursor-pointer items-start gap-2.5 rounded-control border px-3 py-2 text-body',
                                        replace === value ? 'border-primary bg-surface-selected' : 'border-border',
                                    )}
                                >
                                    <input type="radio" name="blok-import-mode" checked={replace === value} onChange={() => setReplace(value)} className="mt-1 accent-primary" />
                                    <span>
                                        <span className="block font-medium text-fg">
                                            {value ? t('study_planner.block.file.replace') : t('study_planner.block.file.add')}
                                        </span>
                                        <span className="block text-small text-fg-muted">
                                            {value ? t('study_planner.block.file.replace_hint') : t('study_planner.block.file.add_hint')}
                                        </span>
                                    </span>
                                </label>
                            ))}
                        </fieldset>
                    )}
                </section>

                {error && (
                    <p role="alert" className="m-0 text-body text-danger-text">
                        {error}
                    </p>
                )}
                <div className="flex flex-wrap justify-end gap-2">
                    <button type="button" onClick={close} className="vtk-button vtk-button-sm">
                        {t('study_planner.block.cancel')}
                    </button>
                    <button type="button" disabled={busy || !result?.ok} onClick={() => void submit()} className="vtk-button vtk-button-sm vtk-button-primary">
                        {t('study_planner.block.file.submit')}
                    </button>
                </div>
            </div>
        </Dialog>
    );
}
