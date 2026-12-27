'use client';

import { cn } from '@/lib/utils';
import { useIsMac } from '@/hooks/useIsMac';
import { Download, X } from 'lucide-react';
import { useState, useSyncExternalStore } from 'react';
import { getPref, setPref } from './groups';
import { blokLanguage, t } from './lib/lang';

/** The newest release; the names of the files stay the same, so a new version needs no change here. */
const RELEASE = 'https://github.com/VTKLeuven/blokken-app/releases/latest/download';
const FILES = { mac: `${RELEASE}/Blokken.dmg`, windows: `${RELEASE}/Blokken-Setup.exe` };
type System = keyof typeof FILES;

const PREF = 'desktop-app';
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
};
/** Opens the card (also while you study) or puts it away for good, in this browser. */
function show(open: boolean) {
    setPref(PREF, open ? 'open' : 'closed');
    listeners.forEach((listener) => listener());
}

/**
 * Blokken for Mac and Windows (December 2026): the same session, group and city, in the menu bar or next to the clock.
 * It can do what a browser cannot: keep apps and websites closed while you study, which is what earns bricks.
 *
 * On top of the page as long as you are not studying, and gone once you close it; `DesktopAppLink` brings it back. Not
 * on a phone, where there is nothing to install.
 */
export function DesktopApp({ studying }: { studying: boolean }) {
    const pref = useSyncExternalStore(subscribe, () => getPref(PREF), () => 'closed');
    const isMac = useIsMac();
    const [started, setStarted] = useState<System | null>(null);
    if (pref === 'closed' || (studying && pref !== 'open')) return null;

    // Yours first.
    const systems: System[] = isMac ? ['mac', 'windows'] : ['windows', 'mac'];
    return (
        <section aria-labelledby="desktop-app" className="vtk-card relative mb-4 flex items-center gap-5 pr-12 max-sm:hidden">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/images/blokken/desktop-widget-${blokLanguage()}.webp`} alt="" width={708} height={340} className="h-auto w-52 shrink-0 max-lg:hidden" />
            <div className="min-w-0 flex-1">
                <h2 id="desktop-app" className="m-0 text-title font-semibold text-page-title">
                    {t('Blokken op je computer', 'Blokken on your computer')}
                </h2>
                <p className="m-0 mt-1 text-pretty text-body text-fg-secondary">
                    {t(
                        'Houd apps en sites die je afleiden dicht terwijl je studeert, verdien ook op je computer bakstenen, en zet je werf als widget op je bureaublad.',
                        'Keep distracting apps and websites closed while you study, earn bricks on your computer too, and follow your building in a widget on your desktop.',
                    )}
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                    {systems.map((system) => (
                        <a key={system} href={FILES[system]} onClick={() => setStarted(system)} className="vtk-button">
                            <Download className="size-4" aria-hidden="true" />
                            {system === 'mac' ? t('Download voor Mac', 'Download for Mac') : t('Download voor Windows', 'Download for Windows')}
                        </a>
                    ))}
                </div>
                <p role="status" className={cn('m-0 mt-2 text-small', started ? 'text-fg' : 'text-fg-muted')}>
                    {started === 'mac'
                        ? t("Open het bestand en sleep Blokken naar Programma's. Daarna staat het schild van VTK in je menubalk.", 'Open the file and drag Blokken to Applications. The VTK shield then appears in your menu bar.')
                        : started === 'windows'
                          ? t(
                                'Open het bestand. Houdt Windows het tegen, kies dan "Meer informatie" en "Toch uitvoeren": het kent de app nog niet. Daarna staat het schild van VTK naast de klok.',
                                'Open the file. If Windows stops it, choose "More info" and "Run anyway": it does not know the app yet. The VTK shield then appears next to the clock.',
                            )
                          : t('Voor macOS 14 of nieuwer en Windows 10 of 11.', 'For macOS 14 or newer and Windows 10 or 11.')}
                </p>
            </div>
            <button type="button" onClick={() => show(false)} className="vtk-icon-button absolute top-3 right-3" aria-label={t('Sluiten', 'Close')}>
                <X aria-hidden="true" />
            </button>
        </section>
    );
}

/** In a sentence about the lock: names the app and opens the card again. On a phone it is only the name. */
export function DesktopAppLink() {
    const name = t('Blokken voor Mac en Windows', 'Blokken for Mac and Windows');
    return (
        <>
            <button type="button" onClick={() => show(true)} className="font-medium text-primary-text underline max-sm:hidden">
                {name}
            </button>
            <span className="sm:hidden">{name}</span>
        </>
    );
}
