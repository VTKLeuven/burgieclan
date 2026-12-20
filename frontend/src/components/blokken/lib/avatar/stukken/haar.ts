import type { Color, HairKit, HairPaint } from '../voxel';

/**
 * Meer kapsels (20 december 2026), getekend zoals die in `haar` van `voxel.ts`: een schil
 * rond het hoofd (`schil`), en wat uitsteekt (een knot, vlechten, lokken) als blokjes
 * erbovenop. Overgenomen uit een eerdere versie van de figuur op een kleiner raster, en hier
 * opnieuw getekend voor dit hoofd van 14 bij 12 bij 14.
 *
 * Het hoofd (`H`): x van `hx0` tot `hx1` (het midden `cx`), y van `hy0` (achter) tot `hy1`
 * (voor, het gezicht op `hf`), z van `hz0` (kin) tot `hz1` (kruin). De ogen staan op `ez`.
 * De figuur kijkt naar +y. Een kapsel dat hier staat, gaat voor op `haar`; de naam moet
 * ook in het contract (`STUDY_LOOK_ITEMS.hair`) en in `catalog.ts` staan.
 */
export const HAAR: Record<string, (k: HairKit) => void> = {};

/** Hoe rond (zie `ROND` in `voxel.ts`), voor de kapsels hier. */
export const HAAR_ROND: Record<string, [number, number]> = {
  krulkop: [3.5, 2.5],
  afrokort: [3.5, 2.2],
  strak: [2, 3],
  crewcut: [1.5, 3],
  bloempot: [3, 2.6],
  achterover: [2.5, 3],
  afroxl: [7.5, 2.1],
  twistskort: [3, 2.6],
};

// ── Hulpjes ────────────────────────────────────────────────────────────────

const VTK_GEEL = '#FFD23F';
const VTK_NAVY = '#14213D';
const GOUD = '#D9A93A';

/** Het hoogste blokje in een kolom, of -1. */
function topAt(k: HairKit, x: number, y: number): number {
  for (let z = k.v.Z - 1; z >= 0; z--) if (k.v.g(x, y, z)) return z;
  return -1;
}

/** Een ellipsoïde rond (mx, my, mz) met stralen rx, ry, rz. */
function bol(k: HairKit, mx: number, my: number, mz: number, rx: number, ry: number, rz: number, paint: HairPaint) {
  for (let x = Math.floor(mx - rx); x <= Math.ceil(mx + rx); x++)
    for (let y = Math.floor(my - ry); y <= Math.ceil(my + ry); y++)
      for (let z = Math.floor(mz - rz); z <= Math.ceil(mz + rz); z++) {
        const d = ((x + 0.5 - mx) / rx) ** 2 + ((y + 0.5 - my) / ry) ** 2 + ((z + 0.5 - mz) / rz) ** 2;
        if (d <= 1) k.v.p(x, y, z, paint(x, y, z, 1, 'top'));
      }
}

/** Een gevlochten patroon: om de twee rijen schuift de streng een kant op. */
const vlecht =
  (k: HairKit): HairPaint =>
  (x, _y, z) =>
    (z + (x & 1)) % 3 === 0 ? k.c2 : z % 3 === 1 ? k.c3 : k.c;

/** Een streng van (x, y) van `z1` naar beneden tot `z0`, met een patroon. */
function streng(k: HairKit, x: number, y: number, z0: number, z1: number, paint: HairPaint) {
  for (let z = z0; z < z1; z++) k.v.p(x, y, z, paint(x, y, z, 1, 'zij'));
}

/**
 * Een kapsel van hier in andere kleuren: eerst het gewone kapsel, dan elk blokje dat het
 * zette opnieuw gekleurd met `verf` (met de oude kleur erbij, voor het licht en de schaduw).
 */
function herkleur(k: HairKit, basis: string, verf: (x: number, y: number, z: number, oud: string) => Color) {
  const { v } = k;
  const voor = v.a.slice();
  k.basis(basis);
  for (let i = 0; i < v.a.length; i++) {
    const nu = v.a[i];
    if (!nu || nu === voor[i]) continue;
    const z = i % v.Z;
    const y = Math.floor(i / v.Z) % v.Y;
    const x = Math.floor(i / (v.Y * v.Z));
    v.a[i] = verf(x, y, z, nu);
  }
}

