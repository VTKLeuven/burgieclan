'use client'

import type { ConnectionStatus } from '@/components/collab/useCollabSession';
import clsx from 'clsx';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

const STATUS_DOT: Record<ConnectionStatus, string> = {
    connecting: 'bg-warning',
    connected: 'bg-success',
    disconnected: 'bg-warning',
    denied: 'bg-danger',
    unavailable: 'bg-danger',
};

interface CollabStatusProps {
    status: ConnectionStatus;
    readOnly: boolean;
    /** Names of everyone who has the document open, yourself included. */
    people: string[];
    /** Suppresses the read-only badge when the page header already shows that the document is locked. */
    hideReadOnlyBadge?: boolean;
    /** Whether the live document has loaded at least once (otherwise a read-only stored copy is shown). */
    synced?: boolean;
    /** Whether local edits are waiting to be sent to the collab server. */
    hasUnsyncedChanges?: boolean;
}

/**
 * One line saying whether the live connection is up, who else is here, and whether you can edit.
 */
export default function CollabStatus({
    status,
    readOnly,
    people,
    hideReadOnlyBadge = false,
    synced = true,
    hasUnsyncedChanges = true,
}: CollabStatusProps) {
    const { t } = useTranslation();
    const [peopleOpen, setPeopleOpen] = useState(false);
    const peopleContainerRef = useRef<HTMLDivElement>(null);
    const peopleTriggerRef = useRef<HTMLButtonElement>(null);

    const canShowPeople = status === 'connected' && people.length > 0;
    const popoverOpen = peopleOpen && canShowPeople;

    useEffect(() => {
        if (!popoverOpen) {
            return;
        }
        const onPointerDown = (event: PointerEvent) => {
            if (peopleContainerRef.current && !peopleContainerRef.current.contains(event.target as Node)) {
                setPeopleOpen(false);
            }
        };
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                setPeopleOpen(false);
                peopleTriggerRef.current?.focus();
            }
        };
        document.addEventListener('pointerdown', onPointerDown);
        document.addEventListener('keydown', onKeyDown);
        return () => {
            document.removeEventListener('pointerdown', onPointerDown);
            document.removeEventListener('keydown', onKeyDown);
        };
    }, [popoverOpen]);

    const statusKey = status === 'disconnected'
        ? !synced
            ? 'disconnected_initial'
            : hasUnsyncedChanges
                ? 'disconnected'
                : 'disconnected_idle'
        : status;

    return (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-small text-fg-muted" aria-live="polite">
            <span
                className={clsx(
                    'inline-flex items-center gap-2',
                    status === 'disconnected' && 'rounded-chip border border-warning/40 bg-warning/10 px-2.5 py-1 font-medium text-fg',
                )}
            >
                <span className={`h-2 w-2 shrink-0 rounded-full ${STATUS_DOT[status]}`} aria-hidden="true" />
                {t(`collab.status.${statusKey}`)}
            </span>
            {status === 'connected' && (
                people.length > 0 ? (
                    <div ref={peopleContainerRef} className="relative inline-flex">
                        <button
                            ref={peopleTriggerRef}
                            type="button"
                            aria-expanded={popoverOpen}
                            aria-haspopup="dialog"
                            title={people.join(', ')}
                            onClick={() => setPeopleOpen((open) => !open)}
                            className="cursor-pointer rounded-sm text-left text-inherit underline-offset-2 hover:text-fg hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                        >
                            {t('collab.people_here', { count: people.length })}
                        </button>
                        {popoverOpen && (
                            <div
                                role="region"
                                aria-label={t('collab.people_list_label')}
                                className="absolute left-0 top-full z-30 mt-1.5 min-w-44 max-w-[min(18rem,calc(100vw-2rem))] rounded-card border border-border bg-surface p-2 text-small text-fg shadow-popover"
                            >
                                <p className="m-0 px-1.5 pb-1 text-caption font-medium text-fg-muted">
                                    {t('collab.people_list_label')}
                                </p>
                                <ul className="m-0 max-h-52 list-none space-y-0.5 overflow-y-auto p-0">
                                    {people.map((name, index) => (
                                        <li
                                            key={`${name}-${index}`}
                                            className="truncate rounded-md px-1.5 py-1 text-fg-secondary"
                                        >
                                            {name}
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        )}
                    </div>
                ) : (
                    <span>{t('collab.people_here', { count: people.length })}</span>
                )
            )}
            {!hideReadOnlyBadge && readOnly && status === 'connected' && (
                <span className="vtk-badge vtk-badge-muted">
                    {t('collab.read_only')}
                </span>
            )}
        </div>
    );
}
