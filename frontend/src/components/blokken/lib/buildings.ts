import { studyBuildingMinutes, studyLandmarkSeconds, type AppStudyAchievementKey, type AppStudyLandmark, type AppStudyThemeKey, type AppStudyTier } from './vtkContract';
import { formatSpan, perLanguage, t } from './lang';

/**
 * De naam en het weetje van elk gebouw. Hoelang je eraan bouwt, staat in het
 * contract (`STUDY_BUILDINGS`, en `STUDY_LANDMARKS` voor de vijf grote). Een weetje verschijnt pas wanneer je het gebouw
 * afwerkte; kijk een jaartal na voor je er een bij zet.
 */
type Info = { name: string; fact: string };

const INFO = perLanguage((): Record<string, Info> => ({
  bos: {
    name: t('Park', 'Park'),
    fact: t('Het park rond het kasteel van Arenberg is 29 hectare groot.', 'The park around Arenberg Castle covers 29 hectares.'),
  },
  fonske: {
    name: 'Fonske',
    fact: t(
      'De universiteit gaf hem in 1975 aan de stad, voor haar 550ste verjaardag. Voluit heet hij Fons Sapientiae, de bron van wijsheid.',
      'The university gave him to the city in 1975, for its 550th birthday. His full name is Fons Sapientiae, the fountain of wisdom.',
    ),
  },
  kot: {
    name: t('Koten', 'Student rooms'),
    fact: t('In Nederland zit je op kamers. Op kot zit je enkel in België.', 'Only in Belgium do students live "op kot"; the Dutch call it "op kamers".'),
  },
  alma3: {
    name: 'Alma 3',
    fact: t('Alma 3 ligt op nummer 3 van de Steengroevenlaan.', 'Alma 3 is at number 3 of the Steengroevenlaan.'),
  },
  cba: {
    name: 'CBA',
    fact: t(
      'Rafael Moneo bouwde de bib in en rond een klooster uit de zestiende eeuw. Ze opende op 1 oktober 2002.',
      'Rafael Moneo built the library in and around a sixteenth-century priory. It opened on 1 October 2002.',
    ),
  },
  begijnhof: {
    name: t('Groot Begijnhof', 'Great Beguinage'),
    fact: t('De universiteit kocht het begijnhof in 1962. Sinds 1998 is het werelderfgoed.', 'The university bought the beguinage in 1962. It has been World Heritage since 1998.'),
  },
  totem: {
    name: t('De kever', 'The beetle'),
    fact: t(
      'Totem van Jan Fabre, een kever op een naald van 23 meter. De universiteit gaf hem aan de stad toen ze 575 jaar bestond.',
      'Totem by Jan Fabre, a beetle on a 23-metre needle. The university gave it to the city for its 575th birthday.',
    ),
  },
  molen: {
    name: t('De molen', 'The mill'),
    fact: t(
      'De watermolen naast het kasteel dateert van rond 1636, maar op die plek stond al voor 1286 een molen.',
      'The watermill next to the castle dates from around 1636, but a mill stood there before 1286.',
    ),
  },
  gasthuis: {
    name: 'Gasthuisberg',
    fact: t(
      'In 1971 viel de keuze op deze heuvel. Kindergeneeskunde was in 1975 als eerste in gebruik.',
      'This hill was chosen in 1971. Paediatrics was the first part in use, in 1975.',
    ),
  },
  oudemarkt: {
    name: 'Oude Markt',
    fact: t('Ze noemen de Oude Markt de langste toog van Europa.', 'The Oude Markt is nicknamed the longest bar in Europe.'),
  },
  mtm: {
    name: t('Materiaalkunde', 'Materials Engineering'),
    fact: t('Hier onderzoeken ze metalen, keramiek, polymeren en composieten.', 'They research metals, ceramics, polymers and composites here.'),
  },
  park: {
    name: t('Abdij van Park', 'Park Abbey'),
    fact: t('De abdij werd gesticht in 1129.', 'The abbey was founded in 1129.'),
  },
  station: {
    name: t('Station', 'Station'),
    fact: t('Henri Fouquet ontwierp het station in 1875. Het opende in 1879.', 'Henri Fouquet designed the station in 1875. It opened in 1879.'),
  },
  tti: {
    name: 'TTI',
    fact: t('Het Thermotechnisch Instituut is een beschermd monument.', 'The Thermotechnical Institute is a listed monument.'),
  },
  kasteel: {
    name: t('Kasteel van Arenberg', 'Arenberg Castle'),
    fact: t('De hertog van Arenberg schonk het kasteel in 1916 aan de universiteit.', 'The Duke of Arenberg donated the castle to the university in 1916.'),
  },
  pieter: {
    name: t('Sint-Pieterskerk', "Saint Peter's Church"),
    fact: t(
      'Er waren drie torens gepland, de hoogste van ongeveer 150 meter. In 1541 stopten de werken, en enkel de voet staat er.',
      'Three towers were planned, the highest about 150 metres. Work stopped in 1541, and only the base was built.',
    ),
  },
  michiel: {
    name: t('Sint-Michielskerk', "Saint Michael's Church"),
    fact: t(
      'De gevel lijkt op een altaar. In 1944 werd de kerk bijna helemaal verwoest, maar net die gevel bleef staan.',
      'The façade looks like an altar. In 1944 the church was almost completely destroyed, but that façade survived.',
    ),
  },
  gerechtshof: {
    name: t('Gerechtshof', 'Courthouse'),
    fact: t('Het gerechtshof staat aan het Smoldersplein en is van architect Oscar Francotte.', 'The courthouse is on the Smoldersplein and was designed by Oscar Francotte.'),
  },
  hal: {
    name: t('Universiteitshal', 'University Hall'),
    fact: t('Dit was de middeleeuwse lakenhal. Nu zit het bestuur van KU Leuven er.', 'This was the medieval cloth hall. Now it houses the administration of KU Leuven.'),
  },
  kruidtuin: {
    name: t('Kruidtuin', 'Botanical garden'),
    fact: t(
      'De oudste botanische tuin van België. De universiteit legde hem in 1738 aan voor haar studenten geneeskunde, toen nog op een andere plek.',
      'The oldest botanical garden in Belgium. The university created it in 1738 for its medical students, then still at another spot.',
    ),
  },
  wijk: {
    name: t('Studentenwijk Arenberg', 'Arenberg residences'),
    fact: t(
      'De residenties zijn vernoemd naar bergen, zoals de Eiger, de K2 en de Annapurna.',
      'The residences are named after mountains, such as the Eiger, K2 and Annapurna.',
    ),
  },
  cw: {
    name: t('Computerwetenschappen', 'Computer Science'),
    fact: t(
      'Het departement houdt een online museum bij van zijn oude computers, van rekenlat tot server.',
      'The department keeps an online museum of its old computers, from slide rule to server.',
    ),
  },
  bouwkunde: {
    name: t('Bouwkunde', 'Civil Engineering'),
    fact: t(
      'Het hoort bij de Speciale Scholen voor Ingenieurs, de oudste universiteitsgebouwen op de campus. Ze zijn beschermd als stadsgezicht.',
      'It is part of the Special Schools for Engineers, the oldest university buildings on the campus. They are a listed site.',
    ),
  },
  quadrivium: {
    name: 'Quadrivium',
    fact: t(
      'In Aula Rosalind Franklin kunnen 600 studenten zitten.',
      'Aula Rosalind Franklin seats 600 students.',
    ),
  },
  landbouw: {
    name: t('Landbouwinstituut', 'Agricultural Institute'),
    fact: t(
      'Kanunnik Raymond Lemaire ontwierp het, en het werd gebouwd in 1937. Het is een beschermd monument.',
      'Canon Raymond Lemaire designed it, and it was built in 1937. It is a listed monument.',
    ),
  },
  esat: {
    name: t('Elektrotechniek (ESAT)', 'Electrical Engineering (ESAT)'),
    fact: t(
      'ESAT was oorspronkelijk de afkorting van vier onderzoeksdomeinen van het departement.',
      'ESAT was originally an abbreviation of four research areas of the department.',
    ),
  },
  gevangenis: {
    name: t('De gevangenis', 'The prison'),
    fact: t(
      'Leuven-Centraal heeft zes vleugels in een ster en is in gebruik sinds 1 oktober 1860.',
      'Leuven Central has six wings in a star and has been in use since 1 October 1860.',
    ),
  },
  ohl: {
    name: t('Stadion van OHL', 'OHL stadium'),
    fact: t(
      'Den Dreef heette tot 2002 Leuvens Sportcentrum. Het veranderde van naam toen OHL ontstond.',
      'Den Dreef was called Leuvens Sportcentrum until 2002. It changed its name when OHL was founded.',
    ),
  },
  keizersberg: {
    name: 'Keizersberg',
    fact: t(
      'In 1230 liet de hertog van Brabant hier een burcht bouwen. Ze werd afgebroken in 1782; de abdij kwam er pas in de negentiende eeuw.',
      'In 1230 the Duke of Brabant had a castle built here. It was demolished in 1782; the abbey only came in the nineteenth century.',
    ),
  },
  kbc: {
    name: t('KBC, het paleis', 'KBC, the palace'),
    fact: t(
      'Het werd ontworpen als regionaal hoofdkantoor van CERA en was af in 1991.',
      'It was designed as a regional headquarters for CERA and completed in 1991.',
    ),
  },
  bib: {
    name: t('Universiteitsbibliotheek', 'University Library'),
    fact: t('In de toren hangen 63 klokken. Voor 1983 waren dat er 48.', 'There are 63 bells in the tower. Before 1983 there were 48.'),
  },
  imec: {
    name: 'imec',
    fact: t('De toren van imec telt zestien verdiepingen.', 'The imec tower has sixteen floors.'),
  },
  stadhuis: {
    name: t('Stadhuis', 'Town Hall'),
    fact: t(
      'De nissen bleven eeuwen leeg. De meer dan 230 beelden kwamen er pas in de negentiende eeuw in.',
      'The niches stayed empty for centuries. The 230-plus statues were only added in the nineteenth century.',
    ),
  },
  // Nog niet in STUDY_BUILDINGS: de app kent naam en tekening al, zodat het gebouw meteen klopt zodra de site het toevoegt.
  wtk: {
    name: t('Werktuigkunde', 'Mechanical Engineering'),
    fact: t(
      'Werktuigkunde ligt op Celestijnenlaan 300. Je herkent het gebouw aan het tandwiel voor de deur.',
      'Mechanical Engineering is at Celestijnenlaan 300. You can spot the building by the gear in front of it.',
    ),
  },
}));

