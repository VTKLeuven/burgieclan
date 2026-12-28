import { STUDY_LOOK_ITEMS, STUDY_LOOK_MAX_EXTRAS, STUDY_LOOK_SAME, studyLookBase, type AppStudyLook, type AppStudyLookPart, type AppStudyLookPrice, type AppStudyShop } from '../vtkContract';
import { perLanguage, t } from '../lang';
import { NAMEN as BAARD_NAMEN } from './stukken/baard';
import { NAMEN as BRIL_NAMEN } from './stukken/bril';
import { NAMEN as EXTRA_NAMEN } from './stukken/extra';
import { NAMEN as HOOFD_NAMEN } from './stukken/hoofd';
import type { Naam } from './stukken/namen';
import { NAMEN as ONDER_NAMEN } from './stukken/onder';
import { NAMEN as SCHOENEN_NAMEN } from './stukken/schoenen';
import { NAMEN as TOP_NAMEN } from './stukken/top';

/**
 * Ported from `src/avatar/catalog.ts` in vtk-app (comments as there).
 *
 * Wat er in de kiezer van je figuur staat, met de namen in twee talen (december 2026).
 * Wat bestaat en wat het kost, komt uit het contract (`STUDY_LOOK_ITEMS`); een stuk dat de
 * server kent en deze app nog niet, staat er niet, en een stuk dat de app kent en de
 * server niet meer, ook niet.
 *
 * `hint` zegt bij een stuk voor een studierichting welke, zoals de avatars per richting
 * in de winkel.
 */
type Label = {
  name: string;
  hint?: string;
  /** Hoe dit stuk heet tussen zijn andere versies (`STUDY_LOOK_VARIANTS`), als dat niet `name` is. */
  version?: string;
};

/** De namen uit een bestand in `stukken/`, als `Label`. Called inside `LABELS`, so `t` reads the language of then. */
function labels(namen: Record<string, Naam>): Record<string, Label> {
  const out: Record<string, Label> = {};
  for (const [key, naam] of Object.entries(namen))
    out[key] = {
      name: t(naam.nl, naam.en),
      ...(naam.hint ? { hint: t(naam.hint[0], naam.hint[1]) } : {}),
      ...(naam.versie ? { version: t(naam.versie[0], naam.versie[1]) } : {}),
    };
  return out;
}