/** Hoe licht een kleur van het haar is ten opzichte van de gewone (`c`), om dat over te nemen. */
function licht(k: HairKit, oud: string): number {
  return oud === k.c2 ? 0.8 : oud === k.c3 ? 1.14 : 1;
}

/** Een korte basis: opgeschoren zijkanten en een laag bovenop, zoals onder een kuif. */
function kortBasis(k: HairKit, slaap = 8) {
  k.schil({ top: 0, zij: 0, rug: 0, pony: k.vast(12), slaap: (fy) => (fy >= 4 ? slaap : 3), nek: k.vast(3) }, k.kortgeknipt);
}

/** Een gewone basis tot over de oren, voor wat er bovenop of achteraan bijkomt. */
function dichtBasis(k: HairKit, dik = 1, paint: HairPaint = k.kleur) {
  k.schil({ top: dik, zij: dik, rug: dik, pony: (fx) => (fx > 2 ? 10 : 11), slaap: (fy) => (fy >= 9 ? 7 : fy >= 4 ? 9 : 3), nek: k.vast(3) }, paint);
}

/** Strengen rond het hoofd naar beneden (locs, box braids, twists): `eind` is waar ze stoppen. */
function hangend(k: HairKit, eind: number, paint: HairPaint, opts: { dicht?: number; kraal?: string } = {}) {
  const { H, v, zT1 } = k;
  const stap = opts.dicht ?? 2;
  const ybody = H.cy - 4;
  // Langs de zijkanten (tot net achter het gezicht) en de achterkant, een blokje buiten het hoofd.
  const plekken: [number, number][] = [];
  for (let y = H.hy0; y < H.hf - 2; y += stap) {
    plekken.push([H.hx0 - 1, y]);
    plekken.push([H.hx1, y]);
  }
  for (let x = H.hx0; x < H.hx1; x += stap) plekken.push([x, H.hy0 - 1]);
  for (const [x, y] of plekken) {
    const zij = x < H.hx0 || x >= H.hx1;
    // Onder de schouders enkel achter de rug, zodat de trui vooraan zichtbaar blijft.
    const laagste = zij && y > ybody ? Math.max(eind, zT1) : eind;
    const lengte = (k.h3(x, y, 7) % 3) - 1;
    const z0 = laagste + lengte;
    streng(k, x, y, z0, H.hz0 + 10, paint);
    if (opts.kraal) v.p(x, y, z0 - 1, opts.kraal);
  }
}

// ── Kort ───────────────────────────────────────────────────────────────────

HAAR.krulkop = (k) => {
  kortBasis(k);
  k.schil(
    { top: 3, zij: 0, rug: 1, voor: (_x, _y, z) => (z >= k.H.hz1 - 2 ? 2 : 0), ruw: true, pony: k.vast(11), slaap: k.vast(12), nek: k.vast(10), boven: (fx) => Math.abs(fx) < 6 },
    k.krul,
  );
};

HAAR.afrokort = (k) => {
  k.schil({ top: 3, zij: 2, rug: 2, voor: 1, ruw: true, pony: k.vast(11), slaap: (fy) => (fy >= 10 ? 9 : 4), nek: k.vast(3) }, k.krul);
};

HAAR.twistskort = (k) => {
  const { H } = k;
  k.schil({ top: 1, zij: 1, rug: 1, pony: k.vast(11), slaap: (fy) => (fy >= 10 ? 9 : 4), nek: k.vast(3) }, k.krul);
  // Korte twists bovenop: om de twee blokjes een stompje van twee tot vier hoog.
  for (let x = H.hx0; x < H.hx1; x += 2)
    for (let y = H.hy0; y < H.hy1; y += 2) {
      const fx = x - H.cx + 0.5;
      const fy = y - H.my + 0.5;
      if ((fx / 7) ** 2 + (fy / 6) ** 2 > 1) continue;
      const top = topAt(k, x, y);
      if (top < H.hz1 - 2) continue;
      const hoog = 2 + (k.h3(x, y, 3) % 3);
      for (let z = top + 1; z <= top + hoog; z++) k.v.p(x, y, z, z % 2 ? k.c2 : k.c);
    }
};

