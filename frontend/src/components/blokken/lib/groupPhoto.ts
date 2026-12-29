import { setPhotoDesk, type KeptPhoto } from './avatar/render';

/**
 * Where the last group photo of every group stays (29 December 2026), for `useGroupPhoto`: in this browser, so it is
 * there right away the next time. The app also asks vtk.be to draw it; a browser is fast enough to do so itself.
 */
const keyOf = (slot: string) => `blokken:groepsfoto:${slot}`;

setPhotoDesk({
    read: (slot) => {
        try {
            return JSON.parse(window.localStorage.getItem(keyOf(slot)) ?? 'null') as KeptPhoto | null;
        } catch {
            return null;
        }
    },
    write: (slot, kept) => {
        try {
            window.localStorage.setItem(keyOf(slot), JSON.stringify(kept));
        } catch {
            // No room, or storage is off: then it is drawn again next time.
        }
    },
});
