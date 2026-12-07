'use client';

import { currentGroupId } from '@/components/blokken/groups';
import { useBlokken } from '@/components/blokken/BlokkenShell';
import { useGo } from '@/components/blokken/nav';
import { useEffect } from 'react';

/** `/blokken/groep`: the group you looked at last, or making one. */
export default function Page() {
    const { overview } = useBlokken();
    const go = useGo();
    useEffect(() => {
        const id = currentGroupId(overview.groups);
        go(id ? `/blokken/groep/${encodeURIComponent(id)}` : '/blokken/groep/nieuw');
    }, [overview.groups, go]);
    return null;
}