HAAR.cornrows = (k) => {
  const { H, mix, skin, c, c2 } = k;
  // Strakke rijen van voor naar achter, met de huid ertussen en een vlechtpatroon in elke rij.
  // Bovenop en achteraan lopen de rijen langs y en z (gescheiden in x), opzij langs y (gescheiden in z).
  k.schil({ top: 0, zij: 0, rug: 0, pony: k.vast(11), slaap: (fy) => (fy >= 4 ? 9 : 4), nek: k.vast(2) }, (x, y, z, _d, reg) => {
    const opzij = reg === 'zij';
    const tussen = opzij ? (z - H.hz0) % 3 === 0 : (x - H.hx0) % 3 === 0;
    if (tussen) return mix(c, skin, 0.6);
    return ((opzij ? y : y + z) + (x & 1)) % 3 === 0 ? c2 : c;
  });
  // In de nek eindigen de rijen in korte staartjes.
  for (let x = H.hx0 + 2; x < H.hx1 - 2; x += 2) streng(k, x, H.hy0 - 1, H.hz0 - 1, H.hz0 + 3, vlecht(k));
};

HAAR.strak = (k) => {
  const { H, c, c3, shade } = k;
  const deel = -3.5;
  // Plat gekamd met gel: één laag, een scherpe scheiding, en glanzende lijnen naar achteren.
  k.schil(
    {
      top: (x) => (Math.abs(x - H.cx + 0.5 - deel) < 1 ? 0 : 1),
      zij: 0,
      rug: 1,
      voor: (x, _y, z) => (x - H.cx + 0.5 > deel && z >= H.hz1 - 2 ? 1 : 0),
      pony: (fx) => (fx < deel ? 12 : 11),
      slaap: k.kort,
      nek: k.vast(4),
    },
    (x, y, z, d, reg) => {
      const fx = x - H.cx + 0.5;
      if (Math.abs(fx - deel) < 1) return shade(c, 0.6);
      if (reg === 'top' && (x + Math.floor(y / 3)) % 4 === 0) return c3;
      return k.kleur(x, y, z, d, reg);
    },
  );
};

HAAR.crewcut = (k) => {
  const { H } = k;
  k.schil({ top: 0, zij: 0, rug: 0, pony: k.vast(12), slaap: (fy) => (fy >= 4 ? 9 : 4), nek: k.vast(4) }, k.kortgeknipt);
  k.schil(
    { top: 1, zij: 0, rug: 0, voor: (_x, _y, z) => (z >= H.hz1 - 1 ? 1 : 0), pony: k.vast(12), slaap: k.vast(13), nek: k.vast(13), boven: (fx) => Math.abs(fx) < 5 },
    (x, y, z) => (k.h3(x, y, z) % 3 === 0 ? k.c3 : k.c),
  );
};

HAAR.bloempot = (k) => {
  // Een bloempot: overal even lang, recht afgeknipt boven de wenkbrauwen en over de oren.
  k.schil({ top: 2, zij: 2, rug: 2, voor: 1, pony: k.vast(10), slaap: k.vast(6), nek: k.vast(5) }, (x, y, z, d, reg) =>
    reg === 'top' ? k.kleur(x, y, z, d, reg) : (x + 2 * z) % 7 === 0 ? k.c2 : k.c,
  );
};

HAAR.achterover = (k) => {
  const { H } = k;
  // Achterover gekamd: geen pony, lijnen van de kam van voor naar achter.
  k.schil(
    { top: 2, zij: 1, rug: 1, voor: (_x, _y, z) => (z >= H.hz1 - 3 ? 1 : 0), pony: k.vast(13), slaap: k.kort, nek: k.vast(3) },
    (x, y, z, _d, reg) => {
      if (reg === 'top' || reg === 'voor') return x % 2 === 0 ? k.c3 : (y + x) % 5 === 0 ? k.c2 : k.c;
      return (z + x) % 4 === 0 ? k.c2 : k.c;
    },
  );
};