/** Een gebouw dat deze app nog niet kent, komt van een nieuwere server. */
export function buildingName(key: string): string {
  return INFO()[key]?.name ?? t('Nieuw gebouw', 'New building');
}

export function buildingFact(key: string): string | null {
  return INFO()[key]?.fact ?? null;
}

/** Hoelang je aan dit gebouw bouwt. */
export function minutesOf(key: string): number {
  return studyBuildingMinutes(key) ?? 10;
}

/** Hoever een groot bouwwerk staat, van 0 tot 1; pas op 1 is het af. */
export function landmarkProgress(landmark: AppStudyLandmark): number {
  return landmark.completed ? 1 : Math.min(0.99, landmark.seconds / (studyLandmarkSeconds(landmark.key) ?? Infinity));
}

/** "12 u van 300 u"; de minuten doen er bij zo'n doel enkel toe in het eerste uur. */
export function landmarkLine(landmark: AppStudyLandmark): string {
  if (landmark.completed) return t('Af', 'Finished');
  const goal = formatSpan(studyLandmarkSeconds(landmark.key) ?? 0);
  const done = formatSpan(landmark.seconds < 3600 ? landmark.seconds : Math.floor(landmark.seconds / 3600) * 3600);
  return t(`${done} van ${goal}`, `${done} of ${goal}`);
}

