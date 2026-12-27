'use client';

import { ApiClient } from '@/actions/api';
import { isErrorResponse } from '@/hooks/useApi';
import { cn } from '@/lib/utils';
import { apiEndpoints } from '@/utils/apiEndpoints';
import { convertToStudyPlanner } from '@/utils/convertToEntity';
import { Check, ChevronDown, Plus, Star, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { getPref, setPref } from './groups';
import { t, todayInLeuven } from './lib/lang';
import { subjectSections, type SubjectSection, type Timetable } from './lib/subjects';
import { STUDY_MAX_TASKS, type AppStudyTask } from './lib/vtkContract';

/**
 * Your timetable's courses, so you do not have to type them again: the study planner of Burgieclan
 * itself (in the app this is the same planner, passed on by vtk.be). Without one, an empty list.
 */
let asking: Promise<unknown> | null = null;

/**
 * The study planner, asked once for everyone on the page that needs it at the same moment (the
 * timetable here, your exams in `Exams.tsx`): it may first sync the timetable, which is slow.
 */
export function fetchPlannerOnce(): Promise<unknown> {
    if (!asking) {
        asking = ApiClient('GET', apiEndpoints.studyPlanner());
        asking.finally(() => {
            asking = null;
        }).catch(() => {});
    }
    return asking;
}

export function useTimetable(): Timetable | null {
    const [timetable, setTimetable] = useState<Timetable | null>(null);
    useEffect(() => {
        let live = true;
        fetchPlannerOnce().then(
            (result: unknown) => {
                if (!live || !result || isErrorResponse(result)) return;
                const planner = convertToStudyPlanner(result);
                setTimetable({
                    subjects: planner.subjects.map((subject) => ({ key: subject.key, label: subject.label })),
                    sessions: planner.events.map((event) => ({ subject: event.subject, date: event.date })),
                });
            },
            () => {},
        );
        return () => {
            live = false;
        };
    }, []);
    return timetable;
}

const FAVORITES_PREF = 'favoriete-vakken';
const same = (name: string) => name.trim().toLowerCase();

function savedFavorites(): string[] {
    try {
        const parsed: unknown = JSON.parse(getPref(FAVORITES_PREF) ?? '[]');
        return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
    } catch {
        return [];
    }
}

const sectionTitle = (key: SubjectSection['key']) =>
    ({
        sem1: t('1ste semester', '1st semester'),
        sem2: t('2de semester', '2nd semester'),
        other: t('Andere vakken', 'Other courses'),
        older: t('Vorige jaren', 'Previous years'),
    })[key];

/**
 * What you work on: a free field for what is not listed, your courses, and your tasks for this session.
 * Your favourites (the star, kept in this browser) first, then the rest per semester, the current one open.
 * Without `tasks` it is only the course: that is how you switch course while building (`Busy` in StartPage),
 * where your tasks are already under the clock.
 */
export function SubjectPicker({
    value,
    onChange,
    subjects,
    timetable,
    tasks,
    onTasks,
    onManage,
    onDone,
}: {
    value: string;
    onChange: (value: string) => void;
    subjects: string[];
    timetable: Timetable | null;
    tasks?: string[];
    onTasks?: (tasks: string[]) => void;
    onManage?: () => void;
    onDone: () => void;
}) {
    const sections = subjectSections(timetable, subjects, todayInLeuven());
    const all = sections.flatMap((section) => section.subjects);
    const [favorites, setFavorites] = useState(savedFavorites);
    const [toggled, setToggled] = useState<Partial<Record<SubjectSection['key'], boolean>>>({});
    const [typed, setTyped] = useState(all.includes(value) ? '' : value);
    const isFavorite = (item: string) => favorites.includes(same(item));
    const toggleFavorite = (item: string) => {
        const next = isFavorite(item) ? favorites.filter((other) => other !== same(item)) : [...favorites, same(item)];
        setFavorites(next);
        setPref(FAVORITES_PREF, JSON.stringify(next));
    };

    const row = (item: string) => {
        const active = value === item;
        const favorite = isFavorite(item);
        return (
            <div key={`vak-${item}`} className="flex items-center">
                <button
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => {
                        setTyped('');
                        onChange(item);
                        onDone();
                    }}
                    className="vtk-list-row-hover flex min-h-11 min-w-0 flex-1 items-center gap-2 px-4 text-left"
                >
                    <span className={cn('min-w-0 flex-1 truncate text-body font-medium', item ? 'text-fg' : 'text-fg-muted')}>{item || t('Geen vak', 'No course')}</span>
                    {active ? <Check className="size-4 text-fg" aria-hidden="true" /> : null}
                </button>
                {item ? (
                    <button
                        type="button"
                        aria-pressed={favorite}
                        aria-label={favorite ? t(`${item} uit je favorieten`, `Remove ${item} from favourites`) : t(`${item} als favoriet`, `Add ${item} to favourites`)}
                        onClick={() => toggleFavorite(item)}
                        className="vtk-icon-button mr-2"
                    >
                        <Star className={cn('size-4', favorite ? 'fill-star text-star-edge' : 'text-fg-muted')} />
                    </button>
                ) : null}
            </div>
        );
    };

    return (
        <>
            <input
                className="vtk-input"
                value={typed}
                onChange={(event) => {
                    setTyped(event.target.value);
                    onChange(event.target.value);
                }}
                onKeyDown={(event) => {
                    if (event.key === 'Enter' && typed.trim()) onDone();
                }}
                placeholder={t('Iets anders', 'Something else')}
                aria-label={t('Iets anders', 'Something else')}
                maxLength={60}
            />
            <div className="vtk-list" role="radiogroup">
                {[...all.filter(isFavorite), ''].map(row)}
            </div>
            {sections.map((section) => {
                const rest = section.subjects.filter((item) => !isFavorite(item));
                if (rest.length === 0) return null;
                const open = toggled[section.key] ?? section.open;
                return (
                    <div key={section.key} className="vtk-list">
                        <button
                            type="button"
                            aria-expanded={open}
                            onClick={() => setToggled({ ...toggled, [section.key]: !open })}
                            className="vtk-list-row w-full text-left"
                        >
                            <span className="flex-1 text-small font-semibold text-fg">{sectionTitle(section.key)}</span>
                            <span className="text-small text-fg-muted">{rest.length}</span>
                            <ChevronDown className={cn('size-4 text-fg-muted transition-transform', open && 'rotate-180')} aria-hidden="true" />
                        </button>
                        {open ? rest.map(row) : null}
                    </div>
                );
            })}
            {tasks && onTasks ? (
                <>
                    <p className="vtk-label m-0 mt-2">{t('Wat wil je afwerken?', 'What do you want to finish?')}</p>
                    <TaskInputs tasks={tasks} onChange={onTasks} />
                </>
            ) : null}
            <div className="mt-1 flex justify-between gap-2">
                {onManage ? (
                    <button type="button" className="vtk-button vtk-button-ghost" onClick={onManage}>
                        {t('Vakken beheren', 'Manage courses')}
                    </button>
                ) : (
                    <span />
                )}
                <button type="button" className="vtk-button vtk-button-primary" onClick={onDone}>
                    {t('Klaar', 'Done')}
                </button>
            </div>
        </>
    );
}