HAAR.blokhaar = (k) => {
  const { H, v } = k;
  // Uit bed gerold na een nacht blokken: alles staat een andere kant op.
  k.schil(
    { top: 2, zij: 1, rug: 2, voor: 1, ruw: true, pony: (fx) => 9 + (k.h3(Math.round(fx), 0, 0) % 3), slaap: (fy) => (fy >= 9 ? 7 : 5), nek: k.vast(2) },
    k.kleur,
  );
  const richtingen = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [1, 1],
    [-1, -1],
  ];
  for (let x = H.hx0; x < H.hx1; x += 3)
    for (let y = H.hy0; y < H.hy1; y += 3) {
      const h = k.h3(x, y, 11);
      if (h % 3 === 0) continue;
      const top = topAt(k, x, y);
      if (top < H.hz1) continue;
      const [dx, dy] = richtingen[h % richtingen.length];
      const lang = 2 + (h % 3);
      for (let s = 1; s <= lang; s++) v.p(x + Math.round((dx * s) / 2), y + Math.round((dy * s) / 2), top + Math.ceil(s / 2), s === lang ? k.c3 : k.c);
    }
};

HAAR.vetkuif = (k) => {
  const { H } = k;
  kortBasis(k, 9);
  // Een vetkuif: vooraan hoog opgezet en naar voren over het voorhoofd gerold.
  k.schil(
    {
      top: (x, y) => {
        const fx = x - H.cx + 0.5;
        const hoog = 1 + ((y - H.hy0) / 11) * 5;
        return Math.max(1, Math.round(hoog * (1 - (fx / 6.5) ** 2 * 0.55)));
      },
      zij: 0,
      rug: 0,
      voor: (_x, _y, z) => (z >= H.hz1 - 1 ? 3 : z >= H.hz1 - 2 ? 1 : 0),
      pony: k.vast(12),
      slaap: k.vast(13),
      nek: k.vast(13),
      boven: (fx) => Math.abs(fx) < 6,
    },
    (x, y, z, d, reg) => ((x + z) % 3 === 0 ? k.c3 : k.kleur(x, y, z, d, reg)),
  );
};

// ── Opvallend ──────────────────────────────────────────────────────────────

HAAR.tandwiel = (k) => {
  const { H, v, skin, mix, c } = k;
  k.basis('fade');
  // Een tandwiel in de opgeschoren zijkant: een ring met tanden, in de huid geschoren.
  const yc = H.cy - 1.5;
  const zc = H.hz0 + 9;
  const lijn = mix(c, skin, 0.85);
  for (const x of [H.hx0, H.hx1 - 1]) {
    for (let y = H.hy0; y < H.hy1; y++)
      for (let z = H.hz0 + 5; z < H.hz1; z++) {
        const r = Math.hypot(y + 0.5 - yc, z + 0.5 - zc);
        const hoek = Math.atan2(z + 0.5 - zc, y + 0.5 - yc);
        const tand = Math.cos(hoek * 6) > 0.35;
        const ring = (r > 2.1 && r < 3.1) || (tand && r >= 3.1 && r < 4.1) || r < 0.8;
        if (!ring) continue;
        const naar = x === H.hx0 ? -1 : 1;
        // Het buitenste blokje van die kolom (haar of huid).
        let xx = x + naar * 3;
        while (xx !== x - naar && !v.g(xx, y, z)) xx -= naar;
        if (v.g(xx, y, z)) v.p(xx, y, z, lijn);
      }
  }
};

/** Pieken: een voet van twee bij twee die naar boven tot één blokje smaller wordt. */
function pieken(k: HairKit, hoogte: (h: number) => number, punt: (s: number, lang: number) => string) {
  const { H, v } = k;
  for (let x = H.hx0 + 1; x < H.hx1 - 1; x += 3)
    for (let y = H.hy0 + 1; y < H.hy1 - 1; y += 3) {
      const fx = x - H.cx + 1;
      const fy = y - H.my + 1;
      if ((fx / 7) ** 2 + (fy / 6) ** 2 > 1) continue;
      const top = topAt(k, x, y);
      if (top < H.hz1 - 1) continue;
      const lang = hoogte(k.h3(x, y, 5));
      for (let s = 1; s <= lang; s++) {
        const breed = s <= lang / 2 ? 2 : 1;
        // Wat naar voren hellen, zoals met gel opgezet.
        const dy = Math.floor(s / 3);
        v.box(x, y + dy, top + s, x + breed, y + dy + breed, top + s + 1, punt(s, lang));
      }
    }
}

