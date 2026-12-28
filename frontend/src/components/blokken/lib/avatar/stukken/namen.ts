/**
 * Hoe een stuk uit `stukken/` heet en wat het kost. `catalog.ts` maakt hier de namen in de
 * app van, en de prijs hoort zo ook in het contract op de site (`STUDY_LOOK_ITEMS`), want
 * daar beslist de server wat het kost. Een naam (de sleutel) verandert nooit meer: hij
 * staat in bewaarde figuren.
 */
export type Naam = {
  nl: string;
  en: string;
  /** Een korte uitleg onder de naam, in beide talen. */
  hint?: [string, string];
  /** Bij een stuk met meer versies (`STUDY_LOOK_VARIANTS`): hoe de versie heet die `nl` en `en` zelf is. */
  versie?: [string, string];
  /** In bakstenen; 0 is gratis. `nieuwjaar` is niet te koop: dat krijg je om op 1 januari om middernacht te blokken. */
  prijs: number | 'nieuwjaar';
  /** Enkel bij een extra: waar het zit. Twee extra's op dezelfde plaats kan niet. */
  plaats?: string;
};
