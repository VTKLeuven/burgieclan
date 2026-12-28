/**
 * The colours of the drawings themselves, as `PIXEL` and `FEEST` in `src/theme/tokens.ts` of vtk-app. They
 * belong to the pixel art, not to Burgieclan's theme: a laser is equally blue in the dark, and the pastel
 * tiles keep a drawing readable on a dark page.
 */
export const PIXEL = {
    navy: '#0E1A36',
    ink: '#1D2742',
    slate: '#46506A',
    slate2: '#394259',
    win: '#2B3B62',
    green: '#2F9E6B',
    blue: '#4F7FD0',
    violet: '#7A5BC7',
    yellow: '#FFD23F',
    gold: '#EDBD22',
    white: '#F4F5F7',
    white2: '#D9DDE6',
    steel: '#AEB7C6',
    brick: '#B5533A',
    brick2: '#A0452F',
    orange: '#C9653C',
    cream: '#F0E6CC',
    stone: '#E3D3AE',
    wood: '#7A5236',
    copper: '#C77B3B',
    green: '#2F9E6B',
    blue: '#4F7FD0',
    tiles: {
        yellow: '#FBE6A2',
        mint: '#D4EBD9',
        lilac: '#E6DDF5',
        sky: '#CFE3F3',
        peach: '#F8D8C4',
        rose: '#F1D2CF',
        periwinkle: '#C9D4F0',
    },
} as const;

/**
 * Sunset and sunrise on the island (19 December 2026, `darkness` in `daylight.ts`), as `SCHEMER` in vtk-app.
 */
export const SCHEMER = {
    /** What the city is multiplied with at sunset: warm, and a little darker. */
    tint: '#F9DCC7',
    /** The sky behind the island: first that glow, then purple, and then the night. */
    glow: '#F5D6C0',
    dusk: '#6B5B8F',
} as const;

/** The light by a hall on a VTK day (`Feest.tsx`), as `r,g,b`: it is drawn with an opacity of its own. */
export const FEEST = {
    lamp: '255,214,120',
    slinger: '255,230,150',
    spot: '255,150,70',
    ring: '255,220,150',
    lasers: ['61,139,255', '168,85,247', '255,45,85'],
    confetti: ['#F2C94C', '#FFF1C2'],
} as const;

/** The colours of the paper Blok Wrapped is told on, as `WRAPPED` in vtk-app: your exam period as one day. */
export const WRAPPED = {
    dawn: PIXEL.tiles.peach,
    day: PIXEL.tiles.sky,
    noon: PIXEL.tiles.yellow,
    dusk: SCHEMER.dusk,
    night: PIXEL.navy,
    ink: PIXEL.ink,
    inkSoft: PIXEL.slate,
    light: PIXEL.white,
    lightSoft: '#B9C3DA',
    accent: PIXEL.yellow,
    star: '#8FA0C8',
    hillDay: '#8FC06B',
    hillNight: '#24443F',
} as const;