HAAR.stekels = (k) => {
  k.schil({ top: 1, zij: 0, rug: 1, pony: k.vast(11), slaap: k.kort, nek: k.vast(4) }, k.kleur);
  pieken(
    k,
    (h) => 3 + (h % 3),
    (s, lang) => (s === lang ? k.c3 : k.c),
  );
};

HAAR.vtkpunten = (k) => {
  k.schil({ top: 1, zij: 0, rug: 1, ruw: true, pony: k.vast(11), slaap: k.kort, nek: k.vast(4) }, k.krul);
  // Korte pieken met gele punten: de kleuren van VTK.
  pieken(
    k,
    (h) => 2 + (h % 3),
    (s, lang) => (s >= lang - 1 ? (s === lang ? VTK_GEEL : '#EDBD22') : k.c),
  );
};

HAAR.afroxl = (k) => {
  k.schil({ top: 8, zij: 6, rug: 6, voor: 2, ruw: true, pony: k.vast(11), slaap: (fy) => (fy >= 10 ? 9 : 3), nek: k.vast(1) }, k.krul);
};

HAAR.onderstroom = (k) => {
  const { H, v } = k;
  // Onder stroom gezet: alles staat recht uit het hoofd, met vonkjes aan de punten.
  k.schil({ top: 1, zij: 1, rug: 1, ruw: true, pony: k.vast(11), slaap: (fy) => (fy >= 9 ? 8 : 5), nek: k.vast(3) }, k.krul);
  const mx = H.mx;
  const my = H.my;
  const mz = H.mz + 1;
  for (let n = 0; n < 34; n++) {
    // Richtingen over de bovenste helft van een bol, bepaald en goed verspreid.
    const a = n * 2.39996;
    const hoogte = 0.15 + 0.85 * ((n + 0.5) / 34);
    const r = Math.sqrt(1 - hoogte * hoogte);
    const dx = Math.cos(a) * r;
    const dy = Math.sin(a) * r * 0.85;
    const dz = hoogte;
    if (dy > 0.55 && dz < 0.6) continue; // niet voor het gezicht
    const lang = 4 + (k.h3(n, 1, 2) % 3);
    let laatste: [number, number, number] | null = null;
    for (let s = 6; s < 9 + lang; s += 0.5) {
      const x = Math.floor(mx + dx * s);
      const y = Math.floor(my + dy * s);
      const z = Math.floor(mz + dz * s);
      if (H.isHoofd(x, y, z)) continue;
      v.p(x, y, z, k.h3(x, y, z) % 4 === 0 ? k.c3 : k.c);
      laatste = [x, y, z];
    }
    if (laatste && n % 3 === 0) v.p(laatste[0] + (dx > 0 ? 1 : -1), laatste[1], laatste[2] + 1, '#FFF2A8');
  }
};

HAAR.regenboog = (k) => {
  const { H } = k;
  const banden = ['#E8453C', '#F08A24', '#F5C93A', '#4FA84A', '#3D7FD1', '#7A4FC2'];
  // Halflang in de kleuren van de regenboog, van boven naar onder.
  herkleur(k, 'halflang', (_x, _y, z, oud) => {
    const band = Math.min(banden.length - 1, Math.max(0, Math.floor(((H.hz1 + 2 - z) / (H.hz1 + 2 - (k.zT1 - 3))) * banden.length)));
    return k.shade(banden[band], licht(k, oud));
  });
};

HAAR.vtksplit = (k) => {
  const { H } = k;
  // Half geel, half navy, met de scheiding in het midden.
  herkleur(k, 'halflang', (x, _y, _z, oud) => k.shade(x + 0.5 < H.cx ? VTK_NAVY : VTK_GEEL, licht(k, oud)));
};