/** Built once per language (`perLanguage`), since Burgieclan switches language without a reload. */
export const LABELS = perLanguage((): Record<AppStudyLookPart, Record<string, Label>> => {
const RICHTING = {
  architectuur: t('Architectuur', 'Architecture'),
  biomedisch: t('Biomedisch', 'Biomedical'),
  bouwkunde: t('Bouwkunde', 'Civil'),
  chemie: t('Chemie', 'Chemical'),
  computer: t('Computerwetenschappen', 'Computer science'),
  elektro: t('Elektrotechniek', 'Electrical'),
  energie: t('Energie', 'Energy'),
  ai: 'AI',
  materialen: t('Materiaalkunde', 'Materials'),
  mobiliteit: 'Mobility',
  nano: t('Nanowetenschappen', 'Nanoscience'),
  urbanisme: 'Urbanism',
  wiskunde: t('Wiskundige ingenieurstechnieken', 'Mathematical eng.'),
  werktuigkunde: t('Werktuigkunde', 'Mechanical'),
};

return {
  hair: {
    kort: { name: t('Kort', 'Short') },
    buzz: { name: t('Opgeschoren', 'Buzz cut') },
    fade: { name: 'Fade' },
    scheiding: { name: t('Zijscheiding', 'Side part') },
    midden: { name: t('Middenscheiding', 'Middle part') },
    kuif: { name: t('Kuif', 'Quiff') },
    krullen: { name: t('Krullen', 'Curls') },
    krullenlang: { name: t('Lange krullen', 'Long curls') },
    lang: { name: t('Lang', 'Long') },
    pony: { name: t('Lang met pony', 'Long with bangs') },
    halflang: { name: t('Halflang', 'Shoulder length') },
    golvend: { name: t('Golvend', 'Wavy') },
    bob: { name: 'Bob' },
    pixie: { name: 'Pixie' },
    staart: { name: t('Paardenstaart', 'Ponytail') },
    knot: { name: t('Knot', 'Bun') },
    afro: { name: 'Afro' },
    lokken: { name: 'Dreadlocks' },
    vlechten: { name: t('Vlechten', 'Braids') },
    kaal: { name: t('Kaal', 'Bald') },
    matje: { name: t('Matje', 'Mullet') },
    hanenkam: { name: t('Hanenkam', 'Mohawk') },
    krulkop: { name: t('Krulkop', 'Curly top') },
    afrokort: { name: t('Korte afro', 'Short afro') },
    twistskort: { name: t('Korte twists', 'Short twists') },
    cornrows: { name: 'Cornrows' },
    crewcut: { name: 'Crew cut' },
    strak: { name: t('Strakke scheiding', 'Slick side part') },
    bloempot: { name: t('Bloempot', 'Bowl cut') },
    achterover: { name: t('Achterover', 'Slicked back') },
    locs: { name: 'Locs' },
    locslang: { name: t('Lange locs', 'Long locs') },
    boxbraids: { name: 'Box braids' },
    boxbraidslang: { name: t('Lange box braids', 'Long box braids') },
    twists: { name: 'Twists' },
    cornrowvlechten: { name: t('Cornrowvlechten', 'Cornrow braids') },
    zijvlecht: { name: t('Zijvlecht', 'Side braid') },
    halfop: { name: t('Halfopgestoken', 'Half-up') },
    staartjes: { name: t('Staartjes', 'Pigtails') },
    afropuff: { name: 'Afro puff' },
    bantu: { name: 'Bantu knots' },
    spacebuns: { name: 'Space buns' },
    manbun: { name: t('Knotje', 'Man bun') },
    vetkuif: { name: t('Vetkuif', 'Pompadour') },
    blokhaar: { name: t('Blokhaar', 'Exam hair'), hint: t('Na een nacht blokken', 'After a night of studying') },
    vlechtkroon: { name: t('Vlechtkroon', 'Crown braid') },
    blokknot: { name: t('Blokknot', 'Study bun'), hint: t('Met een potlood erdoor', 'With a pencil through it') },
    zijgeschoren: { name: t('Opzij geschoren', 'Side shave') },
    stekels: { name: t('Stekels', 'Spikes') },
    vtkpunten: { name: t('VTK-punten', 'VTK tips') },
    tandwiel: { name: t('Tandwiel', 'Gear fade'), hint: t('Een tandwiel in de zijkant geschoren', 'A gear shaved into the side') },
    afroxl: { name: 'Afro XL' },
    vtksplit: { name: t('VTK-split', 'VTK split dye'), hint: t('Half geel, half navy', 'Half yellow, half navy') },
    regenboog: { name: t('Regenboog', 'Rainbow') },
    onderstroom: { name: t('Onder stroom', 'Live wire') },
    ellenlang: { name: t('Ellenlange vlecht', 'Endless braid'), hint: t('Tot op de grond', 'All the way to the floor') },
  },
  hairColor: {
    zwart: { name: t('Zwart', 'Black') },
    donkerbruin: { name: t('Donkerbruin', 'Dark brown') },
    bruin: { name: t('Bruin', 'Brown') },
    lichtbruin: { name: t('Lichtbruin', 'Light brown') },
    kastanje: { name: t('Kastanje', 'Chestnut') },
    ros: { name: t('Ros', 'Ginger') },
    rossig: { name: t('Rossig blond', 'Strawberry blond') },
    blond: { name: 'Blond' },
    lichtblond: { name: t('Lichtblond', 'Light blond') },
    asblond: { name: t('Asblond', 'Ash blond') },
    grijs: { name: t('Grijs', 'Grey') },
    wit: { name: t('Wit', 'White') },
    vtkgeel: { name: t('VTK-geel', 'VTK yellow') },
    vtkblauw: { name: t('Blauw', 'Blue') },
    roze: { name: t('Roze', 'Pink') },
    groen: { name: t('Groen', 'Green') },
    paars: { name: t('Paars', 'Purple') },
  },
  eyes: {
    bruin: { name: t('Bruin', 'Brown') },
    donker: { name: t('Donkerbruin', 'Dark brown') },
    hazel: { name: 'Hazel' },
    groen: { name: t('Groen', 'Green') },
    blauw: { name: t('Blauw', 'Blue') },
    grijs: { name: t('Grijs', 'Grey') },
  },
  beard: {
    stoppels: { name: t('Stoppels', 'Stubble') },
    snor: { name: t('Snor', 'Moustache') },
    sik: { name: t('Sik', 'Goatee') },
    kort: { name: t('Korte baard', 'Short beard') },
    vol: { name: t('Volle baard', 'Full beard') },
    ...labels(BAARD_NAMEN),
  },
  glasses: {
    rond: { name: t('Rond', 'Round') },
    recht: { name: t('Recht', 'Square') },
    dik: { name: t('Dik montuur', 'Thick frame') },
    kattenoog: { name: t('Kattenoog', 'Cat-eye') },
    halverand: { name: t('Halve rand', 'Half-rim') },
    schildpad: { name: t('Schildpad', 'Tortoiseshell') },
    veiligheid: { name: t('Veiligheidsbril', 'Safety goggles'), hint: RICHTING.chemie },
    zon: { name: t('Zonnebril', 'Sunglasses') },
    hartjes: { name: t('Hartjesbril', 'Heart glasses') },
    vr: { name: t('VR-bril', 'VR headset'), hint: RICHTING.ai },
    ...labels(BRIL_NAMEN),
  },
  top: {
    tshirt_wit: { name: t('Wit T-shirt', 'White T-shirt') },
    tshirt_navy: { name: t('Navy T-shirt', 'Navy T-shirt') },
    tshirt_grijs: { name: t('Grijs T-shirt', 'Grey T-shirt') },
    tshirt_zwart: { name: t('Zwart T-shirt', 'Black T-shirt') },
    hemd_wit: { name: t('Wit hemd', 'White shirt') },
    hemd_blauw: { name: t('Lichtblauw hemd', 'Light blue shirt') },
    blouse: { name: 'Blouse' },
    tshirt_vtk: { name: t('VTK-shirt', 'VTK shirt') },
    hoodie: { name: t('Grijze hoodie', 'Grey hoodie') },
    hoodie_navy: { name: t('VTK-hoodie', 'VTK hoodie') },
    hoodie_geel: { name: t('Gele hoodie', 'Yellow hoodie') },
    fleece_groen: { name: t('Groene fleece', 'Green fleece') },
    flanel: { name: t('Flanellen hemd', 'Flannel shirt') },
    ruches: { name: t('Blouse met ruches', 'Ruffled blouse') },
    coltrui: { name: t('Zwarte coltrui', 'Black turtleneck'), hint: RICHTING.architectuur },
    hacker: { name: 'Hacker-hoodie', hint: RICHTING.computer },
    hesje: { name: t('Fluohesje', 'High-vis vest'), hint: RICHTING.bouwkunde },
    loopshirt: { name: t('24 urenloop', '24-hour run') },
    tapshirt: { name: t('Tappershemd', 'Bar shirt') },
    overall: { name: 'Overall', hint: RICHTING.werktuigkunde },
    labojas: { name: t('Labojas', 'Lab coat'), hint: RICHTING.chemie },
    kersttrui: { name: t('Kersttrui', 'Christmas jumper') },
    blazer: { name: 'Blazer' },
    kostuum: { name: t('Kostuum met das', 'Suit and tie') },
    pak: { name: t('Galapak', 'Gala suit') },
    praesidiumshirt: { name: t('Praesidiumshirt', 'Praesidium shirt') },
    praesidiumtrui: { name: t('Praesidiumtrui', 'Praesidium fleece') },
    ...labels(TOP_NAMEN),
  },
  bottom: {
    jeans: { name: 'Jeans' },
    lichtejeans: { name: t('Lichte jeans', 'Light jeans') },
    zwart: { name: t('Zwarte broek', 'Black trousers') },
    navy: { name: t('Navy broek', 'Navy trousers') },
    chino: { name: 'Chino' },
    beige: { name: t('Beige broek', 'Beige trousers') },
    wijdlicht: { name: t('Wijde lichte jeans', 'Wide light jeans') },
    wijddonker: { name: t('Wijde donkere jeans', 'Wide dark jeans') },
    wijdbeige: { name: t('Wijde beige broek', 'Wide beige trousers') },
    groen: { name: t('Groene broek', 'Green trousers') },
    wit: { name: t('Witte broek', 'White trousers') },
    short: { name: 'Short' },
    rok: { name: t('Rok', 'Skirt') },
    jogging: { name: 'Jogging' },
    ...labels(ONDER_NAMEN),
  },
  shoes: {
    wit: { name: t('Witte sneakers', 'White sneakers') },
    zwart: { name: t('Zwarte schoenen', 'Black shoes') },
    bruin: { name: t('Bruine schoenen', 'Brown shoes') },
    groen: { name: t('Groene sneakers', 'Green sneakers') },
    rood: { name: t('Rode sneakers', 'Red sneakers') },
    geel: { name: t('Gele sneakers', 'Yellow sneakers') },
    canvas: { name: t('Zwarte canvas', 'Black canvas') },
    streep: { name: t('Met strepen', 'Striped') },
    botten: { name: t('Botten', 'Boots') },
    ...labels(SCHOENEN_NAMEN),
  },
  head: {
    pet: { name: t('VTK-pet', 'VTK cap') },
    petachter: { name: t('Pet achterstevoren', 'Cap backwards') },
    muts: { name: t('Muts', 'Beanie') },
    zonnebrilop: { name: t('Zonnebril in het haar', 'Sunglasses on head') },
    koptelefoon: { name: t('Koptelefoon', 'Headphones') },
    kerstmuts: { name: t('Kerstmuts', 'Santa hat') },
    helm: { name: t('Werfhelm', 'Hard hat'), hint: RICHTING.bouwkunde },
    lashelm: { name: t('Lashelm', 'Welding helmet'), hint: RICHTING.materialen },
    studentenpet: { name: t('Studentenpet', 'Student cap') },
    haai: { name: t('Knuffelhaai', 'Plush shark') },
    afstudeerhoed: { name: t('Afstudeerhoed', 'Graduation cap') },
    kroon: { name: t('Kroon', 'Crown') },
    ...labels(HOOFD_NAMEN),
  },
  extras: {
    koffie: { name: t('Koffie', 'Coffee') },
    geodriehoek: { name: t('Geodriehoek', 'Set square'), hint: RICHTING.wiskunde },
    pakje: { name: t('Pakje', 'Parcel'), hint: RICHTING.mobiliteit },
    plattegrond: { name: t('Plattegrond', 'City map'), hint: RICHTING.urbanisme },
    oorringen: { name: t('Oorringen', 'Hoop earrings') },
    das: { name: t('VTK-das', 'VTK tie') },
    cursus: { name: t('Cursus', 'Course notes') },
    erlenmeyer: { name: 'Erlenmeyer', hint: RICHTING.chemie },
    soldeerbout: { name: t('Soldeerbout', 'Soldering iron'), hint: RICHTING.elektro },
    dnamodel: { name: t('DNA-model', 'DNA model'), hint: RICHTING.biomedisch },
    windmolen: { name: t('Windturbine', 'Wind turbine'), hint: RICHTING.energie },
    champagne: { name: t('Fles bubbels', 'Bottle of bubbly') },
    slinger: { name: t('Bloemenslinger', 'Flower lei') },
    rugzak: { name: t('Rugzak', 'Backpack') },
    rekenmachine: { name: t('Rekenmachine', 'Calculator') },
    laptop: { name: 'Laptop', hint: RICHTING.computer },
    wafer: { name: 'Wafer', hint: RICHTING.nano },
    koker: { name: t('Plannenkoker', 'Drawing tube'), hint: RICHTING.architectuur },
    sjaal: { name: t('VTK-sjaal', 'VTK scarf') },
    stethoscoop: { name: t('Stethoscoop', 'Stethoscope'), hint: RICHTING.biomedisch },
    robotje: { name: t('Robotje', 'Little robot'), hint: RICHTING.werktuigkunde },
    panda: { name: t('Knuffelpanda', 'Plush panda') },
    lint: { name: t('Praesidiumlint', 'Praesidium sash') },
    lint_farmaceutica: { name: t('Lint van Farmaceutica', 'Farmaceutica sash') },
    lint_lbk: { name: t('Lint van LBK', 'LBK sash') },
    lint_industria: { name: t('Lint van Industria', 'Industria sash') },
    lint_apolloon: { name: t('Lint van Apolloon', 'Apolloon sash') },
    ...labels(EXTRA_NAMEN),
  },
};
});

