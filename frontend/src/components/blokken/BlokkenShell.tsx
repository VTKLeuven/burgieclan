'use client';

import PageHeader, { type Crumb } from '@/components/layout/PageHeader';
import LoadingPage from '@/components/loading/LoadingPage';
import PageBand from '@/components/scenery/PageBand';
import Link from '@/components/ui/Link';
import { cn } from '@/lib/utils';
import { Building2 } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { fetchAvailable, fetchStudyOverview, messageFor, OVERVIEW_KEY, updateStudySession, useBlokResource } from './api';
import { currentGroupId } from './groups';
import { setBlokLanguage, t } from './lib/lang';
import { loadSprites, spritesReady } from './lib/sprites';
import { useBlokkenSeed } from './useAvailable';
import type { AppStudyOverview } from './lib/vtkContract';
import { partName, STATS_PARTS } from './stats';

/**
 * Blokken: "Samen blokken" of the VTK app, in the browser (December 2026). The same city, groups,
 * sessions, bricks and shop as in the app, all kept on vtk.be and passed on by Burgieclan's backend
 * (VtkBlokken). What you start here runs on in the app, and the other way round.
 *
 * This shell is the layout of every page under /blokken: it waits for the drawings, holds the overview
 * (your session, your numbers, your groups) for all of them, and keeps the session alive. **The clock
 * counts here and the truth is on vtk.be**: while a session runs, a heartbeat goes out every minute,
 * also from a tab in the background (reading a PDF in another tab is not a break). Without one, vtk.be
 * counts the session up to the last heartbeat, as with the app. Without a session the overview is
 * fetched again every 45 seconds, so the group lives: who is studying now, and for how long.
 *
 * Everything else of the app is here too: visits and the birds, your figure and the group photo, a drawn
 * avatar, the VTK days and Santa on the island. What the app has and this does not: the lock on the other
 * apps (a browser cannot lock anything, so what vtk.be gives for time with the lock, the bricks and the
 * leaderboard from `lockRequiredFrom`, is not earned here; vtk.be decides that), the widgets and push
 * messages.
 */

const HEARTBEAT_MS = 60_000;
const ROOM_REFRESH_MS = 45_000;

type BlokkenContextValue = {
    overview: AppStudyOverview;
    /** `Date.now()` when the overview came in; the clock counts on from there. */
    anchor: number;
    apply: (next: AppStudyOverview) => void;
    reload: () => Promise<void>;
};

const BlokkenContext = createContext<BlokkenContextValue | null>(null);

export function useBlokken(): BlokkenContextValue {
    const value = useContext(BlokkenContext);
    if (!value) throw new Error('useBlokken outside BlokkenShell');
    return value;
}

/** The pages of Blokken, for the trail and the tabs. */
type Place = 'start' | 'leuven' | 'plakboek' | 'boeket' | 'groep' | 'statistieken' | 'verzameling' | 'winkel' | 'figuur' | 'tekenen' | 'examenvragen';

function placeOf(path: string): { place: Place; groupId: string | null; sub: string | null; member: string | null } {
    const parts = path.replace(/^\/(?:en|nl)(?=\/|$)/, '').split('/').filter(Boolean).slice(1);
    const [first, second, third, fourth, fifth] = parts;
    if (first === 'groep') {
        return {
            place: 'groep',
            groupId: second && second !== 'nieuw' ? decodeURIComponent(second) : null,
            sub: second === 'nieuw' ? 'nieuw' : third === 'lid' && fifth === 'bezoek' ? 'bezoek' : (third ?? null),
            member: third === 'lid' && fourth ? decodeURIComponent(fourth) : null,
        };
    }
    if (first === 'leuven' || first === 'plakboek' || first === 'boeket' || first === 'verzameling' || first === 'winkel' || first === 'figuur' || first === 'tekenen') {
        return { place: first, groupId: null, sub: null, member: null };
    }
    // With what is behind a tile of Statistics, if one is open.
    if (first === 'statistieken') return { place: first, groupId: null, sub: second ?? null, member: null };
    // Not one of the tabs: a page for one exam.
    if (first === 'examenvragen') return { place: first, groupId: null, sub: 'examen', member: null };
    return { place: 'start', groupId: null, sub: null, member: null };
}

export default function BlokkenShell({ children }: { children: ReactNode }) {
    const { i18n } = useTranslation();
    // Before anything below renders: every text of Blokken reads it (lib/lang.ts).
    setBlokLanguage(i18n.language);
    return <Gate key={i18n.language}>{children}</Gate>;
}