// ── Lang, gevlochten en opgestoken ─────────────────────────────────────────

HAAR.locs = (k) => {
  dichtBasis(k, 1, k.krul);
  hangend(k, k.zT1 + 1, (x, y, z) => ((z + x + y) % 3 === 0 ? k.c2 : k.h3(x, y, z) % 4 === 0 ? k.c3 : k.c));
};

HAAR.locslang = (k) => {
  dichtBasis(k, 1, k.krul);
  hangend(k, k.zT1 - 9, (x, y, z) => ((z + x + y) % 3 === 0 ? k.c2 : k.h3(x, y, z) % 4 === 0 ? k.c3 : k.c));
};

HAAR.boxbraids = (k) => {
  dichtBasis(k, 1, (x, _y, z) => (Math.floor((x - k.H.hx0) / 2) % 2 === 0 && z % 2 ? k.c2 : k.c));
  hangend(k, k.zT1 - 1, vlecht(k), { kraal: GOUD });
};

HAAR.boxbraidslang = (k) => {
  dichtBasis(k, 1, (x, _y, z) => (Math.floor((x - k.H.hx0) / 2) % 2 === 0 && z % 2 ? k.c2 : k.c));
  hangend(k, k.zT1 - 11, vlecht(k), { kraal: GOUD });
};

HAAR.twists = (k) => {
  dichtBasis(k, 1, k.krul);
  // Twists draaien: de schaduw loopt schuin rond elke streng.
  hangend(k, k.zT1 - 3, (x, y, z) => ((z + (x ^ y)) % 2 === 0 ? k.c2 : k.c), { dicht: 2 });
};

HAAR.cornrowvlechten = (k) => {
  const { H } = k;
  HAAR.cornrows(k);
  // Twee lange vlechten van onder de rijen tot op de rug.
  for (const x of [H.cx - 3, H.cx + 1]) {
    for (let z = k.zT1 - 10; z < H.hz0 + 3; z++) k.v.box(x, H.hy0 - 2, z, x + 2, H.hy0, z + 1, vlecht(k)(x + (z % 2), 0, z, 1, 'rug'));
    k.v.box(x, H.hy0 - 2, k.zT1 - 11, x + 2, H.hy0, k.zT1 - 10, GOUD);
  }
};

HAAR.zijvlecht = (k) => {
  const { H, v } = k;
  k.basis('midden');
  // Eén vlecht over de schouder, vooraan op de borst: aan de lage x, de rechterkant van de figuur.
  const x = H.hx0 + 1;
  const start = H.hz0 + 4;
  const eind = k.zT1 - 9;
  for (let z = start; z > eind; z--) {
    // Van naast het hoofd schuin naar voren en naar binnen tot vóór de schouder.
    const t = (start - z) / (start - eind);
    const xx = x - 2 + Math.round(t * 2);
    let y = H.cy + Math.round(t * 2);
    // Voor wat er al staat (de schouder, de trui).
    while (y < v.Y - 2 && (v.g(xx, y + 1, z) || v.g(xx + 1, y + 1, z))) y++;
    const voor = z < k.zT1 ? y + 1 : y;
    v.box(xx, voor, z, xx + 2, voor + 2, z + 1, (z + (xx & 1)) % 3 === 0 ? k.c2 : z % 3 === 1 ? k.c3 : k.c);
  }
  v.box(x - 2 + 2, H.cy + 4, eind - 1, x + 2, H.cy + 6, eind, GOUD);
};

HAAR.halfop = (k) => {
  const { H } = k;
  k.basis('lang');
  // Het bovenste deel opgestoken in een kleine knot achteraan.
  bol(k, H.cx, H.hy0 + 0.5, H.hz1 - 1.5, 2.6, 2.2, 2.4, k.krul);
  k.v.box(H.cx - 2, H.hy0 + 1, H.hz1 - 4, H.cx + 2, H.hy0 + 2, H.hz1 - 3, '#E79AA8');
};