type AchievementText = {
  /** De naam van brons, zoals de prestatie altijd heette. */
  name: string;
  hint: string;
  building: string;
  /** De naam bij een niveau, met het doel in uren voor tijd en anders als aantal. */
  named: (target: number, tier: AppStudyTier) => string;
};

export const ACHIEVEMENT_TEXT = perLanguage((): Record<AppStudyAchievementKey, AchievementText> => ({
  first: {
    name: t('Eerste gebouw', 'First building'),
    hint: t('Werk een gebouw af', 'Finish a building'),
    building: 'kot',
    named: (n) => (n === 1 ? t('Eerste gebouw', 'First building') : t(`${n} gebouwen af`, `${n} buildings finished`)),
  },
  cba10: {
    name: t('10 keer de CBA', 'The CBA 10 times'),
    hint: t('45 minuten per keer', '45 minutes each time'),
    building: 'cba',
    named: (n) => t(`${n} keer de CBA`, `The CBA ${n} times`),
  },
  week25: {
    name: t('25 uur in een week', '25 hours in a week'),
    hint: t('Van maandag tot zondag', 'Monday to Sunday'),
    building: 'kasteel',
    named: (n) => t(`${n} uur in een week`, `${n} hours in a week`),
  },
  early5: {
    name: t('5 keer begonnen voor 8 uur', 'Started before 8 am 5 times'),
    hint: t('Telt vanaf 25 minuten', 'Counts from 25 minutes'),
    building: 'station',
    named: (n) => t(`${n} keer begonnen voor 8 uur`, `Started before 8 am ${n} times`),
  },
  streak14: {
    name: t('14 dagen op rij', '14 days in a row'),
    hint: t('Een vrije dag breekt de reeks niet', 'A day off does not break the streak'),
    building: 'stadhuis',
    named: (n) => t(`${n} dagen op rij`, `${n} days in a row`),
  },
  all: {
    name: t('Alle gebouwen een keer', 'Every building once'),
    hint: t('Kijk bij Gebouwen wat je nog mist', 'See what you miss under Buildings'),
    building: 'imec',
    named: (_n, tier) =>
      tier === 'goud'
        ? t('Alle gebouwen vijf keer', 'Every building five times')
        : tier === 'zilver'
          ? t('Alle gebouwen drie keer', 'Every building three times')
          : t('Alle gebouwen een keer', 'Every building once'),
  },
  hours: {
    name: t('25 uur gestudeerd', '25 hours studied'),
    hint: t('Alles samen, sinds je begon', 'All together, since you started'),
    building: 'pieter',
    named: (n) => t(`${n} uur gestudeerd`, `${n} hours studied`),
  },
  visits: {
    name: t('5 keer op bezoek', '5 visits'),
    hint: t('Laat iets achter bij een groepsgenoot', 'Leave something for a group member'),
    building: 'begijnhof',
    named: (n) => t(`${n} keer op bezoek`, `${n} visits`),
  },
}));

/** Een prestatie die in seconden telt; die toont de app in uren. */
export const ACHIEVEMENT_IN_TIME: ReadonlySet<AppStudyAchievementKey> = new Set(['week25', 'hours']);

export const TIER_NAMES = perLanguage((): Record<AppStudyTier, string> => ({
  brons: t('Brons', 'Bronze'),
  zilver: t('Zilver', 'Silver'),
  goud: t('Goud', 'Gold'),
}));

export const THEME_NAMES = perLanguage((): Record<AppStudyThemeKey, string> => ({
  gewoon: t('Zomer', 'Summer'),
  herfst: t('Herfst', 'Autumn'),
  lente: t('Lente', 'Spring'),
  winter: t('Winter', 'Winter'),
}));