/**
 * Waar een extra zit. Twee dingen op dezelfde plaats kan niet (één ding per hand), dus
 * wie een tweede kiest, legt het eerste weg.
 */
export const EXTRA_PLACE: Record<string, string> = {
  koffie: 'rechts',
  erlenmeyer: 'rechts',
  soldeerbout: 'rechts',
  windmolen: 'rechts',
  plattegrond: 'rechts',
  champagne: 'rechts',
  geodriehoek: 'links',
  laptop: 'links',
  dnamodel: 'links',
  wafer: 'links',
  pakje: 'links',
  cursus: 'links',
  rekenmachine: 'links',
  panda: 'links',
  rugzak: 'rug',
  koker: 'rug',
  sjaal: 'hals',
  stethoscoop: 'hals',
  slinger: 'hals',
  das: 'hals',
  robotje: 'schouder',
  oorringen: 'oren',
  lint: 'lint',
  lint_farmaceutica: 'lint',
  lint_lbk: 'lint',
  lint_industria: 'lint',
  lint_apolloon: 'lint',
  ...Object.fromEntries(Object.entries(EXTRA_NAMEN).flatMap(([key, naam]) => (naam.plaats ? [[key, naam.plaats]] : []))),
};

export type LookPrice = AppStudyLookPrice;

