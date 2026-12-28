import type { AppStudyWrappedRhythm } from '../vtkContract';

/**
 * De nachtuil en de vroege vogel van Blok Wrapped, van voren. Op een dak zijn de uil en de haan
 * een paar blokjes groot (`figureSprite`), en zo groot als hier was de uil een kist. De uil is die
 * van de avatar (`avatar-uil.png`), de haan is in dezelfde trant getekend.
 */
const COLORS: Record<string, string> = {
  b: '#8B5A34',
  d: '#6B4326',
  w: '#FFFFFF',
  n: '#0E1A36',
  o: '#F28C28',
  c: '#F3E6C8',
  r: '#D8392B',
  k: '#B02A20',
  s: '#DDE2EC',
};

const UIL = [
  '..bb..........bb..',
  '..bbb..bbbb..bbb..',
  '..bbbbbbbbbbbbbb..',
  '..bbwwwbbbbwwwbb..',
  '..bwwwwwbbwwwwwb..',
  '..bwwnnwbbwnnwwb..',
  '..bwwnnwoownnwwb..',
  '..bbwwwoooowwwbb..',
  '.bbbbbbboobbbbbbb.',
  '.bdbbccccccccbbdb.',
  '.bdbccbccccbccbdb.',
  '.bdbccccbbccccbdb.',
  '.bdbbccccccccbbdb.',
  '..bbbbbbbbbbbbbb..',
  '....oo......oo....',
];

const HAAN = [
  '......rr.rr.......',
  '.....rrrrrrr......',
  '.....rrrrrrrr.....',
  '.....wwwwwwww.....',
  '....wwwwwwwwww....',
  '....wnnwwwwnnw....',
  '....wnnwoownnw....',
  '....wwwoooowww....',
  '....wwwwrrwwww....',
  '...wwwwwrrwwwww...',
  '..swwwwwkkwwwwws..',
  '..sswwwwwwwwwwss..',
  '..ssswwwwwwwwsss..',
  '...sswwwwwwwwss...',
  '....swwwwwwwws....',
  '......oo..oo......',
];

/** Als beeld in RGBA, zoals de figuur (`Picture` in `src/avatar/voxel.ts`). */
export function birdPicture(rhythm: AppStudyWrappedRhythm): { w: number; h: number; d: Uint8ClampedArray } | null {
  if (rhythm === 'dag') return null;
  const rows = rhythm === 'uil' ? UIL : HAAN;
  const w = rows[0].length;
  const d = new Uint8ClampedArray(w * rows.length * 4);
  rows.forEach((row, y) =>
    [...row].forEach((letter, x) => {
      const paint = COLORS[letter];
      if (!paint) return;
      const at = (y * w + x) * 4;
      for (let part = 0; part < 3; part += 1) d[at + part] = parseInt(paint.slice(1 + part * 2, 3 + part * 2), 16);
      d[at + 3] = 255;
    }),
  );
  return { w, h: rows.length, d };
}
