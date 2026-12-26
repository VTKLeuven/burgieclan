import type { Top } from '../voxel';
import { KLEEDJES, NAMEN as KLEEDJE_NAMEN } from './top-kleedjes';
import { SHIRTS, NAMEN as SHIRT_NAMEN } from './top-shirts';
import { TRUIEN, NAMEN as TRUI_NAMEN } from './top-truien';

/** Alle bovenstukken uit `stukken/`: shirts, truien en kleedjes samen, zoals ze in `top` staan. */
export const TOPS_MEER: Record<string, Top> = { ...SHIRTS, ...TRUIEN, ...KLEEDJES };
export const NAMEN = { ...SHIRT_NAMEN, ...TRUI_NAMEN, ...KLEEDJE_NAMEN };