/** Of je een stuk hebt dat niet te koop is: van het praesidium, of van je kring. */
function granted(shop: AppStudyShop | null, part: AppStudyLookPart, name: string, price: LookPrice): boolean {
  if (price === 'praesidium') return Boolean(shop?.praesidium);
  return Boolean(shop?.granted?.includes(`${part}.${name}`));
}

/** Wat een stuk kost, of `undefined` voor iets dat de server niet (meer) kent. */
export function priceOf(part: AppStudyLookPart, name: string): LookPrice | undefined {
  const items = STUDY_LOOK_ITEMS[part] as Record<string, LookPrice>;
  return Object.prototype.hasOwnProperty.call(items, name) ? items[name] : undefined;
}

/** De stukken van een deel die de app kan tekenen en de server kent, gratis eerst. */
export function choicesOf(part: AppStudyLookPart, shop: AppStudyShop | null): string[] {
  const items = STUDY_LOOK_ITEMS[part] as Record<string, LookPrice>;
  return Object.keys(items).filter((name) => {
    if (!LABELS()[part][name]) return false;
    // Een andere versie van een stuk heeft geen eigen tegel: die kies je onder het stuk zelf.
    if (studyLookBase(part, name) !== name) return false;
    // Regel 11: wat je niet mag, zie je niet. Het praesidium ziet wat van hen is, een
    // praeses van een andere kring het lint van zijn kring.
    if (typeof items[name] === 'string') return granted(shop, part, name, items[name]);
    return true;
  });
}

