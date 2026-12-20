import type { Top } from '../voxel';
import { SHIRTS, NAMEN as SHIRT_NAMEN } from './top-shirts';
import { TRUIEN, NAMEN as TRUI_NAMEN } from './top-truien';

/** Alle bovenstukken uit `stukken/`: shirts en truien samen, zoals ze in `top` staan. */
export const TOPS_MEER: Record<string, Top> = { ...SHIRTS, ...TRUIEN };
export const NAMEN = { ...SHIRT_NAMEN, ...TRUI_NAMEN };
