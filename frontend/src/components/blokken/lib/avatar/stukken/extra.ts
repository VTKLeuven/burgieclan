import type { BodyKit } from '../voxel';
import { GEZICHT, NAMEN as GEZICHT_NAMEN } from './extra-gezicht';
import { HALS, NAMEN as HALS_NAMEN } from './extra-hals';

/**
 * Alle extra's uit `stukken/`, in de volgorde waarin ze getekend worden: eerst wat in het
 * gezicht zit, dan wat rond de hals hangt.
 */
export const EXTRAS: Record<string, { teken: (k: BodyKit) => void }> = { ...GEZICHT, ...HALS };
export const NAMEN = { ...GEZICHT_NAMEN, ...HALS_NAMEN };