function Gate({ children }: { children: ReactNode }) {
    // The server usually already asked (`BlokkenAvailableProvider` in the root layout).
    const seed = useBlokkenSeed();
    const [available, setAvailable] = useState<boolean | null>(seed);
    const [drawings, setDrawings] = useState<'loading' | 'ready' | 'failed'>(spritesReady() ? 'ready' : 'loading');

    useEffect(() => {
        if (seed !== null) return;
        let live = true;
        fetchAvailable().then((value) => live && setAvailable(value), () => live && setAvailable(false));
        return () => {
            live = false;
        };
    }, [seed]);

    const tryDrawings = useCallback(() => {
        setDrawings('loading');
        loadSprites().then(
            () => setDrawings('ready'),
            () => setDrawings('failed'),
        );
    }, []);
    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        if (!spritesReady()) tryDrawings();
    }, [tryDrawings]);

    if (available === false) {
        return (
            <Frame>
                <div className="vtk-panel vtk-empty grid gap-2">
                    <p className="m-0 font-semibold text-fg">{t('Blokken hangt aan je VTK-account', 'Blokken is linked to your VTK account')}</p>
                    <p className="m-0">
                        {t(
                            'Je studietijd, je stad en je groepen staan op vtk.be, zoals in de VTK-app. Log in op Burgieclan via VTK om ze hier te zien.',
                            'Your study time, your city and your groups live on vtk.be, as in the VTK app. Sign in to Burgieclan through VTK to see them here.',
                        )}
                    </p>
                </div>
            </Frame>
        );
    }
    if (drawings === 'failed') {
        return (
            <Frame>
                <div className="vtk-panel vtk-empty grid justify-items-center gap-3">
                    <p className="m-0">{t('De tekeningen konden niet laden.', 'The drawings could not be loaded.')}</p>
                    <button type="button" className="vtk-button" onClick={tryDrawings}>
                        {t('Opnieuw proberen', 'Try again')}
                    </button>
                </div>
            </Frame>
        );
    }
    if (available === null || drawings === 'loading') {
        return (
            <Frame>
                <LoadingPage compact />
            </Frame>
        );
    }
    return <Live>{children}</Live>;
}

/** The overview for every page, and the heartbeat. */
function Live({ children }: { children: ReactNode }) {
    const resource = useBlokResource(OVERVIEW_KEY, fetchStudyOverview);
    const { data: overview, at: anchor, set: apply, reload } = resource;

    const session = overview?.session ?? null;
    const running = Boolean(session);
    useEffect(() => {
        const timer = window.setInterval(
            () => {
                if (running) {
                    updateStudySession({ action: 'heartbeat' }).then(apply, () => {});
                } else if (document.visibilityState === 'visible') {
                    void reload();
                }
            },
            running ? HEARTBEAT_MS : ROOM_REFRESH_MS,
        );
        return () => window.clearInterval(timer);
    }, [running, apply, reload]);

    // Back on the tab: at once a heartbeat, so the clock matches what vtk.be counted meanwhile.
    useEffect(() => {
        const onVisible = () => {
            if (document.visibilityState !== 'visible') return;
            if (running) updateStudySession({ action: 'heartbeat' }).then(apply, () => {});
            else void reload();
        };
        document.addEventListener('visibilitychange', onVisible);
        return () => document.removeEventListener('visibilitychange', onVisible);
    }, [running, apply, reload]);

    if (!overview) {
        return (
            <Frame>
                {resource.error ? (
                    <div className="vtk-panel vtk-empty grid justify-items-center gap-3">
                        <p className="m-0">{messageFor(resource.error)}</p>
                        <button type="button" className="vtk-button" onClick={() => void reload()}>
                            {t('Opnieuw proberen', 'Try again')}
                        </button>
                    </div>
                ) : (
                    <LoadingPage compact />
                )}
            </Frame>
        );
    }

    return (
        <BlokkenContext.Provider value={{ overview, anchor, apply, reload }}>
            <Frame overview={overview}>{children}</Frame>
        </BlokkenContext.Provider>
    );
}

