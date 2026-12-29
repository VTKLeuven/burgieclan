'use client';

import { useState } from 'react';

import { t } from './lib/lang';

/**
 * A group member's name in a sentence: the first name, with initials when you know more than one person
 * with it (vtk.be decides, `memberNames.ts` there). A click shows the full name, another one the short
 * one again. Not inside something that is already a button or a link.
 */
export function TapName({ name, fullName }: { name: string; fullName?: string | null }) {
    const [full, setFull] = useState(false);
    // An older vtk.be does not send the full name, and of a stranger you never get it.
    if (!fullName || fullName === name) return name;
    return (
        <button
            type="button"
            className="m-0 cursor-pointer border-0 bg-transparent p-0 text-left font-[inherit] text-inherit hover:underline"
            title={full ? t('Toont de korte naam', 'Shows the short name') : t('Toont de volledige naam', 'Shows the full name')}
            onClick={() => setFull((shown) => !shown)}
        >
            {full ? fullName : name}
        </button>
    );
}
