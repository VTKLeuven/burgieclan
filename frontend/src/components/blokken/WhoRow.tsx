'use client';

import { ChevronRight } from 'lucide-react';
import { useState } from 'react';

import { cn } from '@/lib/utils';

import { MemberAvatar } from './Art';
import { t } from './lib/lang';
import type { AppStudyMemberState } from './lib/vtkContract';

/** `member`: only when the row does not show their avatar yet. */
export type Who = { name: string; fullName?: string | null; member?: AppStudyMemberState };

/** The full name of a group member, for `Who`; nothing for yourself, because there it says "You". */
export function fullNameOf(member: { name: string; isYou: boolean } | null | undefined): string | null {
    return member && !member.isYou ? member.name : null;
}

/** An older vtk.be does not send the full name, and of a stranger you never get it. */
const hasMore = (who: Who) => Boolean(who.fullName && who.fullName !== who.name);

/**
 * A row that names someone by their first name: the whole row is a button, the arrow on the right says it
 * opens, and below it stands the full name (29 December 2026, as in the app). With nothing more to show it
 * is an ordinary row without an arrow. No other buttons inside: those go next to it or below it. When a
 * page or card is about one person already, just write the full name there.
 *
 * `className`: the row itself. `inset`: how far the name is indented, in line with the text of the row.
 */
export function WhoRow({
    people,
    className,
    containerClassName,
    inset = 0,
    children,
}: {
    people: Who[];
    className?: string;
    containerClassName?: string;
    inset?: number;
    children: React.ReactNode;
}) {
    const [open, setOpen] = useState(false);
    if (!people.some(hasMore)) {
        return (
            <div className={cn('min-w-0', containerClassName)}>
                <div className={cn('flex w-full items-center', className)}>{children}</div>
            </div>
        );
    }
    return (
        <div className={cn('min-w-0', containerClassName)}>
            <button
                type="button"
                aria-expanded={open}
                title={open ? t('Verbergt de volledige naam', 'Hides the full name') : t('Toont de volledige naam', 'Shows the full name')}
                onClick={() => setOpen((value) => !value)}
                className={cn('flex w-full cursor-pointer items-center text-left hover:opacity-80', className)}
            >
                {children}
                <ChevronRight className={cn('size-[18px] shrink-0 text-fg-muted', open && 'rotate-90')} aria-hidden="true" />
            </button>
            {open ? (
                <div className="flex flex-wrap gap-x-4 gap-y-2 pt-2 pb-1" style={{ paddingLeft: inset }}>
                    {people.map((who, index) => (
                        <span key={index} className="flex min-w-0 items-center gap-2 text-body font-semibold text-fg">
                            {who.member ? <MemberAvatar member={who.member} size={32} ring={false} /> : null}
                            <span className="min-w-0">{who.fullName ?? who.name}</span>
                        </span>
                    ))}
                </div>
            ) : null}
        </div>
    );
}