export const lookItem = (part: AppStudyLookPart, name: string) => `look:${part}.${name}`;

/** Of je dit stuk hebt: gratis, gekocht, de pet achterstevoren, of van het praesidium of je kring. */
export function owns(shop: AppStudyShop | null, part: AppStudyLookPart, name: string): boolean {
  const price = priceOf(part, name);
  if (price === undefined) return false;
  if (typeof price === 'string') return granted(shop, part, name, price);
  if (price === 0) return true;
  const owned = shop?.owned ?? [];
  const same = STUDY_LOOK_SAME[`${part}.${name}`];
  return owned.includes(lookItem(part, name)) || Boolean(same && owned.includes(`look:${same}`));
}

/** Wat je voor deze figuur nog moet kopen, met de som. */
export function toBuy(shop: AppStudyShop | null, look: AppStudyLook): { items: string[]; total: number } {
  const wearing: [AppStudyLookPart, string | null][] = [
    ['hair', look.hair],
    ['hairColor', look.hairColor],
    ['eyes', look.eyes],
    ['beard', look.beard],
    ['glasses', look.glasses],
    ['top', look.top],
    ['bottom', look.bottom],
    ['shoes', look.shoes],
    ['head', look.head],
    ...look.extras.map((extra): [AppStudyLookPart, string] => ['extras', extra]),
  ];
  const items: string[] = [];
  let total = 0;
  for (const [part, name] of wearing) {
    if (!name || owns(shop, part, name)) continue;
    const price = priceOf(part, name);
    if (typeof price !== 'number') continue;
    // De pet en de pet achterstevoren zijn dezelfde: koop dan de gewone.
    const same = STUDY_LOOK_SAME[`${part}.${name}`];
    const item = same ? `look:${same}` : lookItem(part, name);
    if (items.includes(item)) continue;
    items.push(item);
    total += same ? (priceOf(same.split('.')[0] as AppStudyLookPart, same.split('.')[1]) as number) : price;
  }
  return { items, total };
}

/**
 * Een extra erbij of eraf; wat op dezelfde plaats zat, gaat weg. De server aanvaardt er
 * hoogstens `STUDY_LOOK_MAX_EXTRAS`: kies je er een te veel, dan gaat wat het langst aan stond.
 */
export function toggleExtra(extras: string[], extra: string): string[] {
  if (extras.includes(extra)) return extras.filter((item) => item !== extra);
  const place = EXTRA_PLACE[extra];
  return [...extras.filter((item) => EXTRA_PLACE[item] !== place), extra].slice(-STUDY_LOOK_MAX_EXTRAS);
}

/** Een figuur waar enkel in staat wat deze app en de server allebei kennen. */
export function cleanLook(look: AppStudyLook): AppStudyLook {
  return { ...look, extras: (look.extras ?? []).filter((extra) => LABELS().extras[extra] && priceOf('extras', extra) !== undefined) };
}