/** The bar on top with the trail, the tabs of Blokken, and the column the page sits in. */
function Frame({ children, overview }: { children: ReactNode; overview?: AppStudyOverview }) {
    const path = usePathname();
    const { place, groupId, sub, member } = placeOf(path);
    const groups = overview?.groups ?? [];
    const group = groupId ? groups.find((entry) => entry.id === groupId) : null;
    const groupHref = (() => {
        const id = currentGroupId(groups);
        return id ? `/blokken/groep/${encodeURIComponent(id)}` : '/blokken/groep/nieuw';
    })();

    const names: Record<Place, string> = {
        start: 'Blokken',
        leuven: t('Mijn Leuven', 'My Leuven'),
        plakboek: t('Plakboek', 'Scrapbook'),
        boeket: t('Je boeket', 'Your bouquet'),
        groep: t('Groep', 'Group'),
        statistieken: t('Statistieken', 'Statistics'),
        verzameling: t('Verzameling', 'Collection'),
        winkel: t('Winkel', 'Shop'),
        figuur: t('Je figuur', 'Your figure'),
        tekenen: t('Je avatar tekenen', 'Draw your avatar'),
        examenvragen: t('Wat vroegen ze?', 'What did they ask?'),
    };
    const crumbs: Crumb[] = [{ label: 'Blokken', icon: <Building2 />, href: place === 'start' ? undefined : '/blokken' }];
    if (place === 'groep') {
        if (sub === 'nieuw') crumbs.push({ label: t('Nieuwe groep', 'New group') });
        else {
            crumbs.push({ label: group?.name ?? names.groep, href: sub && groupId ? `/blokken/groep/${encodeURIComponent(groupId)}` : undefined });
            if (sub === 'instellingen') crumbs.push({ label: t('Instellingen', 'Settings') });
            if (sub === 'lid') crumbs.push({ label: t('Groepsgenoot', 'Group member') });
            if (sub === 'muur') crumbs.push({ label: t('Jullie muur', 'Your wall') });
            if (sub === 'eiland') crumbs.push({ label: t('Jullie eiland', 'Your island') });
            if (sub === 'examens') crumbs.push({ label: t('Examens', 'Exams') });
            if (sub === 'pauze') crumbs.push({ label: t('Pauze', 'Break') });
            if (sub === 'bezoek' && groupId && member) {
                crumbs.push({ label: t('Groepsgenoot', 'Group member'), href: `/blokken/groep/${encodeURIComponent(groupId)}/lid/${encodeURIComponent(member)}` });
                crumbs.push({ label: t('Op bezoek', 'Visit') });
            }
        }
    } else if (place === 'figuur' || place === 'tekenen') {
        crumbs.push({ label: names.winkel, href: '/blokken/winkel' }, { label: names[place] });
    } else if (place === 'plakboek' || place === 'boeket') {
        crumbs.push({ label: names.leuven, href: '/blokken/leuven' }, { label: names[place] });
    } else if (place === 'statistieken' && sub) {
        const part = STATS_PARTS.find((entry) => entry === sub) ?? 'vakken';
        crumbs.push({ label: names.statistieken, href: '/blokken/statistieken' }, { label: partName(part) });
    } else if (place !== 'start') {
        crumbs.push({ label: names[place] });
    }

    // Your figure and your drawing belong to the shop, the scrapbook and the bouquet to My Leuven.
    const tab = place === 'figuur' || place === 'tekenen' ? 'winkel' : place === 'plakboek' || place === 'boeket' ? 'leuven' : place;
    const tabs: { place: Place; href: string }[] = [
        { place: 'start', href: '/blokken' },
        { place: 'leuven', href: '/blokken/leuven' },
        { place: 'groep', href: groupHref },
        { place: 'statistieken', href: '/blokken/statistieken' },
        { place: 'verzameling', href: '/blokken/verzameling' },
        { place: 'winkel', href: '/blokken/winkel' },
    ];

    return (
        <>
            <PageHeader crumbs={crumbs} />
            <div className="vtk-shell">
                {/* On the tabs only; deeper pages (a member, your figure) start right away. Not on a phone: the
                    clock has to be on the first screen there. */}
                {(!overview || (place === tab && !sub)) && (
                    <PageBand
                        scene="townHall"
                        title="Blokken"
                        subtitle={t('Studeer, bouw Leuven op en zie wie er mee aan het blokken is.', 'Study, build up Leuven and see who is studying along.')}
                        className="mb-3 max-sm:hidden"
                    />
                )}
                {overview && (
                    <nav aria-label="Blokken" className="mb-6 flex items-center gap-5 overflow-x-auto shadow-[inset_0_-1px_0_var(--color-border)]">
                        {tabs.map((item) => {
                            const active = item.place === tab;
                            return (
                                <Link
                                    key={item.place}
                                    href={item.href}
                                    aria-current={active ? 'page' : undefined}
                                    className={cn(
                                        'inline-flex h-10 shrink-0 items-center border-b-[3px] text-body font-medium whitespace-nowrap transition-colors',
                                        active ? 'border-accent-line text-primary-text' : 'border-transparent text-fg-muted hover:text-fg',
                                    )}
                                >
                                    {names[item.place]}
                                </Link>
                            );
                        })}
                    </nav>
                )}
                {children}
            </div>
        </>
    );
}