/** The courses in that list: rename, remove, add. Works on a copy and saves the whole list at once. */
export function SubjectsEditor({ subjects, onSave }: { subjects: string[]; onSave: (subjects: string[]) => Promise<void> }) {
    const [draft, setDraft] = useState<string[]>(subjects);
    const [added, setAdded] = useState('');
    const [saving, setSaving] = useState(false);

    const add = () => {
        const name = added.trim();
        if (!name) return;
        if (!draft.some((item) => same(item) === same(name))) setDraft([...draft, name]);
        setAdded('');
    };
    const save = async () => {
        setSaving(true);
        try {
            const pending = added.trim();
            const all = pending && !draft.some((item) => same(item) === same(pending)) ? [...draft, pending] : draft;
            await onSave(all.map((item) => item.trim()).filter(Boolean));
        } finally {
            setSaving(false);
        }
    };

    return (
        <>
            <p className="m-0 text-small text-fg-muted">{t('De vakken in je lijst. Klik op een naam om ze aan te passen.', 'The courses in your list. Click a name to edit it.')}</p>
            {draft.map((item, index) => (
                <div key={index} className="flex items-center gap-2">
                    <input
                        className="vtk-input flex-1"
                        value={item}
                        maxLength={60}
                        aria-label={t(`Vak ${index + 1}`, `Course ${index + 1}`)}
                        onChange={(event) => setDraft(draft.map((other, at) => (at === index ? event.target.value : other)))}
                    />
                    <button
                        type="button"
                        className="vtk-icon-button"
                        aria-label={t(`${item || 'Vak'} verwijderen`, `Remove ${item || 'course'}`)}
                        onClick={() => setDraft(draft.filter((_, at) => at !== index))}
                    >
                        <Trash2 className="size-4 text-danger-text" />
                    </button>
                </div>
            ))}
            <div className="flex items-center gap-2">
                <input
                    className="vtk-input flex-1"
                    value={added}
                    maxLength={60}
                    placeholder={t('Nieuw vak', 'New course')}
                    onChange={(event) => setAdded(event.target.value)}
                    onKeyDown={(event) => event.key === 'Enter' && add()}
                />
                <button type="button" className="vtk-icon-button" aria-label={t('Vak toevoegen', 'Add course')} disabled={!added.trim()} onClick={add}>
                    <Plus className="size-4" />
                </button>
            </div>
            <div className="flex justify-end">
                <button type="button" className="vtk-button vtk-button-primary" disabled={saving} onClick={() => void save()}>
                    {t('Bewaren', 'Save')}
                </button>
            </div>
        </>
    );
}