HAAR.manbun = (k) => {
  const { H } = k;
  // Strak naar achteren, met een knotje achteraan bovenop.
  k.schil({ top: 1, zij: 1, rug: 1, voor: (_x, _y, z) => (z >= H.hz1 - 2 ? 1 : 0), pony: k.vast(13), slaap: k.kort, nek: k.vast(4) }, (x, y, z, d, reg) =>
    reg === 'top' && x % 3 === 0 ? k.c2 : k.kleur(x, y, z, d, reg),
  );
  bol(k, H.cx, H.hy0 + 2, H.hz1 + 2.4, 2.8, 2.6, 2.4, (x, y, z) => ((x + y + z) % 3 === 0 ? k.c2 : k.c));
  k.v.box(H.cx - 2, H.hy0, H.hz1, H.cx + 2, H.hy0 + 4, H.hz1 + 1, k.shade(k.c, 0.55));
};

HAAR.staartjes = (k) => {
  const { H, v } = k;
  dichtBasis(k);
  // Twee staartjes laag opzij, met een elastiekje.
  for (const x of [H.hx0 - 3, H.hx1 + 1]) {
    const y = H.cy - 3;
    v.box(x, y, H.hz0 + 7, x + 2, y + 2, H.hz0 + 9, '#E79AA8');
    for (let z = k.zT1 - 2; z < H.hz0 + 7; z++) {
      const b = z < H.hz0 ? 1 : 2;
      const xx = x < H.cx ? x + (2 - b) : x;
      v.box(xx, y, z, xx + b, y + 2, z + 1, (z + xx) % 3 === 0 ? k.c2 : k.c);
    }
  }
};

HAAR.afropuff = (k) => {
  const { H } = k;
  // Strak naar achteren, en bovenop een grote bol.
  k.schil({ top: 0, zij: 0, rug: 0, pony: k.vast(11), slaap: (fy) => (fy >= 4 ? 9 : 4), nek: k.vast(4) }, (x, y) => ((x + y) % 3 === 0 ? k.c2 : k.c));
  bol(k, H.cx, H.cy - 2, H.hz1 + 2.5, 5, 4.5, 4, k.krul);
  k.v.box(H.cx - 4, H.cy - 2, H.hz1 - 1, H.cx + 4, H.cy - 1, H.hz1, VTK_GEEL);
};

HAAR.bantu = (k) => {
  const { H } = k;
  // Dunne scheidingen tussen de vakjes waar elk knotje uit komt.
  k.schil({ top: 0, zij: 0, rug: 0, pony: k.vast(11), slaap: (fy) => (fy >= 4 ? 9 : 4), nek: k.vast(4) }, (x, y, _z, _d, reg) =>
    reg === 'top' && ((x - H.cx + 1) % 5 === 0 || (y - H.hy0) % 5 === 2) ? k.mix(k.c, k.skin, 0.55) : (x + y) % 4 === 0 ? k.c2 : k.c,
  );
  // Vijf knotjes, elk een gedraaid bolletje.
  const spots = [
    [-3.5, 2.5],
    [3.5, 2.5],
    [0, 0],
    [-3.5, -3],
    [3.5, -3],
  ];
  for (const [dx, dy] of spots) {
    const x = H.cx + dx;
    const y = H.my + dy;
    const top = topAt(k, Math.floor(x), Math.floor(y));
    bol(k, x, y, top + 2, 2.3, 2.3, 2, (xx, yy, zz) => ((xx + yy + zz) % 3 === 0 ? k.c2 : (xx + zz) % 4 === 0 ? k.c3 : k.c));
  }
};

HAAR.spacebuns = (k) => {
  const { H } = k;
  dichtBasis(k);
  for (const dx of [-4, 4]) {
    bol(k, H.cx + dx, H.cy - 0.5, H.hz1 + 2.6, 3, 3, 2.8, (x, y, z) => ((x + y + 2 * z) % 4 === 0 ? k.c2 : k.h3(x, y, z) % 5 === 0 ? k.c3 : k.c));
    k.v.box(Math.round(H.cx + dx) - 2, Math.round(H.cy - 0.5) - 2, H.hz1, Math.round(H.cx + dx) + 2, Math.round(H.cy - 0.5) + 2, H.hz1 + 1, '#E79AA8');
  }
};

