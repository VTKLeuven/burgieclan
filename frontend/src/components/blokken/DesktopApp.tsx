'use client';

import { cn } from '@/lib/utils';
import { useIsMac } from '@/hooks/useIsMac';
import { ChevronDown, Download, Monitor, X } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { getPref, setPref } from './groups';
import { blokLanguage, t } from './lib/lang';

/** The newest release; the names of the files stay the same, so a new version needs no change here. */
const RELEASE = 'https://github.com/VTKLeuven/blokken-app/releases/latest/download';
const FILES = { mac: `${RELEASE}/Blokken.dmg`, windows: `${RELEASE}/Blokken-Setup.exe`, deb: `${RELEASE}/Blokken.deb`, rpm: `${RELEASE}/Blokken.rpm` };
type File = keyof typeof FILES;
type System = 'mac' | 'windows' | 'linux';
/** The file you downloaded last, so the card says how to install it; `linux`: you still have to choose which. */
export type DesktopChoice = File | 'linux' | null;

const PREF = 'desktop-app';
const listeners = new Set<() => void>();
const never = () => () => {};
// Android calls itself Linux too, but cannot install this.
const onLinux = () => /linux/i.test(navigator.platform) && !/android/i.test(navigator.userAgent);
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
 * Blokken for Mac, Windows and Linux (December 2026): the same session, group and city, in the menu bar or next to the clock.
 * It can do what a browser cannot: keep apps and websites closed while you study, which is what earns bricks.
 *
 * On top of the page as long as you are not studying, and gone once you close it; `DesktopAppRow` brings it back. Not
 * on a phone, where there is nothing to install. A browser does not say which Linux it runs on, so there you choose.
 */
export function DesktopApp({ studying, choice, onChoice }: { studying: boolean; choice: DesktopChoice; onChoice: (choice: DesktopChoice) => void }) {
    const pref = useSyncExternalStore(subscribe, () => getPref(PREF), () => 'closed');
    const isMac = useIsMac();
    const isLinux = useSyncExternalStore(never, onLinux, () => false);
    const started = choice === 'linux' ? null : choice;
    const linux = choice === 'linux' || choice === 'deb' || choice === 'rpm';
    if (pref === 'closed' || (studying && pref !== 'open')) return null;

    // Yours first.
    const systems: System[] = isLinux ? ['linux', 'windows', 'mac'] : isMac ? ['mac', 'windows', 'linux'] : ['windows', 'mac', 'linux'];
    const download = (file: File, label: string) => (
        <a
            key={file}
            href={FILES[file]}
            onClick={() => onChoice(file)}
            className="vtk-button"
        >
            <Download className="size-4" aria-hidden="true" />
            {label}
        </a>
    );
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
                    {systems.map((system) =>
                        system === 'mac' ? (
                            download('mac', t('Download voor Mac', 'Download for Mac'))
                        ) : system === 'windows' ? (
                            download('windows', t('Download voor Windows', 'Download for Windows'))
                        ) : (
                            <button
                                key="linux"
                                type="button"
                                onClick={() => onChoice(linux ? null : 'linux')}
                                aria-expanded={linux}
                                aria-controls="desktop-app-linux"
                                className="vtk-button"
                            >
                                {t('Download voor Linux', 'Download for Linux')}
                                <ChevronDown className={cn('size-4', linux && 'rotate-180')} aria-hidden="true" />
                            </button>
                        ),
                    )}
                </div>
                <div id="desktop-app-linux" hidden={!linux} className={linux ? 'mt-2 flex flex-wrap items-center gap-2' : undefined}>
                    {download('deb', 'Ubuntu, Debian, Mint (.deb)')}
                    {download('rpm', 'Fedora (.rpm)')}
                </div>
                <p role="status" className={cn('m-0 mt-2 text-small', started ? 'text-fg' : 'text-fg-muted')}>
                    {started === 'mac'
                        ? t("Open het bestand en sleep Blokken naar Programma's. Daarna staat het schild van VTK in je menubalk.", 'Open the file and drag Blokken to Applications. The VTK shield then appears in your menu bar.')
                        : started === 'windows'
                          ? t(
                                'Open het bestand. Houdt Windows het tegen, kies dan "Meer informatie" en "Toch uitvoeren": het kent de app nog niet. Daarna staat het schild van VTK naast de klok.',
                                'Open the file. If Windows stops it, choose "More info" and "Run anyway": it does not know the app yet. The VTK shield then appears next to the clock.',
                            )
                          : started ? (
                              <>
                                  {t('Open een terminal in de map met het bestand en installeer het met ', 'Open a terminal in the folder with the file and install it with ')}
                                  <code className="font-mono text-fg">{started === 'deb' ? 'sudo apt install ./Blokken.deb' : 'sudo dnf install ./Blokken.rpm'}</code>
                                  {t(
                                      '. Open Blokken daarna uit je menu. Op GNOME, zoals in de gewone Ubuntu en Fedora, zet je daar de extensie aan om ook apps dicht te houden.',
                                      '. Then open Blokken from your menu. On GNOME, as in regular Ubuntu and Fedora, turn on the extension there to keep apps closed too.',
                                  )}
                              </>
                          ) : linux
                            ? t('Voor een 64-bit pc. Apps dichthouden op GNOME kan vanaf versie 45, dus vanaf Ubuntu 24.04.', 'For a 64-bit PC. Keeping apps closed on GNOME needs version 45, so Ubuntu 24.04 or newer.')
                            : t('Voor macOS 14 of nieuwer, Windows 10 of 11, en Linux.', 'For macOS 14 or newer, Windows 10 or 11, and Linux.')}
                </p>
            </div>
            <button type="button" onClick={() => show(false)} className="vtk-icon-button absolute top-3 right-3" aria-label={t('Sluiten', 'Close')}>
                <X aria-hidden="true" />
            </button>
        </section>
    );
}

/**
 * Under the collection and the shop (30 December 2026), in place of a sentence about the lock under the timer: downloads
 * the file for this computer and opens the card, which says how to install it. On Linux you choose the file there.
 */
export function DesktopAppRow({ onChoice }: { onChoice: (choice: DesktopChoice) => void }) {
    const isMac = useIsMac();
    const isLinux = useSyncExternalStore(never, onLinux, () => false);
    const file = isMac ? 'mac' : 'windows';
    const open = (choice: DesktopChoice) => {
        onChoice(choice);
        show(true);
    };
    const label = (
        <>
            <Download aria-hidden="true" />
            Download
        </>
    );
    return (
        <div className="vtk-card flex items-center gap-3 max-sm:hidden">
            <Monitor className="size-6 shrink-0 text-page-title" aria-hidden="true" />
            <div className="min-w-0 flex-1">
                <div className="truncate text-body font-semibold text-page-title">{t('Computerapp', 'Desktop app')}</div>
                <div className="truncate text-small text-fg-muted">{t('Verdien bakstenen', 'Earn bricks')}</div>
            </div>
            {isLinux ? (
                <button type="button" className="vtk-button shrink-0" onClick={() => open('linux')}>
                    {label}
                </button>
            ) : (
                <a href={FILES[file]} className="vtk-button shrink-0" onClick={() => open(file)}>
                    {label}
                </a>
            )}
        </div>
    );
}