/** Before you start: at most three things to finish. An empty field does not count. */
export function TaskInputs({ tasks, onChange }: { tasks: string[]; onChange: (tasks: string[]) => void }) {
    const rows = tasks.length < STUDY_MAX_TASKS ? [...tasks, ''] : tasks;
    const change = (index: number, text: string) => {
        const next = [...rows];
        next[index] = text;
        onChange(next.filter((item, at) => item !== '' || at < next.length - 1).slice(0, STUDY_MAX_TASKS));
    };
    return (
        <div className="grid gap-2">
            {rows.map((text, index) => (
                <div key={index} className="flex items-center gap-2">
                    <input
                        className="vtk-input flex-1"
                        value={text}
                        maxLength={80}
                        onChange={(event) => change(index, event.target.value)}
                        placeholder={index === 0 ? t('Een taak (mag leeg blijven)', 'A task (optional)') : t('Nog iets', 'Something else')}
                        aria-label={t(`Taak ${index + 1}`, `Task ${index + 1}`)}
                    />
                    {index < tasks.length ? (
                        <button type="button" className="vtk-icon-button" aria-label={t('Taak weghalen', 'Remove task')} onClick={() => onChange(tasks.filter((_, at) => at !== index))}>
                            <X className="size-4" />
                        </button>
                    ) : null}
                </div>
            ))}
        </div>
    );
}

/** During and after the session: tick them off. */
export function TaskList({ tasks, onChange }: { tasks: AppStudyTask[]; onChange: (tasks: AppStudyTask[]) => void }) {
    return (
        <div className="grid">
            {tasks.map((task, index) => (
                <button
                    key={index}
                    type="button"
                    role="checkbox"
                    aria-checked={task.done}
                    onClick={() => onChange(tasks.map((item, at) => (at === index ? { ...item, done: !item.done } : item)))}
                    className="flex min-h-11 items-center gap-3 text-left"
                >
                    <span
                        className={cn(
                            'flex size-6 shrink-0 items-center justify-center rounded-lg border-[1.5px]',
                            task.done ? 'border-primary bg-primary text-on-primary' : 'border-border-field',
                        )}
                    >
                        {task.done ? <Check className="size-4" strokeWidth={3} aria-hidden="true" /> : null}
                    </span>
                    <span className={cn('flex-1 text-body font-semibold', task.done ? 'text-fg-muted line-through' : 'text-fg')}>{task.text}</span>
                </button>
            ))}
        </div>
    );
}