HAAR.blokknot = (k) => {
  const { H, v } = k;
  dichtBasis(k);
  // Een slordige knot bovenop, met een potlood erdoor.
  bol(k, H.cx, H.cy - 1, H.hz1 + 3.2, 3.6, 3.4, 3.2, (x, y, z) => ((x + 2 * y + z) % 4 === 0 ? k.c2 : k.h3(x, y, z) % 4 === 0 ? k.c3 : k.c));
  // Wat losse plukjes die uit de knot steken.
  for (const [dx, dy, dz] of [
    [3, 1, 2],
    [-3, -1, 3],
    [1, 3, 1],
  ])
    v.p(H.cx + dx, H.cy - 1 + dy, H.hz1 + 3 + dz, k.c3);
  for (let s = 0; s < 12; s++) {
    const x = H.cx - 6 + s;
    const z = H.hz1 + 7 - Math.floor(s / 2);
    const kleur = s === 0 ? '#F2A0A8' : s >= 10 ? (s === 11 ? '#3A3A3A' : '#E8C69A') : '#F2C230';
    v.p(x, H.cy - 1, z, kleur);
  }
};

HAAR.vlechtkroon = (k) => {
  const { H, v } = k;
  dichtBasis(k);
  // Een vlecht als kroon rond het hoofd, net onder de kruin.
  const z0 = H.hz1 - 3;
  const lo = k.shade(k.c, 0.62);
  for (let x = H.hx0 - 2; x <= H.hx1 + 1; x++)
    for (let y = H.hy0 - 2; y <= H.hy1 + 1; y++) {
      const ax = x < H.cx ? H.hx0 - 2 - x : x - H.hx1 - 1;
      const ay = y < H.my ? H.hy0 - 2 - y : y - H.hy1 - 1;
      // Een ring van twee breed, net buiten de schil, met afgeronde hoeken.
      const binnen = Math.max(ax, ay);
      if (binnen < -1 || binnen > 0 || (ax >= -1 && ay >= -1)) continue;
      const zz = y >= H.hy1 ? z0 + 2 : z0;
      for (let z = zz; z < zz + 3; z++) {
        const t = (x + y + z) % 4;
        v.p(x, y, z, t === 0 ? lo : t === 2 ? k.c3 : k.c);
      }
    }
};

HAAR.zijgeschoren = (k) => {
  const { H, v } = k;
  k.basis('halflang');
  // De ene kant (lage x) opgeschoren tot op het hoofd; de rest valt naar de andere kant.
  for (let x = H.hx0 - 4; x < H.cx - 3; x++)
    for (let y = H.hy0 - 4; y < H.hy1 + 4; y++)
      for (let z = k.zT1 - 12; z < H.hz1 + 4; z++) {
        const col = v.g(x, y, z);
        if (!col) continue;
        if (H.isHoofd(x, y, z)) {
          if (col !== k.skin && z >= H.hz0 + 4 && z < H.hz1 - 1) v.p(x, y, z, k.kortgeknipt(x, y, z, 0, 'zij'));
          continue;
        }
        // Enkel haar weghalen: wat buiten het hoofd zit en geen deel van het lijf is.
        if (z >= k.zT1 - 1 || y < H.cy - 3) {
          if (col === k.c || col === k.c2 || col === k.c3 || col === k.shade(k.c, 0.72) || col === k.shade(k.c, 1.28)) v.p(x, y, z, null);
        }
      }
};

HAAR.ellenlang = (k) => {
  const { H, v } = k;
  dichtBasis(k);
  // Eén vlecht tot op de grond, achter de rug, met een strik onderaan.
  const x = H.cx - 1;
  const y = H.hy0 - 2;
  for (let z = k.zb + 3; z < H.hz0 + 6; z++) v.box(x, y, z, x + 2, y + 2, z + 1, vlecht(k)(x + (z % 2), y, z, 1, 'rug'));
  v.box(x - 1, y, k.zb + 3, x + 3, y + 2, k.zb + 5, VTK_GEEL);
  v.box(x, y, k.zb + 1, x + 2, y + 2, k.zb + 3, k.c3);
};
