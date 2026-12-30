/**
 * Het contract tussen de site en de VTK-app (de repo vtk-app).
 *
 * **Dit bestand wordt letterlijk gekopieerd naar `src/api/contract.ts` in de
 * app-repo** (`npm run contract:sync` daar). Daarom staan er enkel types en
 * pure helpers in: geen prisma, geen `server-only`, geen import uit
 * `@/lib/...`, en zelfs geen zod. Dat laatste is
 * geen principe maar rekenwerk: de app heeft geen enkele reden om een
 * validatiebibliotheek mee te slepen voor een contract dat ze enkel leest. De
 * zod-schema's staan daarom in `schemas.ts` ernaast, aan de serverkant.
 *
 * Twee regels die de moeite zijn om te onthouden:
 *
 * 1. **Nooit een Prisma-vorm doorgeven.** Niet alleen omdat `@vtk/db` zijn
 *    client-types niet mag exporteren (zie AGENTS.md), maar omdat een
 *    geïnstalleerde app maanden ouder kan zijn dan de database. Een expliciete
 *    vorm is een belofte; een Prisma-rij is een momentopname van het schema.
 * 2. **De teksten zijn hier al gekozen.** De app stuurt `?locale=nl|en` mee en
 *    krijgt `title`, niet `titleNl` + `titleEn`. Anders zou de app `pick()` uit
 *    `@vtk/i18n` moeten nabouwen en zou elke nieuwe vertaalde kolom een
 *    app-release vragen.
 *
 * Breekt er iets aan een bestaande vorm, dan komt er `/api/app/v2` naast; deze
 * blijft dan staan zolang er toestellen op v1 zitten.
 */

export const APP_API_VERSION = 1;

export type AppLocale = "nl" | "en";

/** Leest `?locale=` uit een URL; alles wat geen geldige taal is wordt Nederlands. */
export function appLocaleFrom(value: string | null | undefined): AppLocale {
  return value === "en" ? "en" : "nl";
}

// -----------------------------------------------------------------------------
// Fouten
// -----------------------------------------------------------------------------

/**
 * Elke fout heeft dezelfde vorm en een stabiele `error`-code, zodat de app op de
 * code kan beslissen in plaats van op de tekst. `message` is Nederlands en mag
 * rechtstreeks getoond worden wanneer de app zelf niets beters weet.
 */
export type AppErrorBody = {
  error: string;
  message?: string;
  /** Enkel bij een validatiefout: per veld wat er scheelt. */
  fields?: Record<string, string[]>;
};

export const APP_ERROR = {
  unauthenticated: "UNAUTHENTICATED",
  forbidden: "FORBIDDEN",
  notFound: "NOT_FOUND",
  invalidRequest: "INVALID_REQUEST",
  serverError: "SERVER_ERROR",
} as const;

// -----------------------------------------------------------------------------
// Wie er kijkt
// -----------------------------------------------------------------------------

export type AppViewerGroup = {
  id: string;
  code: string;
  slug: string;
  name: string;
  /** Praesidiumpost, werkgroep of jaarwerking; de app toont die apart. */
  type: "PRAESIDIUM" | "WERKGROEP" | "JAARWERKING";
  role: string;
};

export type AppViewer = {
  id: string;
  name: string;
  email: string;
  avatarUrl: string | null;
  locale: AppLocale;
  groups: AppViewerGroup[];
  /**
   * De twee poorten die `proxy.ts` op de website afdwingt. De proxy gaat over
   * pagina's en niet over `/api`, dus de app moet ze zelf zien en het
   * bijbehorende webscherm tonen; anders zit een nieuw lid in een app die
   * overal leeg blijft zonder te zeggen waarom.
   */
  needsOnboarding: boolean;
  needsStudyConfirmation: boolean;
};

// -----------------------------------------------------------------------------
// Navigatie
// -----------------------------------------------------------------------------

export type AppNavChild = {
  id: string;
  label: string;
  /** Intern pad zonder taalprefix (`/info/theokot`) of een volledige externe URL. */
  href: string;
  external: boolean;
};

export type AppNavTab = {
  id: string;
  slug: string;
  label: string;
  /** Absolute URL, of `null` wanneer er geen foto ingesteld is. */
  imageUrl: string | null;
  /** Gezet = deze tab is een link naar een andere site (bv. career.vtk.be). */
  externalUrl: string | null;
  children: AppNavChild[];
};

// -----------------------------------------------------------------------------
// Aankondiging
// -----------------------------------------------------------------------------

export type AppAnnouncement = {
  id: string;
  title: string;
  /** Markdown, net als op de site. Rauwe HTML staat uit. */
  body: string;
  ctaLabel: string | null;
  ctaUrl: string | null;
};

// -----------------------------------------------------------------------------
// Bootstrap
// -----------------------------------------------------------------------------

/**
 * Wat de app bij elke start ophaalt. Bewust één aanvraag: op een trage
 * mobiele verbinding is de eerste ronde het enige wat je voelt.
 */
export type AppBootstrap = {
  apiVersion: number;
  locale: AppLocale;
  /** `null` = niet ingelogd. De app werkt dan gewoon, met minder schermen. */
  viewer: AppViewer | null;
  tabs: AppNavTab[];
  announcement: AppAnnouncement | null;
  /**
   * De laagste appversie die deze server nog bedient. Staat de app eronder, dan
   * toont ze een bijwerkscherm in plaats van schermen die stuk kunnen zijn.
   * Semver, vergeleken op major.minor.patch.
   */
  minimumAppVersion: string;
  /**
   * De basis waar de app haar WebView-schermen op opent (login, onboarding,
   * betalen). Dat is dezelfde host als deze aanvraag, dus een cloudflared-tunnel
   * tijdens het testen werkt vanzelf mee.
   */
  webBaseUrl: string;
  /**
   * Welke knoppen deze gebruiker mag zien. `null` voor wie niet ingelogd is; die
   * mag sowieso niets van dit alles.
   */
  abilities: AppAbilities | null;
};

// -----------------------------------------------------------------------------
// Push
// -----------------------------------------------------------------------------

export type AppPushPlatform = "ios" | "android";

export type AppPushRegisterInput = {
  token: string;
  platform: AppPushPlatform;
  /** De versie van de app, puur om later te kunnen zien wie waarop zit. */
  appVersion?: string;
  /**
   * De taal van de app, zodat een bericht in die taal vertrekt (sinds december 2026).
   * Een oudere app stuurt ze niet; dan geldt de taal van de site.
   */
  locale?: AppLocale;
};

/**
 * Een Expo-pushtoken heeft de vorm `ExponentPushToken[...]` of `ExpoPushToken[...]`.
 * De app controleert dit voor ze iets stuurt, de server nog eens voor ze iets
 * bewaart; een token dat er niet zo uitziet gaat sowieso nergens heen.
 */
export const APP_PUSH_TOKEN_PATTERN = /^Expo(nent)?PushToken\[[^\]]+\]$/;

export function isAppPushToken(value: string): boolean {
  return APP_PUSH_TOKEN_PATTERN.test(value.trim());
}

// -----------------------------------------------------------------------------
// Theokot: broodjes bestellen
// -----------------------------------------------------------------------------

/**
 * Waar het bestelvenster van een verkoopdag staat. `UPCOMING` is "opent nog",
 * `CLOSED` is "deadline voorbij"; die twee zien er in de app anders uit, want
 * bij het eerste kan je terugkomen en bij het tweede niet.
 */
export type AppTheokotWindow = "UPCOMING" | "OPEN" | "CLOSED";

export type AppTheokotItem = {
  id: string;
  name: string;
  priceCents: number;
  /** Wat er nu nog van is, met de gereserveerde stukken er al af. */
  remaining: number;
  /**
   * Na de deadline vrijgegeven en nu over te nemen, ook wat je zelf vrijgaf.
   * Enkel betekenisvol wanneer `AppTheokotSession.canTakeOver` waar is.
   */
  released?: number;
  isWeeklySpecial: boolean;
  imageUrl: string | null;
  ingredients: string | null;
};

export type AppTheokotOrderLine = {
  /** Het aanbod-item van die dag; nodig om de bestelling aan te passen of deels vrij te geven. */
  sessionItemId?: string;
  name: string;
  quantity: number;
  unitPriceCents: number;
};

export type AppTheokotOrder = {
  orderId: string;
  status: string;
  totalCents: number;
  canCancel: boolean;
  /**
   * Aanpassen kan zolang annuleren kan: binnen het bestelvenster, niet in de
   * doos van een grocomeet. Zelfde voorwaarden als `updateOrder` op de server.
   */
  canEdit?: boolean;
  /**
   * Na de deadline en voor het einde van de afhaal: wat je annuleert, wordt
   * vrijgegeven voor overname (`releaseOrder`). Blijft het liggen, dan telt het
   * als no-show.
   */
  canRelease?: boolean;
  /** Hoeveel broodjes van deze bestelling vrijgegeven zijn en nog niet overgenomen. */
  releasedCount?: number;
  lines: AppTheokotOrderLine[];
};

export type AppTheokotSession = {
  id: string;
  /** ISO-tijdstippen; de app maakt er zelf leesbare tijden van. */
  date: string;
  pickupStart: string;
  pickupEnd: string;
  orderOpenAt: string;
  orderCloseAt: string;
  window: AppTheokotWindow;
  canOrder: boolean;
  /** Na de deadline, voor het einde van de afhaal: vrijgegeven broodjes overnemen kan. */
  canTakeOver?: boolean;
  weeklySpecialName: string | null;
  items: AppTheokotItem[];
  /** Jouw bestelling voor deze dag, of `null`. Eén per dag. */
  order: AppTheokotOrder | null;
};

export type AppTheokotBan = {
  /** ISO. Tot dan kan je niet bestellen. */
  until: string;
};

export type AppTheokot = {
  sessions: AppTheokotSession[];
  /** Bericht van de Theokot-ploeg, Markdown. Leeg wanneer er niets staat. */
  message: string;
  maxItemsPerOrder: number;
  maxWeeklySpecialPerOrder: number;
  ban: AppTheokotBan | null;
};

export type AppTheokotOrderInput = {
  sessionId: string;
  lines: { sessionItemId: string; quantity: number }[];
};

/** Een bestaande reservatie aanpassen (`PATCH /theokot/order`). Nul broodjes is annuleren. */
export type AppTheokotUpdateInput = {
  orderId: string;
  lines: { sessionItemId: string; quantity: number }[];
};

/**
 * Na de deadline vrijgeven (`POST /theokot/vrijgeven`). Zonder `lines` gaat
 * alles vrij; met `lines` enkel die aantallen, zodat wie één van twee broodjes
 * niet meer wil, het andere houdt.
 */
export type AppTheokotReleaseInput = {
  orderId: string;
  lines?: { sessionItemId: string; quantity: number }[];
};

/** Eén vrijgegeven broodje overnemen (`POST /theokot/overnemen`). */
export type AppTheokotTakeoverInput = { sessionItemId: string };

/**
 * De weigeringen die de app zelf een zin bij maakt. Komt uit
 * `TheokotOrderErrorCode` in `lib/theokot-orders.ts`; die lijst is het origineel.
 * Ook laat annuleren en overnemen (`TAKEOVER_CLOSED`, `RELEASE_NOT_POSSIBLE`,
 * `NOTHING_RELEASED`, `TAKEOVER_UNAVAILABLE`) lopen sinds november 2026 via de
 * app. `INVALID_ORDER` komt van de lijncontrole en draagt de details mee in
 * `fields`.
 */
export type AppTheokotErrorCode =
  | "BANNED"
  | "SESSION_NOT_FOUND"
  | "ORDER_CLOSED"
  | "ALREADY_ORDERED"
  | "ORDER_NOT_FOUND"
  | "NOT_CANCELABLE"
  | "CANCEL_DEADLINE_PASSED"
  | "TAKEOVER_CLOSED"
  | "RELEASE_NOT_POSSIBLE"
  | "NOTHING_RELEASED"
  | "TAKEOVER_UNAVAILABLE"
  | "INVALID_ORDER";

// -----------------------------------------------------------------------------
// Kalender
// -----------------------------------------------------------------------------

export type AppCalendarCategory = {
  slug: string;
  name: string;
  colour: string | null;
  /** Gezet = deze categorie hoort bij een doelgroep (eerstejaars, internationals). */
  audience: string | null;
};

export type AppCalendarEvent = {
  id: string;
  title: string;
  /** ISO. `allDay` bepaalt of de app een uur toont of enkel de dag. */
  start: string;
  end: string;
  allDay: boolean;
  location: string | null;
  imageUrl: string | null;
  /**
   * Hoe `imageUrl` bijgesneden wordt. Afwezig of `null`: rond het midden, zonder
   * zoom (een oudere server, of de standaardfoto van een thema).
   *
   * Optioneel omdat een oudere server het veld niet meestuurt.
   */
  imageCrop?: AppImageCrop | null;
  /**
   * Wie het evenement organiseert, zoals het getoond hoort te worden: de
   * `organiserName` van het evenement wanneer die ingevuld is (een crossover of
   * een evenement van een partner), anders de naam van de beherende groep.
   */
  groupName: string;
  /** De groep die het evenement beheert. Blijft de groep, ook bij een externe organisator. */
  groupSlug: string;
  categories: AppCalendarCategory[];
  /**
   * Heb jij dit aangeduid als "ik ga waarschijnlijk". Altijd `false` voor wie
   * niet ingelogd is. Bewust geen inschrijving: er hangt geen plaats en geen
   * deelnemerslijst aan, enkel jouw eigen lijst en de herinnering van die dag.
   */
  interested: boolean;
  /**
   * Hoeveel mensen aanduidden dat ze komen, of `null` zolang het er te weinig
   * zijn. De drempel zit aan de serverkant (`INTEREST_PUBLIC_THRESHOLD`), dus een
   * laag getal komt hier niet eens aan: onder die grens leest een getal als "hier
   * komt niemand" en houdt het precies de mensen weg die het had moeten
   * overtuigen.
   *
   * Bewust `null` en niet `0` voor "te weinig": een oudere app-versie die dit
   * veld nog niet kent, valt met `null` vanzelf in de "toon niets"-tak, terwijl
   * `0` een echt nulaantal zou suggereren.
   */
  interestedCount: number | null;
  /** Er staan tickets voor te koop; de app kan dan meteen doorsturen. */
  ticketSlug: string | null;
  /**
   * De losse momenten van een evenement dat over meerdere dagen loopt (een
   * loopweek, drie filmavonden), oplopend. Leeg of afwezig: een gewoon evenement
   * van `start` tot `end`. Bij een reeks zijn `start` en `end` de envelop, van
   * het eerste tot het laatste moment; de app zet een reeks op de dag van het
   * eerstvolgende moment, zoals de kalender op de site.
   *
   * Optioneel omdat een oudere server het veld niet meestuurt.
   */
  moments?: AppEventMoment[];
};

/**
 * De uitsnede van een eventfoto, door de redactie gekozen in het beheer. Punten
 * lopen van 0 tot 1 met (0, 0) linksboven, zoals CSS `object-position`.
 *
 * - `focus` is het punt dat in een breed kader in beeld blijft (een kaart in
 *   16/9, een duimnagel): dat van de site.
 * - `hero` is voor de grote foto bovenaan (Home, de eventpagina), een kader van
 *   ongeveer 6/5. De eigen app-uitsnede, en anders die van een telefoon, en
 *   anders `focus` zonder zoom; de server heeft die keuze al gemaakt.
 *
 * `zoom` is een factor op "het kader net gevuld" (1). Kleiner zoomt uit: de foto
 * vult het kader dan niet meer, en de rest wordt een vervaagde kopie. Dat kan
 * enkel met `ratio` (breedte gedeeld door hoogte van de foto); zonder ratio is
 * de zoom 1. Zie `lib/imageFocus.ts` (`cropBox`) op de site.
 */
export type AppImageCrop = {
  focus: AppImagePoint;
  hero: AppImagePoint & { zoom: number; ratio: number | null };
};

export type AppImagePoint = { x: number; y: number };

/** Eén moment uit een reeks. Locatie leeg: die van het evenement. */
export type AppEventMoment = {
  /** ISO. */
  start: string;
  end: string;
  /** Een eigen naam voor dit ene moment ("Nachtloop"), of `null`. */
  label: string | null;
  location: string | null;
  /**
   * De foto voor dit ene moment: zijn eigen affiche, en anders die van het
   * evenement. `imageUrl` op het evenement is die van het eerstvolgende moment;
   * een rij of kaart voor een bepaalde dag hoort deze te tonen. Optioneel: een
   * oudere server en `/kalender/<id>` sturen ze niet.
   */
  imageUrl?: string | null;
  imageCrop?: AppImageCrop | null;
};

/**
 * Eén rij in de aanwezigheidslijst van een alumni-evenement.
 *
 * Enkel wie zelf aanvinkte zichtbaar te willen zijn. `name` is `null` wanneer
 * iemand wel zijn afstudeerjaar of VTK-verleden toont maar niet zijn naam; dat is
 * een geldige keuze en geen ontbrekend gegeven.
 */
export type AppEventAttendee = {
  key: string;
  name: string | null;
  graduationYear: number | null;
  wasInVtk: boolean;
};

export type AppCalendarEventDetail = AppCalendarEvent & {
  /** Markdown, net als op de site. */
  description: string | null;
  /** Externe link bij het evenement, indien ingevuld. */
  url: string | null;
  /**
   * De tekst op de knop naar die link, in de taal van het verzoek. Al opgelost
   * op de server (de redacteur kiest ze per evenement), dus de app toont ze
   * zoals ze binnenkomt. `null` zonder link.
   */
  urlLabel: string | null;
  /** Slug van het inschrijvingsformulier wanneer dat openstaat. */
  formSlug: string | null;
  /**
   * Draagt dit evenement de alumni-doelgroep? Alleen dan bestaat er een publieke
   * aanwezigheidslijst; elders is interesse een private markering.
   */
  isAlumniEvent: boolean;
  /**
   * De publieke aanwezigheidslijst. Leeg bij elk niet-alumni-evenement, en ook
   * bij een alumni-evenement waar niemand zichtbaar wou zijn. Het aantal
   * hieronder telt iedereen, ook wie niet in deze lijst staat.
   */
  attendees: AppEventAttendee[];
};

export type AppCalendar = {
  events: AppCalendarEvent[];
  categories: AppCalendarCategory[];
  /**
   * Of de doelgroepfilter meegespeeld heeft. De app zegt het erbij, zodat
   * iemand die zijn eigen evenement mist, weet waar het aan ligt.
   */
  filteredByAudience: boolean;
  /** Slugs van de categorieën die jij volgt. Leeg voor wie niet ingelogd is. */
  followedCategories: string[];
};

// -----------------------------------------------------------------------------
// Home
// -----------------------------------------------------------------------------

export type AppOpeningHoursEntry = {
  day: string;
  /** De uren zoals de beheerder ze intikte, of "Gesloten"/"Closed". */
  hours: string;
};

export type AppOpeningHours = {
  /** De naam van de dienst zelf ("Theokot"), zonder "Openingsuren" ervoor. */
  name: string;
  entries: AppOpeningHoursEntry[];
  /** De regel van vandaag, of `null` op een dag die niet in het rooster staat. */
  today: AppOpeningHoursEntry | null;
  /** Of het op dit moment open is volgens het rooster. */
  openNow: boolean;
  note: string;
  /**
   * De cursusdienst-uren komen live van cudi.vtk.be. Lukt dat niet, dan staat dit
   * op `true` en toont de app "niet beschikbaar" in plaats van een leeg rooster.
   */
  unavailable: boolean;
};

/**
 * De live geluidsstatus van 't ElixIr. `null` wanneer er nooit gemeten is; dan
 * geldt enkel het uurrooster. `stale` betekent dat de meting te oud is: dan
 * zeggen we niet dat de bar open is, want een verouderde "open" is erger dan
 * geen antwoord.
 */
export type AppBarStatus = {
  isOpen: boolean;
  decibels: number | null;
  lastUpdated: string;
  stale: boolean;
};

export type AppAftermovie = {
  id: string;
  title: string;
  /** Waar de video staat (YouTube, Vimeo). De app opent die in de browser. */
  externalUrl: string;
  posterUrl: string | null;
};

export type AppCareer = {
  title: string;
  body: string;
  ctaLabel: string | null;
  ctaUrl: string | null;
};

export type AppPocPerson = {
  name: string;
  role: string | null;
  avatarUrl: string | null;
};

export type AppPoc = {
  id: string;
  name: string;
  email: string | null;
  people: AppPocPerson[];
};

export type AppPartner = {
  id: string;
  name: string;
  logoUrl: string | null;
  url: string | null;
};

export type AppHome = {
  openingHours: {
    theokot: AppOpeningHours;
    cursusdienst: AppOpeningHours;
    elixir: AppOpeningHours;
  };
  barStatus: AppBarStatus | null;
  upcomingEvents: AppCalendarEvent[];
  aftermovies: AppAftermovie[];
  career: AppCareer | null;
  /**
   * De POC's van jouw studierichtingen. Leeg voor wie niet ingelogd is of geen
   * richting heeft: een lijst van alle POC's is hier niet wat gevraagd wordt.
   */
  pocs: AppPoc[];
  partners: AppPartner[];
};

// -----------------------------------------------------------------------------
// Tickets
// -----------------------------------------------------------------------------

export type AppTicketQuestionType =
  | "SHORT_TEXT"
  | "LONG_TEXT"
  | "SINGLE_CHOICE"
  | "MULTIPLE_CHOICE"
  | "BOOLEAN";

export type AppTicketQuestion = {
  id: string;
  code: string;
  label: string;
  description: string;
  type: AppTicketQuestionType;
  required: boolean;
  /** Enkel bij SINGLE_CHOICE en MULTIPLE_CHOICE. */
  options: string[];
};

/**
 * Eén prijs van een tickettype, zoals een regel in de webshop
 * (`ticketLinesForType`): de ledenprijs en de ereledenprijs staan er enkel voor
 * wie ze kan nemen. Bij het afrekenen wordt `MEMBER` `memberPrice: true` en
 * `HONORARY` `honoraryPrice: true`.
 */
export type AppTicketPrice = {
  kind: "REGULAR" | "MEMBER" | "HONORARY";
  priceCents: number;
  /** Wat er aan deze prijs nog vrij is; leden en niet-leden kunnen een eigen plafond hebben. */
  available: number;
  /** Deze prijs gaat pas op dit moment open voor deze koper; `null` wanneer ze open is. */
  opensAt: string | null;
};

export type AppTicketType = {
  id: string;
  name: string;
  description: string;
  /** De gewone prijs. Een lid betaalt misschien minder: zie `prices`. */
  priceCents: number;
  /** Wat er nu nog vrij is aan de gewone prijs. */
  available: number;
  /**
   * Alle prijzen die deze koper kan nemen, in de volgorde van de webshop
   * (erelid, lid, gewoon). De limieten per bestelling gelden over de prijzen
   * samen; aan `HONORARY` is er hoogstens één ticket per event. Optioneel voor
   * een oudere server; dan is er enkel `priceCents`.
   */
  prices?: AppTicketPrice[];
  minPerOrder: number | null;
  maxPerOrder: number | null;
  /** Vragen die bij dit type horen, plus de vragen voor het hele event. */
  questions: AppTicketQuestion[];
};

export type AppTicketEvent = {
  id: string;
  slug: string;
  title: string;
  location: string | null;
  startsAt: string;
  endsAt: string;
  ownerGroupName: string;
  /** Hoeveel types er te koop staan; genoeg voor de lijst. */
  ticketTypeCount: number;
  /**
   * De laagste prijs voor deze koper, in cent, met de ledenprijs erbij voor een
   * lid. `null` bij geen enkel type.
   */
  fromPriceCents: number | null;
  /**
   * De banner zoals op /tickets: een eigen foto, de themabanner of de affiche
   * van het gekoppelde evenement. Absolute URL, of `null` zonder banner.
   * Optioneel voor een oudere server.
   */
  imageUrl?: string | null;
  /**
   * Er staan enkel ledentickets open en je bent niet ingelogd. De app toont dan
   * een loginknop in plaats van een lege lijst.
   */
  requiresLogin: boolean;
};

export type AppTicketEventDetail = AppTicketEvent & {
  /** Markdown. */
  description: string;
  /**
   * Wat deze koper in één bestelling kan nemen. Hoogstens één in de voorverkoop,
   * voor een erelid met "één ticket per erelid" of op een event met één ticket
   * per account; nul wanneer het account dat ene ticket al heeft.
   */
  maxTicketsPerOrder: number;
  /**
   * Deze ingelogde koper zit nu in de voorverkoop: hij koopt enkel voor
   * zichzelf, op de naam en het adres van zijn account. Toon die velden dan
   * vast ingevuld; de checkout weigert een andere naam met `PRESALE_SELF_ONLY`.
   * Optioneel voor een oudere server.
   */
  presaleSelfOnly?: boolean;
  /**
   * Een erelid op een event met "één ticket per erelid": `used` zegt of het dat
   * ticket al heeft. `null` voor iedereen anders. Optioneel voor een oudere server.
   */
  honoraryOneTicket?: { used: boolean } | null;
  currency: string;
  contactEmail: string | null;
  /** Pad naar de verkoopvoorwaarden op de site. */
  termsUrl: string;
  ticketTypes: AppTicketType[];
  /**
   * De betaalwijzen die aan staan, in de volgorde van de bestelpagina voor deze
   * taal (`paymentMethodChoice`): in het Nederlands Bancontact eerst, in het
   * Engels Mollie. De app kiest de eerste standaard en start de betaling zelf
   * via `POST /api/tickets/orders/<id>/pay`. Optioneel voor een oudere server;
   * zonder kiest de app op de bestelpagina van de site.
   */
  paymentMethods?: AppPaymentMethod[];
};

/** Een betaalwijze, zoals `POST /api/tickets/orders/<id>/pay` ze aanvaardt. */
export type AppPaymentMethod = "mollie" | "bancontact" | "mock";

/** Eén ticket in "mijn tickets". */
export type AppMyTicket = {
  id: string;
  publicId: string;
  status: string;
  attendeeName: string | null;
  typeName: string;
  /**
   * De inhoud van de QR-code. De app tekent die zelf; er komt geen afbeelding
   * over de lijn, want dat is een rondje meer voor iets dat het toestel in een
   * oogwenk zelf tekent.
   */
  credential: string;
  checkedInAt: string | null;
  /** Absolute URL's; `null` wanneer die wallet niet ingesteld is op de server. */
  pdfUrl: string;
  walletAppleUrl: string | null;
  walletGoogleUrl: string | null;
};

export type AppMyOrder = {
  id: string;
  orderNumber: string;
  status: string;
  totalCents: number;
  event: {
    slug: string;
    title: string;
    startsAt: string;
    location: string | null;
    /**
     * De banner van het event, dezelfde als in de shop; `null` zonder. Optioneel
     * voor een oudere server: de app toont dan het ticket zonder banner.
     */
    imageUrl?: string | null;
  };
  tickets: AppMyTicket[];
};

// -----------------------------------------------------------------------------
// Profiel
// -----------------------------------------------------------------------------

export type AppMyShift = {
  id: string;
  name: string;
  location: string;
  start: string;
  end: string;
  /** De post waarvoor de shift telt, of `null`. */
  post: string | null;
  reward: number;
};

export type AppProfile = {
  name: string;
  email: string;
  rNumber: string | null;
  avatarUrl: string | null;
  /** De studierichtingen zoals ze bij de studiebevestiging opgegeven zijn. */
  studyProgrammes: string[];
  groups: AppViewerGroup[];
  /** Shiften waarvoor je ingeschreven staat en die nog moeten komen. */
  upcomingShifts: AppMyShift[];
  /** Shiften die je dit academiejaar gedaan hebt en die nog niet uitbetaald zijn. */
  unpaidShiftsThisYear: number;
  totalShifts: number;
};

// -----------------------------------------------------------------------------
// Inhoud: categorieën en pagina's
// -----------------------------------------------------------------------------

export type AppDownload = {
  id: string;
  label: string;
  url: string;
  sizeBytes: number | null;
  mimeType: string | null;
};

export type AppOutlineItem = {
  /** Anker, gelijk aan wat `headingId()` op de site berekent. */
  id: string;
  text: string;
  level: 2 | 3;
};

export type AppPage = {
  slug: string;
  title: string;
  excerpt: string | null;
  imageUrl: string | null;
  /**
   * De inhoud als Markdown. Oudere pagina's staan als tiptap-JSON in de
   * database; die worden serverside omgezet, zodat de app maar één formaat hoeft
   * te kennen. Rauwe HTML staat uit, net als op de site.
   */
  content: string;
  outline: AppOutlineItem[];
  downloads: AppDownload[];
  /** De categorie waar deze pagina onder hangt, of `null`. */
  category: { slug: string; label: string } | null;
  ctaLabel: string | null;
  ctaUrl: string | null;
};

export type AppCategoryPage = {
  slug: string;
  title: string;
  excerpt: string | null;
  imageUrl: string | null;
};

export type AppCategory = {
  slug: string;
  label: string;
  intro: string | null;
  pages: AppCategoryPage[];
  /** Menu-items die naar een andere site of app wijzen. */
  links: AppNavChild[];
};

// -----------------------------------------------------------------------------
// Zoeken
// -----------------------------------------------------------------------------

export type AppSearchResult = {
  kind: "page" | "event" | "link" | "material" | "album";
  id: string;
  title: string;
  /** Eén regel context: de categorie van een pagina, de datum van een evenement. */
  meta: string | null;
  /** Korte tekst rond de treffer, zonder opmaakmarkeringen. */
  snippet: string;
  /**
   * Waar dit resultaat heen gaat. Een pad op de site, of een volledige URL bij
   * een extern resultaat; `external` zegt welke van de twee.
   */
  href: string;
  external: boolean;
};

export type AppSearch = {
  query: string;
  /** `false` wanneer er te weinig getypt is om mee te zoeken. */
  searched: boolean;
  results: AppSearchResult[];
};

// -----------------------------------------------------------------------------
// Media
// -----------------------------------------------------------------------------

export type AppAlbum = {
  slug: string;
  title: string;
  description: string | null;
  /** ISO, of `null` wanneer het album geen datum draagt. */
  date: string | null;
  photoCount: number;
  coverUrl: string | null;
  /**
   * Dezelfde cover in schermmaat, voor de grote tegel bovenaan een lijst. De
   * thumbnail is 250 px breed en wordt wazig over de volle breedte van een
   * telefoon. Optioneel: een server van voor november 2026 stuurt hem niet.
   */
  coverPreviewUrl?: string | null;
};

export type AppPhoto = {
  id: string;
  /** Schermklare versie; de app toont die en haalt niet het origineel op. */
  url: string;
  thumbUrl: string;
  /**
   * Het origineel, om te bewaren. Bewust een apart veld en niet hetzelfde als
   * `url`: wat je toont mag klein zijn, wat je bewaart hoort de volle resolutie
   * te zijn. Dezelfde URL die de site achter zijn downloadknop hangt.
   */
  downloadUrl: string;
  /** De bestandsnaam zoals ze bedoeld is; de app bewaart ze daaronder. */
  filename: string;
};

export type AppSubAlbum = {
  id: string;
  slug: string;
  title: string;
  photoCount: number;
  photos: AppPhoto[];
};

export type AppAlbumDetail = AppAlbum & {
  photos: AppPhoto[];
  subAlbums?: AppSubAlbum[];
};

export type AppPublication = {
  id: string;
  title: string;
  kind: "bakske" | "ir-reeel";
  /** Bladzijde 1 als JPEG, of `null` voor een editie zonder kaft. */
  coverUrl: string | null;
  /** De PDF. Absolute URL. */
  url: string | null;
  /**
   * Elke bladzijde als JPEG, in volgorde (absolute URL's), voor de lezer in de
   * app. `null` of afwezig zolang de server ze niet gemaakt heeft, en bij een
   * oudere server; dan opent de app de pdf uit `url`.
   */
  pages?: string[] | null;
  /**
   * Enkel het nummer ("Week 6 / Semester 2"), zonder de naam van het blad, die
   * in `title` vooraan staat. Optioneel, zoals `publishedAt`: een oudere server
   * stuurt geen van beide, en dan toont de app `title`.
   */
  issue?: string | null;
  /** ISO-datum. De lijst komt al nieuwste eerst binnen. */
  publishedAt?: string | null;
};

export type AppMedia = {
  albums: AppAlbum[];
  aftermovies: AppAftermovie[];
  publications: AppPublication[];
};

// -----------------------------------------------------------------------------
// Mensen
// -----------------------------------------------------------------------------

export type AppPerson = {
  name: string;
  role: string | null;
  avatarUrl: string | null;
};

export type AppPraesidiumGroup = {
  slug: string;
  name: string;
  description: string | null;
  /** Het adres van de post (`cultuur@vtk.be`), zoals op /praesidium. Optioneel voor een oudere server. */
  email?: string;
  people: AppPerson[];
};

export type AppPraesidium = {
  /** Het getoonde werkingsjaar; `2026` betekent 2026-2027. */
  year: number;
  /** Alle jaren waarvoor er gegevens zijn, nieuwste eerst. */
  years: number[];
  groups: AppPraesidiumGroup[];
};

// -----------------------------------------------------------------------------
// Shiften
// -----------------------------------------------------------------------------

export type AppShift = {
  id: string;
  name: string;
  description: string;
  /** Langere uitleg in Markdown, of `null`. */
  instructions: string | null;
  location: string;
  start: string;
  end: string;
  /** De post waarvoor de shift telt, of `null`. */
  post: string | null;
  reward: number;
  maxParticipants: number;
  takenSpots: number;
  /** Kan deze shift zonder Nederlands? Gaat over de taal, niet over wie welkom is. */
  openToInternationals: boolean;
  /** Sta jij ingeschreven? */
  registered: boolean;
  /**
   * Mag je je nu nog uitschrijven? Binnen 24 uur voor de start niet meer, tenzij
   * je net ingeschreven bent; die twee regels leven op de server en dit veld is
   * hun uitkomst, zodat de app ze niet nabouwt.
   */
  canUnregister: boolean;
  /** Vol, of al begonnen: dan kan je niet meer inschrijven. */
  canRegister: boolean;
  /**
   * Mag je bij deze shift aanduiden dat een student je plaats mag innemen? Enkel
   * voor het praesidium van het werkingsjaar van de shift, en niet op een shift
   * van de cursusdienst (`canBeReplaceable` op de server).
   */
  replaceableOption?: boolean;
  /** Je eigen keuze daarvoor, op een shift waarop je ingeschreven staat. */
  replaceable?: boolean;
  /**
   * Wie er al op staat, in de volgorde waarin ze zich inschreven: enkel de naam,
   * zoals op /shift (`lib/shift/roster.ts`). Een vervangbaar praesidiumlid wiens
   * plaats jij kan innemen, staat er niet bij, net zoals het niet meetelt in
   * `takenSpots`. Ontbreekt bij een server van voor november 2026.
   */
  roster?: AppShiftRosterEntry[];
  /**
   * Bij een bijrijdshift (zoals C&G) waarop je zelf staat: wie er rijdt en op
   * welk nummer (`lib/shift/driver.ts`). `null` of weggelaten = geen
   * bijrijdshift, of niet de jouwe: wie de shift nog niet opnam, krijgt het
   * nummer nooit mee. Ontbreekt bij een server van voor eind november 2026.
   */
  ride?: AppShiftRide | null;
};

/** De rit van een bijrijdshift; `driver` is `null` zolang Logistiek niemand koos. */
export type AppShiftRide = {
  driver: { name: string; phone: string | null } | null;
};

export type AppShiftRosterEntry = {
  name: string;
  /** Dat ben jij. */
  isSelf: boolean;
};

export type AppShifts = {
  /** Waar je voor ingeschreven staat, eerst. */
  mine: AppShift[];
  available: AppShift[];
};

/** Een titel op de ladder van /shift/history (`lib/shift/tiers.ts`). */
export type AppShiftTier = {
  /** Vanaf zoveel shiften in een werkingsjaar. */
  min: number;
  name: string;
};

/**
 * Je werkingsjaar in shiften: hoeveel, welke titel, en wat de volgende is. Dezelfde
 * telling als /shift/history (`buildShiftHistory`): een shift telt zodra ze
 * voorbij is, afgenomen shiften gaan eraf.
 */
export type AppShiftYear = {
  /** "2026-2027". */
  label: string;
  count: number;
  /** Wat die shiften opleverden; nul in een praesidiumjaar. */
  vouchers: number;
  /** Dat werkingsjaar in een praesidiumpost: shiften tellen, maar leveren niets op. */
  praesidium: boolean;
  tier: AppShiftTier | null;
  next: AppShiftTier | null;
  /** Alle titels, van laag naar hoog. */
  tiers: AppShiftTier[];
  /** Vanaf zoveel shiften zit je in de voorverkoop (`PRESALE_SHIFT_THRESHOLD`). */
  presaleAt: number;
  /** Zit nu in een praesidiumpost, en dus al in de voorverkoop. */
  inPraesidiumNow: boolean;
};

/** Waarom een inschrijving geweigerd werd. Codes van `/api/shift/register`. */
export type AppShiftErrorCode = "FULL" | "STARTED" | "OVERLAP" | "NOT_FOUND" | "ALREADY";

// -----------------------------------------------------------------------------
// Peilingen van de RiVers
// -----------------------------------------------------------------------------

/**
 * Eén vraag uit een peiling. `low` en `high` zijn de woorden bij 1 en 5 van een
 * score, of `null`.
 */
export type AppPollQuestion = {
  id: string;
  kind: "YES_NO" | "SCORE" | "OPEN";
  text: string;
  low: string | null;
  high: string | null;
};

/**
 * Een open peiling voor de richting en fase van deze student, met wat die er
 * zelf al op antwoordde. De zinnen komen al vertaald van de server
 * (`lib/pocPolls/copy.ts`), net als op de homepage.
 *
 * **Anoniem**: de server bewaart geen gebruiker bij een antwoord, enkel een
 * sleutel per student per peiling. De app toont geen tussenstand.
 */
export type AppPoll = {
  id: string;
  title: string;
  /** De POC die het vraagt, of "VTK Onderwijs" voor een algemene peiling. */
  askedBy: string;
  openUntil: string;
  lead: string;
  thanks: string;
  anonymous: string;
  /** ISO. */
  closesAt: string;
  answered: boolean;
  questions: AppPollQuestion[];
  /** Per vraag-id het eigen antwoord: 1/0 bij ja-nee, 1-5 bij een score, tekst bij open. */
  answers: Record<string, { value: number | null; text: string | null }>;
};

export type AppPolls = {
  polls: AppPoll[];
  /**
   * Waarom er geen peiling staat voor wie er een zou verwachten: zonder richting
   * in het profiel weet de server niet welke POC jou vraagt.
   */
  missingProgramme: boolean;
};

/**
 * Antwoorden insturen. Per vraag-id een string zoals het formulier op de site
 * ze stuurt: "1"/"0" bij ja-nee, "1".."5" bij een score, de tekst bij open. Een
 * vraag die ontbreekt of leeg is, is overgeslagen. Opnieuw insturen vervangt
 * alles.
 */
export type AppPollAnswerInput = {
  pollId: string;
  answers: Record<string, string>;
};

/** Waarom een antwoord geweigerd werd. Codes van `submitPollAnswers`. */
export type AppPollErrorCode =
  | "POLL_CLOSED"
  | "POLL_NOT_YOURS"
  | "POLL_INVALID"
  | "POLL_TOO_LONG"
  | "POLL_EMPTY";

// -----------------------------------------------------------------------------
// Groepen: werkgroepen, POC's en het bureau
// -----------------------------------------------------------------------------

export type AppGroup = {
  slug: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  people: AppPerson[];
};

export type AppGroups = {
  /** Het getoonde werkingsjaar, of `null` bij een lijst zonder jaren. */
  year: number | null;
  years: number[];
  groups: AppGroup[];
};

// -----------------------------------------------------------------------------
// Piano
// -----------------------------------------------------------------------------

export type AppPianoSlot = {
  /** ISO. Meteen ook de sleutel waarmee je reserveert. */
  startsAt: string;
  endsAt: string;
  /** Vrij, van jou, of van iemand anders. */
  state: "FREE" | "MINE" | "TAKEN";
  /**
   * De naam van wie het slot heeft. Staat er ook bij een bezet slot van iemand
   * anders, net als op de site: zo zie je met wie je kan ruilen.
   */
  takenByName: string | null;
  /** Boekbaar op dit moment: vrij, en binnen het venster dat vooruit mag. */
  bookable: boolean;
  /**
   * Het id van jouw reservatie, enkel bij `state: "MINE"`. Zonder dit veld kan de
   * app een slot wel nemen maar niet meer loslaten.
   */
  reservationId: string | null;
};

export type AppPianoDay = {
  /** `yyyy-mm-dd` in de kalender van Brussel. */
  date: string;
  slots: AppPianoSlot[];
};

export type AppPiano = {
  days: AppPianoDay[];
  /** Uitleg van de beheerder, Markdown. */
  info: string;
  /** Hoeveel slots je per week mag hebben. */
  maxPerWeek: number;
  /** Hoeveel je er deze week al hebt, die nog moeten komen. */
  usedThisWeek: number;
  slotMinutes: number;
};

/** Waarom een reservatie geweigerd werd; gelijk aan `PianoErrorCode`. */
export type AppPianoErrorCode =
  | "NOT_FOUND"
  | "PAST"
  | "BEYOND_HORIZON"
  | "WEEK_LIMIT"
  | "TAKEN";

// -----------------------------------------------------------------------------
// Vandaag: het beginscherm van de app
// -----------------------------------------------------------------------------

/**
 * Eén dienst met haar toestand, al herleid tot wat er op één regel past.
 *
 * De site toont een volledig weekrooster naast elkaar; op een telefoon is de
 * vraag bijna altijd "kan ik er nu heen". Vandaar `openNow` plus één regel
 * `detail` ("tot 14:00", "morgen 12:00"), met het weekrooster erachter voor wie
 * doorklikt. Het rekenwerk gebeurt hier en niet in de app: de openingsuren staan
 * in wandkloktijd van Brussel, en een telefoon staat niet noodzakelijk op die
 * tijdzone.
 */
export type AppServiceStatus = {
  key: "theokot" | "cursusdienst" | "elixir";
  name: string;
  openNow: boolean;
  /** Eén regel: hoe lang het nog open is, of wanneer het weer opengaat. */
  detail: string;
  /**
   * De toestand is live gemeten in plaats van uit het rooster afgeleid. Enkel
   * 't ElixIr heeft dat (de geluidsmeting), en enkel wanneer de meting vers is.
   */
  live: boolean;
  /** De uren konden niet opgehaald worden (cursusdienst komt live van cudi). */
  unavailable: boolean;
  entries: AppOpeningHoursEntry[];
  note: string;
  /**
   * De vensters van vandaag in minuten sinds middernacht in Brussel, voor de
   * tijdlijn. `end` kan voorbij 1440 lopen (over middernacht); `null` is een avond
   * zonder vast sluitingsuur, zoals 't ElixIr. Optioneel voor een oudere server.
   */
  today?: AppHoursWindow[];
};

export type AppHoursWindow = { start: number; end: number | null };

/**
 * Eén ding dat op jou wacht. De app tekent ze als kaarten onder "Voor jou", op
 * volgorde zoals ze binnenkomen; de server sorteert, want die kent de
 * dringendheid.
 */
export type AppTodayTask = {
  kind:
    | "gate"
    | "theokot-pickup"
    | "theokot-order"
    | "ticket"
    | "shift"
    | "piano"
    | "poll"
    // Je staat vandaag aan de deur: een expliciete `SCANNER`-toekenning op een
    // event dat binnenkort begint of al loopt. Een oudere app kent dit niet en
    // tekent dan het standaardicoon; het pad (`/scan/<id>`) bestaat daar ook.
    | "scan";
  title: string;
  detail: string | null;
  /** Een route in de app (`/broodjes`), nooit een URL. */
  path: string;
  actionLabel: string | null;
  /** Dringend genoeg voor de gele rail op de kaart. */
  highlight: boolean;
  /** Het moment waar dit om draait, ISO. `null` wanneer er geen uur bij hoort. */
  at: string | null;
};

export type AppToday = {
  /**
   * De klok van de server. De app toont de datum hiermee en niet met die van het
   * toestel: een telefoon die op de verkeerde dag staat, zou anders beweren dat
   * het Theokot dicht is.
   */
  now: string;
  /** Voornaam, of `null` voor wie niet ingelogd is. */
  greetingName: string | null;
  services: AppServiceStatus[];
  barStatus: AppBarStatus | null;
  tasks: AppTodayTask[];
  /** Openstaande bonnetjes, of `null` voor wie niet ingelogd is. */
  vouchers: number | null;
  upcomingEvents: AppCalendarEvent[];
  announcement: AppAnnouncement | null;
  /** Er staat minstens één evenement klaar waarvoor jij tickets mag scannen. */
  canScanTickets: boolean;
  /** Je mag betalingen met bonnetjes aanvaarden (`shift.rewardRedeem`). */
  canAcceptVouchers: boolean;
};

// -----------------------------------------------------------------------------
// Meldingen
// -----------------------------------------------------------------------------

/**
 * De soorten pushbericht die een lid apart kan uitzetten.
 *
 * `defaultOn` is de stand zonder rij in de databank; enkel afwijkingen worden
 * bewaard. Zo hoeft er bij een nieuw soort bericht niets gemigreerd te worden.
 *
 * Wanneer een bericht gerechtvaardigd is, staat als kringkeuze in
 * `docs/design-decisions.md`. De korte versie: enkel wanneer je iets moet dóén.
 * `calendar.follow` is de bewuste uitzondering, want dat vraagt een lid zelf aan
 * per categorie.
 */
export const APP_NOTIFICATION_TOPICS = [
  { topic: "theokot.open", defaultOn: true },
  { topic: "theokot.pickup", defaultOn: true },
  { topic: "shift.reminder", defaultOn: true },
  { topic: "calendar.follow", defaultOn: true },
  { topic: "calendar.interest", defaultOn: true },
  { topic: "calendar.ticketSales", defaultOn: true },
  // Van een groepsgenoot in Samen blokken, en begrensd (`lib/app-api/studyNudges.ts`).
  { topic: "study.pause", defaultOn: true },
  { topic: "study.cheer", defaultOn: true },
  { topic: "study.nudge", defaultOn: true },
  // Iemand liet iets achter op je eiland (`lib/app-api/studyNotes.ts`).
  { topic: "study.visit", defaultOn: true },
  // Of pauze, aanmoedigen en porren ook uit de praesidiumgroep mogen komen. Standaard aan
  // (sinds 12 december 2026; daarvoor uit, en dan kwam er bijna geen por aan), maar uit te
  // zetten, want daar zit je vanzelf in. Enkel het praesidium krijgt deze te zien. Een bezoek
  // valt er niet onder: dat volgt enkel `study.visit`, ook uit de praesidiumgroep.
  { topic: "study.praesidium", defaultOn: true },
  // Een groepsgenoot wenst je succes voor een examen (`lib/app-api/studyExams.ts`).
  { topic: "study.luck", defaultOn: true },
  // Een uur na je examen: welke vragen weet je nog? (`lib/app-api/studyExamRecall.ts`).
  { topic: "study.recall", defaultOn: true },
  // Een vriend daagt je uit, of speelde jouw uitdaging (`lib/spel/duels.ts`).
  { topic: "spel.duel", defaultOn: true },
  // Iemand vraagt je als vriend, of aanvaardde jouw verzoek (`lib/burgieclan/friends.ts`).
  { topic: "friend.request", defaultOn: true },
] as const;

export type AppNotificationTopic = (typeof APP_NOTIFICATION_TOPICS)[number]["topic"];

export function isAppNotificationTopic(value: string): value is AppNotificationTopic {
  return APP_NOTIFICATION_TOPICS.some((entry) => entry.topic === value);
}

/** De stand zonder opgeslagen voorkeur. */
export function defaultNotificationEnabled(topic: AppNotificationTopic): boolean {
  return APP_NOTIFICATION_TOPICS.find((entry) => entry.topic === topic)?.defaultOn ?? true;
}

export type AppNotificationSettings = {
  topics: { topic: AppNotificationTopic; enabled: boolean }[];
  /** Slugs van de kalendercategorieën die je volgt. */
  followedCategories: string[];
  /** Alle categorieën die je kan volgen, met hun naam in jouw taal. */
  categories: AppCalendarCategory[];
};

// -----------------------------------------------------------------------------
// Bonnetjes: verdiend met shiften, betaald aan een toog
// -----------------------------------------------------------------------------

/**
 * Eén regel in je bonnetjeshistoriek. `earned` komt van een shift die voorbij
 * is, `spent` van een balie die er afboekte. Het saldo is niet de som van deze
 * lijst: uitbetalingen in geld door een beheerder staan er niet in, want die
 * verhogen enkel `rewardPaid`.
 */
export type AppVoucherEntry = {
  id: string;
  kind: "earned" | "spent";
  amount: number;
  label: string;
  at: string;
};

export type AppVouchers = {
  /**
   * Wat je nu kan uitgeven: `reward` min `rewardPaid` over al je shiften. Kan op
   * een half eindigen, want een broodje aan de afhaalbalie kost per half
   * bonnetje.
   */
  balance: number;
  /** Hoeveel je er dit academiejaar bij verdiend hebt. */
  earnedThisYear: number;
  /**
   * Alles wat ooit verdiend werd, en wat daarvan al gebruikt is (opgehaald,
   * betaald of uitbetaald). `earned - used = balance`, ook voor wat `history`
   * niet kent. Ontbreekt bij een server van voor november 2026.
   */
  earned?: number;
  used?: number;
  /** Je shiften van dit werkingsjaar en je titel, zoals bovenaan /shift/history. */
  shiftYear?: AppShiftYear;
  history: AppVoucherEntry[];
  /**
   * De inhoud van de QR die je aan een balie toont. Kortlevend en ondertekend;
   * de app haalt hem opnieuw op wanneer hij verlopen is.
   */
  pass: string;
  passExpiresAt: string;
};

/**
 * Wat de balie ziet nadat ze een pas gescand heeft, vóór er iets afgeboekt is.
 * Twee stappen met opzet: wie afboekt, hoort eerst te zien van wie en hoeveel.
 */
export type AppPassHolder = {
  userId: string;
  name: string;
  rNumber: string | null;
  avatarUrl: string | null;
  /** Openstaand saldo; kan op een half eindigen. Aan de toog gaan enkel hele af. */
  vouchers: number;
  /** De broodjesbestelling van vandaag, of `null`. */
  theokotOrder: {
    orderId: string;
    status: string;
    totalCents: number;
    lines: AppTheokotOrderLine[];
    /** Nog niet opgehaald, en er zijn genoeg bonnetjes voor `voucherCost`. */
    canRedeemVouchers: boolean;
    /**
     * Hoeveel bonnetjes het duurste broodje uit de bestelling kost aan de balie:
     * een half per 60 cent (instelbaar bij Theokot), dus soms een half.
     */
    voucherCost: number;
  } | null;
};

export type AppVoucherRedeemInput = {
  pass: string;
  amount: number;
  /** Waar het gebeurde; komt in het logboek terecht. */
  place?: string;
};

export type AppVoucherRedeemResult = {
  name: string;
  amount: number;
  /** Wat de student daarna nog overhoudt. */
  remaining: number;
};

/** Waarom een afboeking geweigerd werd. */
export type AppVoucherErrorCode =
  | "PASS_INVALID"
  | "PASS_EXPIRED"
  | "NOT_ENOUGH"
  | "CONFLICT"
  | "SELF";

// -----------------------------------------------------------------------------
// Scannen: tickets, uitnodigingen en de fakbar
// -----------------------------------------------------------------------------

/** Een evenement waarvoor jij vandaag tickets mag scannen. */
export type AppScanEvent = {
  id: string;
  title: string;
  startsAt: string;
  location: string | null;
  checkedIn: number;
  total: number;
};

export type AppTicketScanResult = {
  result: "ACCEPTED" | "ALREADY_USED" | "WRONG_EVENT" | "INVALID" | "VOID" | "REFUNDED";
  ticket?: {
    publicId: string;
    attendeeName: string;
    typeName: string;
    checkedInAt: string | null;
  };
  stats: { total: number; checkedIn: number };
};

/** Wat een gescande uitnodigings-QR oplevert: scanrechten op één evenement. */
export type AppScannerInviteResult = {
  eventId: string;
  title: string;
  /** Je had die rechten al; dan is er niets bijgekomen. */
  alreadyHadAccess: boolean;
};

/**
 * Een check-in aan de bar, gescand van de QR naast de kaartlezer in plaats van
 * met een studentenkaart. Zelfde velden als wat het schermpje op de Pi krijgt.
 */
export type AppFakCheckin = {
  counted: boolean;
  name: string;
  total: number;
  points: number;
  double: boolean;
  freeBeer: boolean;
  /** Punten tot de volgende pint; 0 wanneer `freeBeers` uit staat. */
  toNextBeer: number;
  message: string | null;
  /**
   * De naam van de periode die nu loopt (een groot evenement van de fakbar, met
   * een check-in per uur), of null bij de gewone werking. Tijdens een periode is
   * `total` de stand van die periode, los van de jaarstand.
   */
  period: string | null;
  /** False wanneer de lopende periode geen gratis pinten geeft. */
  freeBeers: boolean;
};

/**
 * `BAR_CLOSED` is de belangrijkste: een opgehangen QR kan gefotografeerd worden,
 * dus een scan telt enkel wanneer 't ElixIr op dat moment ook echt open gemeten
 * wordt. Zie `docs/design-decisions.md`. `OUTSIDE_WINDOW`: er loopt een periode
 * en het is buiten haar dagelijkse venster, dus de scan telt niet.
 */
export type AppFakErrorCode = "BAR_CLOSED" | "INVALID_CODE" | "NO_RNUMBER" | "OUTSIDE_WINDOW";

// -----------------------------------------------------------------------------
// Wat de app zelf mag
// -----------------------------------------------------------------------------

/**
 * De knoppen die enkel voor sommige mensen bestaan. De app vraagt dit één keer
 * bij de start en verstopt wat er niet in staat; de server controleert het
 * daarna nog eens bij elke aanroep. Dit is dus geen beveiliging maar netheid:
 * een knop tonen die altijd "geen toegang" zegt, is een bug.
 */
export type AppAbilities = {
  scanTickets: boolean;
  acceptVouchers: boolean;
  theokotPickup: boolean;
  /**
   * Deze server is gekoppeld met Burgieclan, dus het tabblad Planning onder
   * Kalender werkt. Optioneel: een server van vóór de planning stuurt het niet,
   * en dan toont de app het tabblad niet.
   */
  planning?: boolean;
  /**
   * De admin: het dashboard en de onderdelen die deze persoon in het beheer
   * ziet. Enkel voor wie er minstens één onderdeel van mag openen; dat is
   * dezelfde regel als de zijbalk op /admin. Optioneel voor een oudere server.
   */
  admin?: boolean;
  /**
   * Het beheer van de uitleendienst (`logistiek.manage`, dezelfde regel als
   * logistiek.vtk.be/beheer). Optioneel voor een oudere server.
   */
  logisticsAdmin?: boolean;
  /**
   * De transportplanning van Logistiek, met wat elke rit is. Dezelfde laag als
   * op logistiek.vtk.be/vervoer/bezetting: het praesidium, werkgroepen,
   * jaarwerkingen en het team. Een gewone student ziet ze niet.
   */
  transport?: boolean;
  /** Deze server is gekoppeld met cudi, dus de cursusdienst onder Studies werkt. */
  cudi?: boolean;
  /** Deze server is gekoppeld met Burgieclan, dus vakken en documenten onder Studies werken. */
  burgieclan?: boolean;
};

// -----------------------------------------------------------------------------
// Samen blokken: studietijd meten en naast die van je vrienden zetten
// -----------------------------------------------------------------------------

/**
 * De gebouwen, met hoeveel minuten je eraan bouwt. De volgorde is die van de app.
 * De naam, de tekening en het weetje staan in de app; een sleutel die een oudere
 * app niet kent, tekent ze als een werf.
 *
 * Op 18 december 2026 kwamen er 25 bij en ging alles maal 4/3, met de Universiteitshal
 * op 8 uur als langste. Een gebouw van daarvoor houdt zijn oude duur
 * (`STUDY_BUILDINGS_BEFORE_2026_12_18`); een nieuw onthoudt de zijne in `minutes`. Op 20
 * december 2026 kwam Thomas Morus erbij, het kotcomplex aan de Tervuursevest, en op 21
 * december De Nijl, het standbeeld van Fathi van de kebabzaak (eerst 50 minuten, dezelfde dag
 * nog 6 uur). Op 23 december kwamen er zestien uit de binnenstad bij, van de Janseniustoren
 * tot het Provinciehuis, en op 26 december het Theokot (2 uur).
 */
export const STUDY_BUILDINGS = [
  { key: "bos", minutes: 15 },
  { key: "fonske", minutes: 20 },
  { key: "jansenius", minutes: 25 },
  { key: "donatus", minutes: 25 },
  { key: "spui", minutes: 30 },
  { key: "kot", minutes: 35 },
  { key: "anatomie", minutes: 40 },
  { key: "waaiberg", minutes: 45 },
  { key: "wijsbegeerte", minutes: 50 },
  { key: "alma3", minutes: 55 },
  { key: "cba", minutes: 60 },
  { key: "kruidtuin", minutes: 65 },
  { key: "heverlee", minutes: 70 },
  { key: "rdsplein", minutes: 75 },
  { key: "begijnhof", minutes: 80 },
  { key: "totem", minutes: 80 },
  { key: "martelaren", minutes: 85 },
  { key: "atletiek", minutes: 90 },
  { key: "schouwburg", minutes: 95 },
  { key: "molen", minutes: 100 },
  { key: "wijk", minutes: 105 },
  { key: "busstation", minutes: 110 },
  { key: "iers", minutes: 115 },
  { key: "theokot", minutes: 120 },
  { key: "tweebronnen", minutes: 120 },
  { key: "tafelrond", minutes: 130 },
  { key: "cw", minutes: 135 },
  { key: "mtm", minutes: 140 },
  { key: "bouwkunde", minutes: 145 },
  { key: "hal5", minutes: 150 },
  { key: "thomasmorus", minutes: 150 },
  { key: "kwinten", minutes: 155 },
  { key: "station", minutes: 160 },
  { key: "museumm", minutes: 165 },
  { key: "agora", minutes: 170 },
  { key: "stuk", minutes: 175 },
  { key: "quadrivium", minutes: 180 },
  { key: "landbouw", minutes: 185 },
  { key: "lemmens", minutes: 190 },
  { key: "provincie", minutes: 195 },
  { key: "park", minutes: 200 },
  { key: "sportoase", minutes: 200 },
  { key: "jacob", minutes: 205 },
  { key: "devaart", minutes: 210 },
  { key: "fsw", minutes: 210 },
  { key: "vlierbeek", minutes: 215 },
  { key: "esat", minutes: 220 },
  { key: "wtk", minutes: 220 },
  { key: "pauscollege", minutes: 230 },
  { key: "stadskantoor", minutes: 230 },
  { key: "tti", minutes: 240 },
  { key: "devalk", minutes: 250 },
  { key: "groept", minutes: 250 },
  { key: "gevangenis", minutes: 260 },
  { key: "heilighart", minutes: 260 },
  { key: "chemtech", minutes: 270 },
  { key: "michiel", minutes: 280 },
  { key: "ebib", minutes: 290 },
  { key: "geertrui", minutes: 290 },
  { key: "ohl", minutes: 300 },
  { key: "brabanthal", minutes: 310 },
  { key: "gerechtshof", minutes: 320 },
  { key: "erasmushuis", minutes: 330 },
  { key: "keizersberg", minutes: 340 },
  { key: "lerkeveld", minutes: 350 },
  { key: "kbc", minutes: 360 },
  { key: "nijl", minutes: 360 },
  { key: "bioscience", minutes: 380 },
  { key: "pieter", minutes: 400 },
  { key: "maartensdal", minutes: 420 },
  { key: "abinbev", minutes: 440 },
  { key: "hal", minutes: 480 },
] as const;

/**
 * Een gebouw dat niet iedereen ziet (23 december 2026), een easter egg: enkel het huidige
 * praesidium en wie het bestuur aanduidt (Admin › Website › App › Easter eggs). Het staat niet
 * in `STUDY_BUILDINGS`, dus de stopwatch, de prestatie "alle gebouwen" en een app die het niet
 * kent, weten er niets van. Welke voor jou open zijn, staat in `secretBuildings` van het
 * overzicht. Wie het niet mag zien, krijgt op het eiland van een ander `STUDY_SECRET_STAND_IN`.
 * De duur toont de app altijd in minuten: 67 min, en niet 1u 07.
 */
export const STUDY_SECRET_BUILDINGS = [{ key: "triflexkot", minutes: 67 }] as const;

/** Wat een ander in de plaats ziet: even groot, en net iets langer, zodat een werf nooit te vroeg af is. */
export const STUDY_SECRET_STAND_IN = "heverlee";

export type AppStudyBuildingKey = (typeof STUDY_BUILDINGS)[number]["key"] | (typeof STUDY_SECRET_BUILDINGS)[number]["key"];

export function isSecretStudyBuilding(key: string | null | undefined): boolean {
  return STUDY_SECRET_BUILDINGS.some((entry) => entry.key === key);
}

/** De gebouwen waaruit iemand kiest, van kort naar lang, met wat er voor die persoon bij komt. */
export function studyBuildingsFor(secret: readonly string[] | undefined): { key: AppStudyBuildingKey; minutes: number }[] {
  const extra = STUDY_SECRET_BUILDINGS.filter((entry) => secret?.includes(entry.key));
  return extra.length === 0 ? [...STUDY_BUILDINGS] : [...STUDY_BUILDINGS, ...extra].sort((a, b) => a.minutes - b.minutes);
}

/**
 * Deze vier bouwde je in de eerste week met een timer; nu zijn het grote bouwwerken
 * (`STUDY_LANDMARKS`). De Oude Markt volgde in december 2026, op de plaats van Gasthuisberg. De
 * minuten blijven voor wat er toen gebouwd is, en voor een oudere app die ze nog aanbiedt.
 */
const FORMER_BUILDINGS: Record<string, number> = { kasteel: 120, bib: 160, imec: 200, stadhuis: 240, oudemarkt: 120 };

/**
 * De minuten van voor 18 december 2026, voor een gebouw dat toen begon: daar staat
 * `minutes` niet bij, en het mag niet achteraf een ruïne worden omdat het nu langer duurt.
 */
export const STUDY_BUILDINGS_BEFORE_2026_12_18: Record<string, number> = {
  bos: 10, fonske: 15, kot: 25, alma3: 40, cba: 45, kruidtuin: 50, begijnhof: 60, totem: 60,
  molen: 75, wijk: 80, cw: 100, mtm: 105, bouwkunde: 110, station: 120, quadrivium: 135,
  landbouw: 140, park: 150, esat: 165, wtk: 165, tti: 180, gevangenis: 195, michiel: 210,
  ohl: 225, gerechtshof: 240, keizersberg: 255, kbc: 270, pieter: 300, hal: 360,
  kasteel: 90, bib: 120, imec: 150, stadhuis: 180, oudemarkt: 90,
};

export function studyBuildingMinutes(key: string): number | null {
  return (
    STUDY_BUILDINGS.find((entry) => entry.key === key)?.minutes ??
    STUDY_SECRET_BUILDINGS.find((entry) => entry.key === key)?.minutes ??
    FORMER_BUILDINGS[key] ??
    null
  );
}

/**
 * De duur van één gebouw zoals het begon: wat het onthield, anders (een gebouw van voor
 * 18 december 2026) de oude duur, en anders die van nu.
 */
export function builtMinutes(build: { building: string; minutes?: number | null }): number | null {
  return build.minutes ?? STUDY_BUILDINGS_BEFORE_2026_12_18[build.building] ?? studyBuildingMinutes(build.building);
}

/**
 * De grote bouwwerken, met hoeveel uur je eraan studeert. Je kiest er één als doel, en
 * alle tijd vanaf dan telt mee, naast het gewone gebouw van je sessie. Elk kan je één
 * keer bouwen, en ze staan op twee bij twee percelen.
 */
export const STUDY_LANDMARKS = [
  { key: "bib", hours: 50 },
  { key: "imec", hours: 100 },
  { key: "gasthuis", hours: 100 },
  { key: "oudemarkt", hours: 150 },
  { key: "kasteel", hours: 200 },
  { key: "stadhuis", hours: 250 },
] as const;

/**
 * Een groot bouwwerk dat niet meer bestaat, en waar zijn uren naartoe gaan. Gasthuisberg
 * stond hier op 3 december 2026 een paar uur, met zijn uren naar de Oude Markt; diezelfde
 * avond kwam het terug op 100 uur, en wat ervoor gestudeerd was, telt weer voor Gasthuisberg.
 */
export const FORMER_LANDMARKS: Record<string, AppStudyLandmarkKey> = {};

/** De sleutel zoals hij nu heet, of `null` voor iets dat geen groot bouwwerk is. */
export function currentLandmarkKey(key: string | null | undefined): AppStudyLandmarkKey | null {
  if (!key) return null;
  if (key in FORMER_LANDMARKS) return FORMER_LANDMARKS[key];
  return STUDY_LANDMARKS.some((entry) => entry.key === key) ? (key as AppStudyLandmarkKey) : null;
}

export type AppStudyLandmarkKey = (typeof STUDY_LANDMARKS)[number]["key"];

/** Hoever een groot bouwwerk staat. `seconds` stopt bij het doel. */
export type AppStudyLandmark = { key: AppStudyLandmarkKey; seconds: number; completed: boolean };

export function studyLandmarkSeconds(key: string): number | null {
  const entry = STUDY_LANDMARKS.find((landmark) => landmark.key === key);
  return entry ? entry.hours * 60 * 60 : null;
}

/**
 * Bij een stopwatch kies je niets: je krijgt het grootste gebouw waar je tijd voor
 * volstaat. Zijn er meer van dezelfde grootte, dan kiest `seed` (het id van het
 * gebouw) er altijd dezelfde uit, zodat de app en de server hetzelfde tekenen.
 */
/**
 * Het gebouw van een stopwatch na zoveel seconden: het grootste dat je haalde. Wat in
 * `locked` staat, is voor jou nog dicht (`lockedBuildings`) en slaat de stopwatch over.
 */
export function stopwatchBuilding(seconds: number, seed: string, locked: readonly string[] = []): AppStudyBuildingKey {
  const reached = STUDY_BUILDINGS.filter((entry) => entry.minutes * 60 <= seconds && !locked.includes(entry.key));
  if (reached.length === 0) return STUDY_BUILDINGS[0].key;
  const largest = reached[reached.length - 1].minutes;
  const same = reached.filter((entry) => entry.minutes === largest);
  let sum = 0;
  for (let index = 0; index < seed.length; index += 1) sum += seed.charCodeAt(index);
  return same[sum % same.length].key;
}

/** Eén muntje per zoveel minuten met je andere apps op slot. */
export const STUDY_COIN_MINUTES = 5;
/** Na zoveel minuten met slot op een dag komen er geen muntjes meer bij. */
export const STUDY_COIN_DAY_MINUTES = 8 * 60;
/** Tussen deze uren (Brussel) verdien je er ook geen: dan hoor je te slapen. */
export const STUDY_COIN_NIGHT = { fromHour: 1, toHour: 6 } as const;
/** Wat een vrije dag kost. Hoogstens één per week. */
export const STUDY_FREE_DAY_PRICE = 40;
/**
 * Wat het kost om een ruïne van je eiland te laten ruimen (december 2026): een werf die
 * niet af raakte. Je tijd en wat ze opleverde, blijven meetellen. Sinds 29 december 2026 geldt
 * dit enkel voor wie niemand heeft die kan helpen; zie `AppStudyRuin`.
 */
export const STUDY_RUIN_CLEAR_PRICE = 10;
/**
 * Samen puin ruimen (29 december 2026). Een ruïne is een paar karren puin, en elke
 * groepsgenoot of vriend neemt er hoogstens één, voor `STUDY_RUIN_CART_PRICE`. Zoveel dagen
 * lang kan enkel een ander ze ruimen; daarna kan het zelf ook, voor `STUDY_RUIN_LATE_PRICE`.
 */
export const STUDY_RUIN_CART_PRICE = 1;
export const STUDY_RUIN_LATE_PRICE = 100;
export const STUDY_RUIN_HELP_DAYS = 7;
/** Wie de laatste zoveel dagen studeerde, telt als actief. */
export const STUDY_ACTIVE_DAYS = 7;

/**
 * Hoeveel karren puin een ruïne is, voor wie zoveel actieve groepsgenoten en vrienden heeft: 0
 * zonder iemand, 2 met een stuk of vier, en nooit meer dan 5.
 */
export function studyRuinCarts(active: number): number {
  if (active <= 0) return 0;
  if (active <= 2) return 1;
  if (active <= 7) return 2;
  if (active <= 15) return 3;
  return active <= 30 ? 4 : 5;
}

/** Avatars en hun prijs in muntjes. `uil` heeft iedereen. */
export const STUDY_AVATARS = [
  { key: "tandwiel", shelf: "burgie", price: 60 },
  { key: "chip", shelf: "burgie", price: 60 },
  { key: "erlenmeyer", shelf: "burgie", price: 60 },
  { key: "werfkegel", shelf: "burgie", price: 60 },
  { key: "lamp", shelf: "burgie", price: 60 },
  { key: "koffie", shelf: "burgie", price: 60 },
  { key: "rekenmachine", shelf: "burgie", price: 90 },
  { key: "geodriehoek", shelf: "burgie", price: 90 },
  { key: "terminal", shelf: "burgie", price: 90 },
  { key: "broodje", shelf: "burgie", price: 90 },
  { key: "integraal", shelf: "burgie", price: 90 },
  { key: "ingenieur", shelf: "burgie", price: 120 },
  { key: "lashelm", shelf: "burgie", price: 120 },
  { key: "kristal", shelf: "burgie", price: 120 },
  { key: "atoom", shelf: "burgie", price: 150 },
  { key: "brug", shelf: "burgie", price: 150 },
  { key: "windmolen", shelf: "burgie", price: 150 },
  { key: "robotarm", shelf: "burgie", price: 180 },
  { key: "raket", shelf: "burgie", price: 300 },
  { key: "uil", shelf: "dieren", price: 0 },
  { key: "kever", shelf: "dieren", price: 60 },
  { key: "koe", shelf: "dieren", price: 60 },
  { key: "vos", shelf: "dieren", price: 90 },
  { key: "kikker", shelf: "dieren", price: 90 },
  { key: "pinguin", shelf: "dieren", price: 120 },
  { key: "eend", shelf: "dieren", price: 120 },
  { key: "kat", shelf: "dieren", price: 150 },
  { key: "robot", shelf: "dieren", price: 180 },
  { key: "spook", shelf: "dieren", price: 240 },
  { key: "draak", shelf: "dieren", price: 400 },
  // Per studierichting (december 2026), en het DNA erbij.
  { key: "architectuur", shelf: "burgie", price: 90 },
  { key: "biomedisch", shelf: "burgie", price: 90 },
  { key: "bouwkunde", shelf: "burgie", price: 90 },
  { key: "chemie", shelf: "burgie", price: 90 },
  { key: "computer", shelf: "burgie", price: 90 },
  { key: "cyber", shelf: "burgie", price: 90 },
  { key: "humanities", shelf: "burgie", price: 90 },
  { key: "elektro", shelf: "burgie", price: 90 },
  { key: "energie", shelf: "burgie", price: 90 },
  { key: "ai", shelf: "burgie", price: 90 },
  { key: "materialen", shelf: "burgie", price: 90 },
  { key: "mobiliteit", shelf: "burgie", price: 90 },
  { key: "nano", shelf: "burgie", price: 90 },
  { key: "urbanisme", shelf: "burgie", price: 90 },
  { key: "wiskunde", shelf: "burgie", price: 90 },
  { key: "werktuigkunde", shelf: "burgie", price: 90 },
  { key: "dna", shelf: "burgie", price: 120 },
  // Kernenergie en kernfusie (december 2026).
  { key: "kernenergie", shelf: "burgie", price: 120 },
  { key: "fusie", shelf: "burgie", price: 150 },
  // Gevraagd door een student (december 2026): iets om lang voor te sparen.
  { key: "heftruck", shelf: "burgie", price: 240 },
  // Meer dieren (december 2026): een echte wilde eend naast de badeend, als woerd en als vrouwtje.
  { key: "bij", shelf: "dieren", price: 60 },
  { key: "schildpad", shelf: "dieren", price: 90 },
  { key: "woerd", shelf: "dieren", price: 120 },
  { key: "eendvrouw", shelf: "dieren", price: 120 },
  { key: "panda", shelf: "dieren", price: 150 },
  // Meimei, een grijze kat met de pootafdruk op haar buik (15 december 2026), op vraag van een student.
  { key: "meimei", shelf: "dieren", price: 90 },
  // Nog meer (21 december 2026): drie voor Burgie en negen dieren.
  { key: "oscilloscoop", shelf: "burgie", price: 90 },
  { key: "microscoop", shelf: "burgie", price: 120 },
  { key: "zonnepaneel", shelf: "burgie", price: 90 },
  { key: "slak", shelf: "dieren", price: 60 },
  { key: "eekhoorn", shelf: "dieren", price: 90 },
  { key: "konijn", shelf: "dieren", price: 90 },
  { key: "capibara", shelf: "dieren", price: 120 },
  { key: "luiaard", shelf: "dieren", price: 120 },
  { key: "corgi", shelf: "dieren", price: 120 },
  { key: "wasbeer", shelf: "dieren", price: 120 },
  { key: "axolotl", shelf: "dieren", price: 150 },
  { key: "octopus", shelf: "dieren", price: 150 },
  // Zesenveertig nieuwe (30 december 2026), met een eigen plank `varia` voor wat geen dier is en niet van Burgie.
  { key: "weerstand", shelf: "burgie", price: 60 },
  { key: "passer", shelf: "burgie", price: 60 },
  { key: "multimeter", shelf: "burgie", price: 90 },
  { key: "magneet", shelf: "burgie", price: 90 },
  { key: "printer", shelf: "burgie", price: 150 },
  { key: "betonmixer", shelf: "burgie", price: 180 },
  { key: "schaap", shelf: "dieren", price: 60 },
  { key: "krab", shelf: "dieren", price: 60 },
  { key: "goudvis", shelf: "dieren", price: 60 },
  { key: "varken", shelf: "dieren", price: 90 },
  { key: "kuiken", shelf: "dieren", price: 90 },
  { key: "aap", shelf: "dieren", price: 90 },
  { key: "olifant", shelf: "dieren", price: 120 },
  { key: "giraf", shelf: "dieren", price: 120 },
  { key: "koala", shelf: "dieren", price: 120 },
  { key: "walvis", shelf: "dieren", price: 120 },
  { key: "flamingo", shelf: "dieren", price: 120 },
  { key: "ijsbeer", shelf: "dieren", price: 120 },
  { key: "alpaca", shelf: "dieren", price: 120 },
  { key: "duif", shelf: "dieren", price: 120 },
  { key: "leeuw", shelf: "dieren", price: 150 },
  { key: "tijger", shelf: "dieren", price: 150 },
  { key: "haai", shelf: "dieren", price: 150 },
  { key: "rodepanda", shelf: "dieren", price: 150 },
  { key: "otter", shelf: "dieren", price: 150 },
  { key: "dino", shelf: "dieren", price: 240 },
  { key: "friet", shelf: "varia", price: 60 },
  { key: "wafel", shelf: "varia", price: 60 },
  { key: "pizza", shelf: "varia", price: 60 },
  { key: "donut", shelf: "varia", price: 60 },
  { key: "avocado", shelf: "varia", price: 60 },
  { key: "paddenstoel", shelf: "varia", price: 60 },
  { key: "pint", shelf: "varia", price: 90 },
  { key: "cactus", shelf: "varia", price: 90 },
  { key: "cursussen", shelf: "varia", price: 90 },
  { key: "cassette", shelf: "varia", price: 90 },
  { key: "pompoen", shelf: "varia", price: 90 },
  { key: "fiets", shelf: "varia", price: 120 },
  { key: "spelcomputer", shelf: "varia", price: 120 },
  { key: "sneeuwman", shelf: "varia", price: 120 },
  { key: "planeet", shelf: "varia", price: 120 },
  { key: "discobal", shelf: "varia", price: 150 },
  { key: "ninja", shelf: "varia", price: 150 },
  { key: "tovenaar", shelf: "varia", price: 180 },
  { key: "astronaut", shelf: "varia", price: 240 },
  { key: "ufo", shelf: "varia", price: 240 },
  // De andere academische bachelors (31 december 2026), op hun eigen plank.
  { key: "theologie", shelf: "richtingen", price: 90 },
  { key: "wijsbegeerte", shelf: "richtingen", price: 90 },
  { key: "rechten", shelf: "richtingen", price: 90 },
  { key: "criminologie", shelf: "richtingen", price: 90 },
  { key: "handelsingenieur", shelf: "richtingen", price: 90 },
  { key: "economie", shelf: "richtingen", price: 90 },
  { key: "tew", shelf: "richtingen", price: 90 },
  { key: "politiek", shelf: "richtingen", price: 90 },
  { key: "communicatie", shelf: "richtingen", price: 90 },
  { key: "archeologie", shelf: "richtingen", price: 90 },
  { key: "geschiedenis", shelf: "richtingen", price: 90 },
  { key: "kunst", shelf: "richtingen", price: 90 },
  { key: "muziek", shelf: "richtingen", price: 90 },
  { key: "taal", shelf: "richtingen", price: 90 },
  { key: "arabistiek", shelf: "richtingen", price: 90 },
  { key: "chinees", shelf: "richtingen", price: 90 },
  { key: "japans", shelf: "richtingen", price: 90 },
  { key: "psychologie", shelf: "richtingen", price: 90 },
  { key: "pedagogie", shelf: "richtingen", price: 90 },
  { key: "biochemie", shelf: "richtingen", price: 90 },
  { key: "biologie", shelf: "richtingen", price: 90 },
  { key: "fysica", shelf: "richtingen", price: 90 },
  { key: "geo", shelf: "richtingen", price: 90 },
  { key: "pi", shelf: "richtingen", price: 90 },
  { key: "scheikunde", shelf: "richtingen", price: 90 },
  { key: "informatica", shelf: "richtingen", price: 90 },
  { key: "bioingenieur", shelf: "richtingen", price: 90 },
  { key: "industrieel", shelf: "richtingen", price: 90 },
  { key: "geneeskunde", shelf: "richtingen", price: 90 },
  { key: "labmuis", shelf: "richtingen", price: 90 },
  { key: "logopedie", shelf: "richtingen", price: 90 },
  { key: "tandheelkunde", shelf: "richtingen", price: 90 },
  { key: "farmacie", shelf: "richtingen", price: 90 },
  { key: "sport", shelf: "richtingen", price: 90 },
  { key: "kine", shelf: "richtingen", price: 90 },
] as const;

/**
 * Avatars die je in meer dan één stijl draagt (december 2026): de panda ook met bamboe of over de
 * rand. Je draagt er een als `avatar: "panda.bamboe"`; de gewone blijft `panda`. Een oudere app
 * kent zo'n sleutel niet als avatar en toont dan gewoon je foto.
 * Sinds 30 december 2026 koop je elke stijl apart (`avatar:panda.bamboe`), voor
 * `STUDY_AVATAR_VARIANT_PRICE`, en pas wanneer je de gewone hebt. Voordien hoorden ze erbij.
 * Sinds 31 december 2026 heeft elke avatar er, ook wie je enkel verdient.
 */
export const STUDY_AVATAR_VARIANTS: Readonly<Record<string, readonly string[]>> = {
  panda: ["bamboe", "gluurt"],
  eend: ["zonnebril", "piraat", "cowboy"],
  woerd: ["heer", "piloot", "koning"],
  eendvrouw: ["heer", "piloot", "koning"],
  varken: ["spaarpot", "vliegt", "modder"],
  kuiken: ["ei", "feest", "regen"],
  dino: ["afgestudeerd", "kerst", "prof"],
  friet: ["mayo", "stoofvlees"],
  donut: ["choco", "hapje"],
  cactus: ["bloem", "sombrero", "kerst"],
  sneeuwman: ["smelt", "zomer"],
  // Drie stijlen voor alle andere (31 december 2026), ook voor de verdiende.
  tandwiel: ["verliefd", "poetst", "koek"],
  chip: ["zak", "smelt", "stad"],
  erlenmeyer: ["vis", "cocktail", "over"],
  werfkegel: ["ijsje", "kat", "gezin"],
  lamp: ["vuurtoren", "lava", "idee"],
  koffie: ["latte", "bad", "lopen"],
  rekenmachine: ["telraam", "strand", "nul"],
  geodriehoek: ["zeilboot", "piramide", "vlieger"],
  terminal: ["slang", "pinguin", "laden"],
  broodje: ["hap", "friet", "springt"],
  integraal: ["slang", "zeepaard", "zuurstok"],
  ingenieur: ["plan", "drilboor", "spaghetti"],
  lashelm: ["vonken", "ridder", "eclips"],
  kristal: ["ring", "grot", "schatkist"],
  atoom: ["atomium", "kat", "stelsel"],
  brug: ["ophaal", "trol", "file"],
  windmolen: ["oud", "speelgoed", "zee"],
  robotarm: ["grijp", "pannenkoek", "schildert"],
  raket: ["maan", "start", "karton"],
  uil: ["leest", "boom", "post"],
  kever: ["auto", "wereld", "gewichten"],
  koe: ["maan", "bad", "karton"],
  vos: ["duik", "slaapt", "kampvuur"],
  kikker: ["tong", "lelie", "blad"],
  pinguin: ["glijdt", "kleintje", "iglo"],
  kat: ["doos", "bezem", "wol"],
  robot: ["plantje", "stuk", "stofzuiger"],
  spook: ["waslijn", "zaklamp", "hondje"],
  draak: ["goud", "tosti", "ei"],
  architectuur: ["zand", "blauwdruk", "boom"],
  biomedisch: ["pleister", "lopen", "monitor"],
  bouwkunde: ["sloop", "graaf", "lunch"],
  chemie: ["brouwketel", "gif", "vulkaan"],
  computer: ["bsod", "oud", "kat"],
  cyber: ["phishing", "paard", "slot"],
  humanities: ["popup", "vogel", "worm"],
  elektro: ["vogels", "fles", "aal"],
  energie: ["hamster", "leeg", "citroen"],
  ai: ["hand", "schaak", "brein"],
  materialen: ["vallend", "zwaard", "hoefijzer"],
  mobiliteit: ["trein", "eendjes", "bakfiets"],
  nano: ["loep", "bot", "mier"],
  urbanisme: ["schat", "gevels", "rotonde"],
  wiskunde: ["achtbaan", "basket", "bord"],
  werktuigkunde: ["kist", "moer", "krokodil"],
  dna: ["knip", "familie", "dolly"],
  kernenergie: ["toren", "centrale", "splijting"],
  fusie: ["donut", "samen", "zonnetje"],
  heftruck: ["olifant", "taart", "stapel"],
  bij: ["bloem", "honing", "koningin"],
  schildpad: ["zwemt", "skate", "eiland"],
  meimei: ["pootje", "staart", "laptop"],
  oscilloscoop: ["surf", "pong", "kat"],
  microscoop: ["zicht", "eend", "professor"],
  zonnepaneel: ["kat", "wagen", "strand"],
  slak: ["race", "huis", "koek"],
  eekhoorn: ["wangen", "hol", "ski"],
  konijn: ["hoed", "raket", "paashaas"],
  capibara: ["vogels", "krokodil", "spa"],
  luiaard: ["hangt", "hangmat", "wekker"],
  corgi: ["stok", "brood", "kroon"],
  wasbeer: ["vuilbak", "was", "nacht"],
  axolotl: ["emmer", "boba", "helm"],
  octopus: ["druk", "pot", "kraken"],
  weerstand: ["betoging", "teckel", "bbq"],
  passer: ["ballerina", "schaatser", "parijs"],
  multimeter: ["dokter", "liefde", "boem"],
  magneet: ["koelkast", "vissen", "bestek"],
  printer: ["eend", "spaghetti", "printer"],
  betonmixer: ["ijskar", "slak", "was"],
  schaap: ["hek", "geschoren", "breit"],
  krab: ["dj", "zandkasteel", "kapper"],
  goudvis: ["zakje", "haai", "wandeling"],
  aap: ["slinger", "typt", "bekkens"],
  olifant: ["bal", "bad", "muis"],
  giraf: ["kader", "sjaal", "glijbaan"],
  koala: ["slaapt", "paal", "baby"],
  walvis: ["staart", "ballonnen", "bootje"],
  flamingo: ["zwemband", "tuin", "hart"],
  ijsbeer: ["lolly", "schots", "wak"],
  alpaca: ["froufrou", "spuugt", "andes"],
  duif: ["brood", "bende", "post"],
  leeuw: ["muis", "rots", "zonnebloem"],
  tijger: ["ontbijt", "zwemband", "spiegel"],
  haai: ["vin", "pak", "weg"],
  rodepanda: ["groot", "tak", "dumpling"],
  otter: ["hand", "surf", "schelp"],
  wafel: ["hart", "stok", "ijzer"],
  pizza: ["doos", "koerier", "oven"],
  avocado: ["koppel", "toast", "gym"],
  paddenstoel: ["huis", "kikker", "nacht"],
  pint: ["proost", "vat", "toren"],
  cursussen: ["bed", "trap", "berg"],
  cassette: ["walkman", "kat", "plaat"],
  pompoen: ["soep", "koets", "kat"],
  fiets: ["gracht", "eenwieler", "bak"],
  spelcomputer: ["blokken", "kast", "controller"],
  planeet: ["aarde", "lolly", "hoepel"],
  discobal: ["eend", "dans", "kerst"],
  ninja: ["noedels", "boomstam", "maan"],
  tovenaar: ["bol", "kikker", "hoed"],
  astronaut: ["kat", "vlag", "selfie"],
  ufo: ["kop", "eend", "boete"],
  theologie: ["ark", "engel", "monnik"],
  wijsbegeerte: ["brein", "aap", "ei"],
  rechten: ["uil", "justitia", "cel"],
  criminologie: ["foto", "krijt", "speurkat"],
  handelsingenieur: ["pijl", "deal", "zandloper"],
  economie: ["beurs", "boom", "inflatie"],
  tew: ["limonade", "karretje", "pinguin"],
  politiek: ["halfrond", "toespraak", "schaak"],
  communicatie: ["rook", "papegaai", "journaal"],
  archeologie: ["mummie", "fossiel", "avontuur"],
  geschiedenis: ["paard", "viking", "grot"],
  kunst: ["meesterwerk", "banaan", "sterren"],
  muziek: ["kat", "metronoom", "grammofoon"],
  taal: ["worm", "babel", "soep"],
  arabistiek: ["thee", "kameel", "letter"],
  chinees: ["muur", "draak", "dimsum"],
  japans: ["kat", "sushi", "daruma"],
  psychologie: ["divan", "pavlov", "ijsberg"],
  pedagogie: ["beer", "tekening", "hobbelpaard"],
  biochemie: ["gist", "eiwit", "buisjes"],
  biologie: ["terrarium", "evolutie", "amoebe"],
  fysica: ["gat", "kat", "appel"],
  geo: ["drift", "ammoniet", "mol"],
  pi: ["dobbelstenen", "driehoek", "taart"],
  scheikunde: ["bier", "boem", "binding"],
  informatica: ["bug", "404", "badeend"],
  bioingenieur: ["tractor", "tomaat", "mars"],
  industrieel: ["band", "bever", "stoom"],
  geneeskunde: ["pest", "skelet", "ambulance"],
  labmuis: ["doolhof", "geleerde", "virus"],
  logopedie: ["oor", "kikker", "papegaai"],
  tandheelkunde: ["fee", "krokodil", "goud"],
  farmacie: ["vijzel", "pleister", "siroop"],
  sport: ["eend", "schildpad", "klimmuur"],
  kine: ["flamingo", "octopus", "yoga"],
  bibliothecaris: ["ladder", "toren", "kar"],
  chipingenieur: ["loep", "wafel", "stofje"],
  arts: ["rontgen", "operatie", "ambulance"],
  cafebaas: ["tap", "dienblad", "bel"],
  kasteelheer: ["paard", "toren", "feest"],
  burgemeester: ["lint", "fiets", "standbeeld"],
  vleermuis: ["hangt", "graaf", "maan"],
  egel: ["appel", "cactus", "ballon"],
};

/** Wat elke andere stijl van een avatar kost, bovenop de gewone. */
export const STUDY_AVATAR_VARIANT_PRICE = 200;

/**
 * De gewone avatar waar `key` een stijl van is: `panda` voor `panda.bamboe`, de sleutel
 * zelf voor de rest. Een variant die niet bestaat, geeft `null`.
 */
export function studyAvatarBase(key: string): string | null {
  const dot = key.indexOf(".");
  if (dot < 0) return key;
  const base = key.slice(0, dot);
  return STUDY_AVATAR_VARIANTS[base]?.includes(key.slice(dot + 1)) ? base : null;
}

/** Elke stijl van een avatar, de gewone eerst: `["panda", "panda.bamboe", "panda.gluurt"]`. */
export function studyAvatarVariants(base: string): string[] {
  return [base, ...(STUDY_AVATAR_VARIANTS[base] ?? []).map((variant) => `${base}.${variant}`)];
}

/** Thema's voor je eiland: andere bomen, grond en kraan. `gewoon` heeft iedereen. In de volgorde van de winkel: de seizoenen na elkaar. */
export const STUDY_THEMES = [
  { key: "gewoon", price: 0 },
  { key: "herfst", price: 150 },
  { key: "winter", price: 150 },
  { key: "lente", price: 250 },
] as const;

/**
 * Avatars die je niet koopt maar verdient (december 2026). Elk groot bouwwerk dat je
 * afwerkt, geeft er een; de vleermuis en de egel zijn verborgen en komen door hoe je
 * studeert. Eens verdiend, blijf je ze houden.
 */
export const STUDY_EARNED_AVATARS = [
  { key: "bibliothecaris", landmark: "bib" },
  { key: "chipingenieur", landmark: "imec" },
  { key: "arts", landmark: "gasthuis" },
  { key: "cafebaas", landmark: "oudemarkt" },
  { key: "kasteelheer", landmark: "kasteel" },
  { key: "burgemeester", landmark: "stadhuis" },
  /** Zoveel keer begonnen tussen middernacht en vier uur, telkens minstens een kwartier. */
  { key: "vleermuis", hidden: true },
  /** Op een zondag begonnen tussen vier uur en half negen, minstens een kwartier. */
  { key: "egel", hidden: true },
] as const;
export const STUDY_BAT_SITTINGS = 5;
export const STUDY_HEDGEHOG_BEFORE = 8 * 60 + 30;
export type AppStudyEarnedAvatarKey = (typeof STUDY_EARNED_AVATARS)[number]["key"];

export type AppStudyAvatarKey = (typeof STUDY_AVATARS)[number]["key"];
export type AppStudyThemeKey = (typeof STUDY_THEMES)[number]["key"];

// ── Je figuur: jezelf als blokjesfiguur, in de stijl van de stad ─────────────

/**
 * Je figuur: jezelf als blokjesfiguur. Het lichaam en het gezicht kies je vrij en
 * kosten nooit iets. Wat je draagt, staat hier per deel met zijn prijs: 0 heeft
 * iedereen, een getal koop je met bakstenen (`look:<deel>.<naam>`, zoals
 * `look:top.labojas`), en `"praesidium"` is van wie op een post van het praesidium
 * staat of stond, en is niet te koop. `"kring"` is evenmin te koop: dat kreeg één
 * persoon van een andere kring (het lint van zijn kring, december 2026); wie, staat
 * enkel op de site, en de winkel zegt het in `granted`. `"nieuwjaar"` ook niet: dat krijgt wie op
 * 1 januari om middernacht zat te blokken (`STUDY_NEW_YEAR_HAT`). Hoe een stuk eruitziet, staat in de app
 * (`src/avatar/`); wat er bestaat en wat het kost, staat hier. Een naam verandert
 * nooit, want hij staat in bewaarde figuren.
 */
export const STUDY_LOOK_ITEMS = {
  hair: {
    kort: 0,
    buzz: 0,
    fade: 0,
    scheiding: 0,
    midden: 0,
    kuif: 0,
    krullen: 0,
    krullenlang: 0,
    lang: 0,
    pony: 0,
    halflang: 0,
    golvend: 0,
    bob: 0,
    pixie: 0,
    staart: 0,
    knot: 0,
    afro: 0,
    lokken: 0,
    vlechten: 0,
    kaal: 0,
    matje: 90,
    hanenkam: 120,
    // December 2026: meer kapsels, overgenomen uit de eerste versie van de figuur.
    krulkop: 0,
    afrokort: 0,
    twistskort: 0,
    cornrows: 0,
    crewcut: 0,
    strak: 0,
    bloempot: 0,
    achterover: 0,
    locs: 0,
    locslang: 0,
    boxbraids: 0,
    boxbraidslang: 0,
    twists: 0,
    cornrowvlechten: 0,
    zijvlecht: 0,
    halfop: 0,
    staartjes: 0,
    afropuff: 0,
    bantu: 0,
    spacebuns: 40,
    manbun: 40,
    vetkuif: 60,
    blokhaar: 60,
    vlechtkroon: 60,
    blokknot: 60,
    zijgeschoren: 90,
    stekels: 90,
    vtkpunten: 90,
    tandwiel: 90,
    afroxl: 120,
    vtksplit: 120,
    regenboog: 150,
    onderstroom: 150,
    ellenlang: 150,
  },
  hairColor: {
    zwart: 0,
    donkerbruin: 0,
    bruin: 0,
    lichtbruin: 0,
    kastanje: 0,
    ros: 0,
    rossig: 0,
    blond: 0,
    lichtblond: 0,
    asblond: 0,
    grijs: 0,
    wit: 0,
    vtkgeel: 60,
    vtkblauw: 60,
    roze: 60,
    groen: 60,
    paars: 60,
  },
  eyes: { bruin: 0, donker: 0, hazel: 0, groen: 0, blauw: 0, grijs: 0 },
  beard: {
    stoppels: 0,
    snor: 0,
    sik: 0,
    kort: 0,
    vol: 0,
    // December 2026: overgenomen uit de eerste versie van de figuur.
    kinriem: 40,
    stuursnor: 40,
    bakkebaarden: 40,
    langebaard: 40,
    walrus: 40,
    puntbaard: 40,
    blokbaard: 40,
    vikingvlecht: 60,
    tovenaar: 60,
    kerstbaard: 60,
  },
  glasses: {
    rond: 0,
    recht: 0,
    dik: 0,
    kattenoog: 0,
    halverand: 0,
    schildpad: 0,
    veiligheid: 40,
    zon: 60,
    hartjes: 60,
    vr: 150,
    // December 2026: overgenomen uit de eerste versie van de figuur.
    vtkhalfrand: 0,
    dunmetaal: 0,
    oversized: 0,
    randloos: 0,
    vtkzon: 40,
    piloten: 40,
    rondzon: 40,
    kattenoogzon: 40,
    smal: 40,
    spiegel: 40,
    rozebril: 40,
    plakband: 40,
    lees: 40,
    driede: 40,
    ooglapje: 40,
    zwembril: 40,
    koers: 40,
    ski: 60,
    sterren: 60,
    monocle: 60,
    rolluik: 60,
    pixel: 60,
    duikbril: 60,
    slaapmasker: 60,
    aula: 60,
    regenboogbril: 60,
    komkommers: 60,
    vermomming: 60,
    zonnepaneel: 60,
    vtkfeest: 120,
    vizier: 120,
    maskerade: 120,
    slim: 120,
    scoop: 120,
    heelal: 120,
    loep: 120,
    robotoog: 120,
    steampunk: 200,
    nachtkijker: 200,
    diamant: 200,
    laser: 200,
    vtkled: 300,
  },
  top: {
    tshirt_wit: 0,
    tshirt_navy: 0,
    tshirt_grijs: 0,
    tshirt_zwart: 0,
    hemd_wit: 0,
    hemd_blauw: 0,
    blouse: 0,
    tshirt_vtk: 60,
    hoodie: 60,
    hoodie_navy: 60,
    hoodie_geel: 90,
    fleece_groen: 90,
    flanel: 90,
    ruches: 90,
    coltrui: 90,
    hacker: 90,
    hesje: 90,
    loopshirt: 90,
    tapshirt: 90,
    overall: 120,
    labojas: 120,
    kersttrui: 120,
    blazer: 150,
    kostuum: 200,
    pak: 240,
    praesidiumshirt: "praesidium",
    praesidiumtrui: "praesidium",
    // December 2026: overgenomen uit de eerste versie van de figuur.
    tshirt_rood: 0,
    tshirt_vhals: 0,
    tshirt_lang: 0,
    topje: 0,
    tshirt_breton: 40,
    polo: 40,
    tshirt_honkbal: 40,
    hemd_jeans: 40,
    hemd_roze: 40,
    tshirt_zakje: 40,
    tshirt_pi: 40,
    tshirt_integraal: 40,
    tshirt_sinus: 40,
    tshirt_tandwiel: 40,
    tshirt_erlenmeyer: 40,
    tshirt_koffie: 40,
    tshirt_friet: 40,
    tshirt_bliksem: 40,
    tshirt_terminal: 40,
    tshirt_cantus: 60,
    tshirt_skyline: 60,
    tshirt_kever: 60,
    tshirt_eendjes: 60,
    tshirt_kasteel: 60,
    shirt_rugby: 60,
    shirt_voetbal: 60,
    hemd_hawai: 60,
    tshirt_tiedye: 60,
    shirt_operatie: 60,
    shirt_bolletjes: 120,
    tshirt_smoking: 120,
    tshirt_mondriaan: 120,
    tshirt_regenboog: 120,
    tshirt_melkweg: 120,
    tshirt_oscilloscoop: 120,
    shirt_matroos: 120,
    tshirt_skelet: 120,
    tshirt_glasinlood: 200,
    tshirt_warmtebeeld: 200,
    tshirt_hologram: 200,
    tshirt_lichtkrant: 200,
    tshirt_printplaat: 300,
    tshirt_pailletten: 300,
    trui_grijs: 0,
    hoodie_zwart: 0,
    ritshoodie: 0,
    vest: 0,
    trui_navy: 0,
    bodywarmer: 0,
    jeansjas: 0,
    regenjas: 0,
    halverits: 40,
    kabeltrui: 40,
    noorse_trui: 40,
    spencer: 40,
    trainingsvest: 40,
    windjack: 40,
    bomberjack: 40,
    flanel_open: 40,
    badjas: 40,
    ribfluweel: 40,
    teddyjas: 40,
    parka: 40,
    trui_vtk: 60,
    lederjas: 60,
    donsjas: 60,
    judopak: 60,
    poncho: 60,
    koksbuis: 60,
    ritshoodie_vtk: 60,
    skijas: 60,
    gilet: 60,
    toogschort: 60,
    tweed: 60,
    trenchcoat: 120,
    kerstmanjas: 120,
    brandweerjas: 120,
    ruimtepak: 120,
    pluchemantel: 120,
    kersttrui_vtk: 120,
    varsity: 200,
    fanfarejas: 200,
    drakenhoodie: 200,
    harnas: 200,
    prinses: 200,
    prinses_bal: 200,
    prinses_tule: 200,
    exoskelet: 300,
    toga: 300,
  },
  bottom: {
    jeans: 0,
    lichtejeans: 0,
    zwart: 0,
    navy: 0,
    chino: 0,
    beige: 0,
    wijdlicht: 40,
    wijddonker: 40,
    wijdbeige: 40,
    groen: 40,
    wit: 40,
    short: 40,
    rok: 40,
    jogging: 60,
    // December 2026: overgenomen uit de eerste versie van de figuur.
    vtkjogger: 0,
    midirok: 0,
    flarelegging: 40,
    cargo: 40,
    ribfluweel: 40,
    kostuumbroek: 40,
    bermuda: 40,
    fietsbroek: 40,
    urenloop: 40,
    ruwejeans: 40,
    jeansrok: 40,
    kokerrok: 40,
    olifantenpijp: 40,
    culotte: 40,
    regenbroek: 40,
    volantrok: 40,
    tennisrok: 40,
    gescheurd: 60,
    pyjama: 60,
    tuinbroek: 60,
    werkbroek: 60,
    skibroek: 60,
    kilt: 60,
    leer: 60,
    verfbroek: 60,
    camouflage: 60,
    langeonderbroek: 60,
    tutu: 60,
    codebroek: 60,
    printplaat: 120,
    blauwdruk: 120,
    krijtbord: 120,
    narrenbroek: 120,
    overallmiddel: 120,
    galajurk: 120,
    skelet: 120,
    duikpak: 120,
    robotbenen: 200,
    harnas: 200,
    ruimtebroek: 200,
    pailletten: 200,
    melkweg: 300,
    exoskelet: 300,
  },
  shoes: {
    wit: 0,
    zwart: 0,
    bruin: 0,
    groen: 40,
    rood: 40,
    geel: 40,
    canvas: 40,
    streep: 60,
    botten: 60,
    // December 2026: overgenomen uit de eerste versie van de figuur.
    vtksneakers: 0,
    hogecanvas: 0,
    loopschoenen: 0,
    chelsea: 0,
    veterboots: 0,
    ballerinas: 0,
    loafers: 0,
    retro: 40,
    sandalen: 40,
    wandelschoenen: 40,
    pumps: 40,
    net: 40,
    skate: 40,
    teenslippers: 40,
    espadrilles: 40,
    plateau: 40,
    enkellaarsjes: 40,
    hogelaarzen: 40,
    bandschoentjes: 40,
    vtksokken: 40,
    bootschoenen: 40,
    vtkslippers: 40,
    werkschoenen: 60,
    regenlaarzen: 60,
    pantoffels: 60,
    klompen: 60,
    sokkensandalen: 60,
    cowboylaarzen: 60,
    voetbalschoenen: 60,
    sokkengat: 60,
    blotevoeten: 60,
    schaatsen: 60,
    apresski: 60,
    rubberklompen: 60,
    skischoenen: 120,
    konijnen: 120,
    clown: 120,
    harnas: 120,
    goud: 120,
    eendenpoten: 120,
    raket: 120,
    glazen: 120,
    rolschaatsen: 200,
    maanlaarzen: 200,
    zwemvliezen: 200,
    springveren: 200,
    zweef: 300,
    vtklicht: 300,
  },
  head: {
    pet: 60,
    petachter: 60,
    muts: 60,
    zonnebrilop: 40,
    koptelefoon: 90,
    kerstmuts: 80,
    helm: 120,
    lashelm: 150,
    studentenpet: 150,
    haai: 200,
    afstudeerhoed: 300,
    kroon: 500,
    // December 2026: overgenomen uit de eerste versie van de figuur.
    vtkband: 60,
    hoofddoek: 0,
    tulband: 0,
    keppel: 0,
    taqiyah: 0,
    headwrap: 0,
    haarband: 40,
    vissershoedje: 40,
    baret: 40,
    koerspet: 40,
    bandana: 40,
    strik: 40,
    oorwarmers: 40,
    kattenoren: 40,
    konijnenoren: 40,
    fietshelm: 40,
    haarnet: 40,
    vtkhoedje: 60,
    feesthoed: 60,
    hoofdlamp: 60,
    zuidwester: 60,
    koksmuts: 60,
    cowboyhoed: 60,
    bolhoed: 60,
    bloemenkrans: 60,
    kikkermuts: 60,
    gewei: 60,
    propellerpet: 60,
    badeend: 60,
    werfkegel: 120,
    hogehoed: 120,
    vliegenier: 120,
    vikinghelm: 120,
    tovenaarshoed: 120,
    ideelamp: 120,
    regenboog: 200,
    draakkap: 200,
    duikhelm: 200,
    ruimtehelm: 300,
    kraanhelm: 300,
    vuurwerkhoed: "nieuwjaar",
  },
  extras: {
    koffie: 40,
    geodriehoek: 40,
    pakje: 40,
    plattegrond: 40,
    oorringen: 40,
    das: 40,
    cursus: 60,
    erlenmeyer: 60,
    soldeerbout: 60,
    dnamodel: 60,
    windmolen: 60,
    champagne: 60,
    slinger: 60,
    rugzak: 60,
    rekenmachine: 90,
    laptop: 90,
    wafer: 90,
    koker: 90,
    sjaal: 90,
    stethoscoop: 90,
    robotje: 150,
    panda: 150,
    lint: "praesidium",
    // Een easter egg: het lint van een andere kring, voor haar praeses.
    lint_farmaceutica: "kring",
    lint_lbk: "kring",
    lint_industria: "kring",
    lint_apolloon: "kring",
    // December 2026: overgenomen uit de eerste versie van de figuur.
    oor_groot: 0,
    oor_flap: 0,
    oor_elf: 60,
    oor_cyborg: 60,
    oor_draak: 60,
    oor_goudknop: 0,
    oor_zilverknop: 0,
    oor_parel: 0,
    oor_ringetjes: 0,
    oor_zilverring: 0,
    oor_gaatjes: 0,
    oor_hoortoestel: 0,
    oor_implantaat: 0,
    oor_hangers: 40,
    oor_oortjes: 40,
    oor_oordopjes: 40,
    oor_potlood: 40,
    oor_industrial: 40,
    oor_moertjes: 40,
    oor_vtk: 40,
    oor_schotel: 60,
    oor_planeet: 60,
    oog_groot: 0,
    oog_amandel: 0,
    oog_glad: 0,
    oog_overhangend: 0,
    oog_diep: 0,
    oog_opwaarts: 0,
    oog_afhangend: 0,
    oog_knipoog: 40,
    oog_sterren: 40,
    oog_zijblik: 40,
    oog_eyeliner: 40,
    oog_wimpers: 40,
    oog_blij: 40,
    oog_wallen: 40,
    oog_uitgeteld: 40,
    oog_cyborg: 60,
    oog_gloei: 60,
    oog_sterpupil: 60,
    oog_hartjes: 60,
    oog_kat: 60,
    neus_knop: 0,
    neus_breed: 0,
    neus_recht: 0,
    neus_arend: 0,
    neus_wip: 0,
    neus_punt: 0,
    neus_plat: 0,
    neus_scheef: 0,
    neus_smoes: 40,
    neus_ring: 40,
    neus_septum: 40,
    neus_knopje: 40,
    neus_pleister: 40,
    neus_koud: 40,
    neus_zonnecreme: 40,
    neus_inkt: 40,
    neus_clown: 60,
    neus_kat: 60,
    neus_varken: 60,
    neus_eend: 60,
    neus_robot: 60,
    mond_vol: 0,
    mond_dun: 0,
    mond_klein: 0,
    mond_scheef: 0,
    mond_open: 0,
    mond_rood: 0,
    mond_roze: 0,
    mond_bordeaux: 0,
    mond_nude: 0,
    mond_beugel: 40,
    mond_kus: 40,
    mond_verbaasd: 40,
    mond_melksnor: 40,
    mond_glitter: 40,
    mond_zwart: 40,
    mond_potlood: 40,
    mond_kauwgom: 40,
    mond_vampier: 60,
    mond_tong: 60,
    mond_goudtand: 60,
    mond_robot: 60,
    mond_draak: 60,
    wolsjaal: 0,
    strik: 0,
    ketting: 0,
    nekkoptelefoon: 0,
    strepensjaal: 40,
    ruitsjaal: 40,
    lanyard: 40,
    bandana: 40,
    parelketting: 40,
    fototoestel: 40,
    medaille: 40,
    langesjaal: 60,
    breisjaal: 60,
    boa: 60,
    nekkussen: 60,
    kerstlichtjes: 60,
    molensteenkraag: 120,
    ambtsketen: 120,
    cape: 120,
    uil: 120,
    verf_blos: 0,
    verf_vtk: 0,
    verf_moedervlek: 0,
    verf_belgie: 0,
    verf_litteken: 0,
    verf_logo: 40,
    verf_urenloop: 40,
    verf_finish: 40,
    verf_hartjes: 40,
    verf_sterretjes: 40,
    verf_glitter: 40,
    verf_leuven: 40,
    verf_pi: 40,
    verf_integraal: 40,
    verf_printplaat: 60,
    verf_hoogspanning: 60,
    verf_oscilloscoop: 60,
    verf_regenboog: 60,
    verf_vlinder: 60,
    verf_neon: 60,
    verf_supporter: 120,
    verf_sterrenhemel: 120,
    verf_cyborg: 120,
    verf_tijger: 120,
  },
} as const satisfies Record<string, Record<string, AppStudyLookPrice>>;

/** Een getal in bakstenen, of een stuk dat niet te koop is (zie `STUDY_LOOK_ITEMS`). */
export type AppStudyLookPrice = number | "praesidium" | "kring" | "nieuwjaar";

/** Het hoedje van oudejaarsnacht (`head`), voor wie om middernacht blokte; zie `gift` in het overzicht. */
export const STUDY_NEW_YEAR_HAT = "vuurwerkhoed";

export type AppStudyLookPart = keyof typeof STUDY_LOOK_ITEMS;
export const STUDY_LOOK_PARTS = Object.keys(STUDY_LOOK_ITEMS) as AppStudyLookPart[];
/**
 * Stukken van je figuur in meer dan één versie (26 december 2026), zoals `STUDY_AVATAR_VARIANTS`
 * bij de panda en de eenden, maar hier koop je het stuk één keer en kies je zelf welke je draagt. De
 * sleutel is het stuk in de winkel, de waarden zijn de namen van de andere versies in hetzelfde
 * deel. Elke versie staat ook in `STUDY_LOOK_ITEMS`, met dezelfde prijs.
 */
export const STUDY_LOOK_VARIANTS: Readonly<Record<string, readonly string[]>> = {
  "top.prinses": ["prinses_bal", "prinses_tule"],
};

/**
 * Wie het ene heeft, heeft ook het andere: dezelfde pet, achterstevoren, en elke versie van een
 * stuk uit `STUDY_LOOK_VARIANTS`. Zo betaal je niet twee keer voor wat je enkel anders opzet.
 */
export const STUDY_LOOK_SAME: Partial<Record<string, string>> = {
  "head.petachter": "head.pet",
  ...Object.fromEntries(
    Object.entries(STUDY_LOOK_VARIANTS).flatMap(([base, names]) =>
      names.map((name) => [`${base.slice(0, base.indexOf("."))}.${name}`, base]),
    ),
  ),
};

/** Elke versie van een stuk, die uit de winkel eerst: `["prinses", "prinses_bal", "prinses_tule"]`. */
export function studyLookVariants(part: AppStudyLookPart, base: string): string[] {
  return [base, ...(STUDY_LOOK_VARIANTS[`${part}.${base}`] ?? [])];
}

/** Het stuk in de winkel waar `name` een versie van is: `prinses` voor `prinses_bal`, de naam zelf voor de rest. */
export function studyLookBase(part: AppStudyLookPart, name: string): string {
  const same = STUDY_LOOK_SAME[`${part}.${name}`];
  return same && STUDY_LOOK_VARIANTS[same]?.includes(name) ? same.slice(part.length + 1) : name;
}

export const STUDY_LOOK_BODIES = ["man", "vrouw", "neutraal"] as const;
export type AppStudyLookBody = (typeof STUDY_LOOK_BODIES)[number];
/**
 * Hoeveel extra's je tegelijk draagt; welke samen kunnen (één per plaats), zegt de app. Sinds
 * december 2026 zijn er dertien plaatsen (handen, hals, rug, ogen, oren, neus, mond, ...).
 */
export const STUDY_LOOK_MAX_EXTRAS = 16;

export type AppStudyLook = {
  body: AppStudyLookBody;
  /** 0 is klein, 3 is groot. */
  height: number;
  /** Je postuur: 0 is tenger, 3 is fors. */
  build: number;
  /** 0 is gewoon, 2 is gespierd. */
  muscles: number;
  /** Een van de tien huidskleuren, van licht (0) tot donker (9). */
  skin: number;
  /** Wenkbrauwen, neus, mond en kaak: 0 tot 2. Sproeten: 0 (geen) tot 2 (veel). */
  brows: number;
  nose: number;
  mouth: number;
  jaw: number;
  freckles: number;
  eyes: string;
  hair: string;
  hairColor: string;
  beard: string | null;
  glasses: string | null;
  top: string;
  bottom: string;
  shoes: string;
  head: string | null;
  extras: string[];
};

/** Wie nog geen figuur bewaarde, begint hier. Alles erin is gratis. */
export const STUDY_LOOK_DEFAULT: AppStudyLook = {
  body: "man",
  height: 1,
  build: 1,
  muscles: 0,
  skin: 1,
  brows: 1,
  nose: 1,
  mouth: 1,
  jaw: 1,
  freckles: 0,
  eyes: "bruin",
  hair: "kort",
  hairColor: "bruin",
  beard: null,
  glasses: null,
  top: "tshirt_wit",
  bottom: "jeans",
  shoes: "wit",
  head: null,
  extras: [],
};

/**
 * `avatar` met deze waarde: je figuur in plaats van je profielfoto. Een oudere app
 * kent hem niet als avatar en toont dan gewoon je foto.
 */
export const STUDY_AVATAR_FIGURE = "figuur";

/**
 * `avatar` met deze waarde: een van je eigen tekeningen (december 2026). Je hebt er
 * `STUDY_DRAWING_SLOTS` plaatsen voor. Tekenen en bewaren kan altijd, ook terwijl je
 * spaart; een ervan als avatar dragen kan pas met het tekenblad, dat je één keer koopt
 * (`avatar:tekening`, `STUDY_DRAWING_PRICE`). Een oudere app kent hem niet als avatar en
 * toont dan gewoon je foto.
 */
export const STUDY_AVATAR_DRAWN = "tekening";
/** Zoveel tekeningen bewaar je naast elkaar. */
export const STUDY_DRAWING_SLOTS = 3;
export const STUDY_DRAWING_PRICE = 500;
/** Even groot als de andere avatars: 20 bij 20 pixels. */
export const STUDY_DRAWING_SIZE = 20;
/**
 * De kleuren van het tekenblad, uit de avatars zelf: navy, grijzen, de pastelvlakken
 * erachter, VTK-geel, de felle kleuren en drie huidtinten. Een tekening is een string van
 * `STUDY_DRAWING_SIZE`² tekens, rij per rij van boven naar onder, elk teken de plaats van
 * zijn kleur in deze lijst als cijfer in base 36 (`0` = navy, `a` = VTK-geel).
 */
export const STUDY_DRAWING_PALETTE = [
  "#0E1A36",
  "#2B3B62",
  "#4A5468",
  "#AEB7C6",
  "#FFFFFF",
  "#C9D8F5",
  "#CBEBD3",
  "#FFE9A8",
  "#E7DAF6",
  "#F5CFC9",
  "#FFD23F",
  "#F08A2C",
  "#D5453A",
  "#46A86B",
  "#4D8FCB",
  "#8CC6F0",
  "#6246A3",
  "#E58FB0",
  "#FFD9C2",
  "#E9C9A0",
  "#A86B43",
  "#5C3A21",
] as const;
/** Een leeg blad: het lichtblauwe vlak achter de meeste avatars. */
export const STUDY_DRAWING_EMPTY = "5".repeat(STUDY_DRAWING_SIZE * STUDY_DRAWING_SIZE);

/** Of een tekening kan: precies `STUDY_DRAWING_SIZE`² tekens, elk een kleur van het blad. */
export function isStudyDrawing(value: unknown): value is string {
  if (typeof value !== "string" || value.length !== STUDY_DRAWING_SIZE * STUDY_DRAWING_SIZE) return false;
  for (let index = 0; index < value.length; index += 1) {
    const color = parseInt(value[index], 36);
    if (!(color >= 0 && color < STUDY_DRAWING_PALETTE.length) || value[index] !== color.toString(36)) return false;
  }
  return true;
}

/** `top.labojas`: het deel en de naam, zoals het in de winkel staat (met `look:` ervoor). */
export function studyLookKey(part: AppStudyLookPart, name: string): string {
  return `${part}.${name}`;
}

/** Het deel en de naam van een sleutel, of `null` voor iets dat niet bestaat. */
export function parseStudyLookKey(key: string): { part: AppStudyLookPart; name: string } | null {
  const dot = key.indexOf(".");
  if (dot < 0) return null;
  const part = key.slice(0, dot);
  const name = key.slice(dot + 1);
  if (!Object.prototype.hasOwnProperty.call(STUDY_LOOK_ITEMS, part)) return null;
  const items = STUDY_LOOK_ITEMS[part as AppStudyLookPart] as Record<string, AppStudyLookPrice>;
  return Object.prototype.hasOwnProperty.call(items, name) ? { part: part as AppStudyLookPart, name } : null;
}

/** Wat een stuk kost, `"praesidium"`, `"kring"` of `"nieuwjaar"` als het niet te koop is, of `null` wanneer het niet bestaat. */
export function studyLookPrice(key: string): AppStudyLookPrice | null {
  const parsed = parseStudyLookKey(key);
  if (!parsed) return null;
  return (STUDY_LOOK_ITEMS[parsed.part] as Record<string, AppStudyLookPrice>)[parsed.name];
}

/** De stukken van een figuur die iets kosten of exclusief zijn, als sleutel (`top.labojas`). */
export function studyLookPaidKeys(look: AppStudyLook): string[] {
  const keys = [
    studyLookKey("hair", look.hair),
    studyLookKey("hairColor", look.hairColor),
    studyLookKey("eyes", look.eyes),
    studyLookKey("top", look.top),
    studyLookKey("bottom", look.bottom),
    studyLookKey("shoes", look.shoes),
    ...(look.beard ? [studyLookKey("beard", look.beard)] : []),
    ...(look.glasses ? [studyLookKey("glasses", look.glasses)] : []),
    ...(look.head ? [studyLookKey("head", look.head)] : []),
    ...look.extras.map((extra) => studyLookKey("extras", extra)),
  ];
  return keys.filter((key) => studyLookPrice(key) !== 0);
}

export type AppStudyMode = "timer" | "stopwatch" | "pomodoro";

/** De pomodoro's die je kan kiezen, in minuten. */
export const STUDY_POMODOROS = [
  { focus: 25, rest: 5 },
  { focus: 50, rest: 10 },
] as const;

/** Wat je in deze sessie wil afwerken; hoogstens drie. */
export const STUDY_MAX_TASKS = 3;

/**
 * Zoveel netto studietijd telt één keer hoogstens; daar stopt de teller echt. Tot 23 december
 * 2026 was dat acht uur, en een lid dat de hele dag dezelfde teller liet lopen, met pauzes
 * ertussen, zag hem daar zonder uitleg stoppen. Helemaal zonder grens kan niet: een vergeten
 * tabblad van Burgieclan stuurt de hele nacht levenstekens.
 */
export const STUDY_MAX_SECONDS = 12 * 60 * 60;
export type AppStudyTask = { text: string; done: boolean };

/** Het gebouw waar de lopende sessie aan werkt. */
export type AppStudyActiveBuild = {
  id: string;
  mode: AppStudyMode;
  /** Bij een stopwatch het gebouw dat je tot nu toe haalde. */
  building: string;
  startedAt: string;
  /** Netto seconden aan dit gebouw, ook van voor het slot aan- of afging. */
  seconds: number;
  /** Wanneer het af is; `null` bij een stopwatch. Daarna telt de tijd gewoon verder. */
  targetSeconds: number | null;
  tasks: AppStudyTask[];
  /**
   * Enkel bij een pomodoro. `position` is hoever je nu in de cyclus zit: modulo
   * `focusSeconds + restSeconds`, en vanaf `focusSeconds` is het pauze. De tijd
   * staat dan vanzelf stil en loopt vanzelf weer door.
   *
   * Met `manual` (20 december 2026, intake #43) neem je de pauze zelf: er is geen cyclus,
   * de tijd telt door zoals bij een timer, en `position` is hoelang de lopende ronde al
   * duurt, ook voorbij `focusSeconds`. Je pauze is de gewone pauzeknop, en hervatten begint
   * een nieuwe ronde. Ontbreekt bij een oudere server.
   */
  pomodoro: { focusSeconds: number; restSeconds: number; position: number; manual?: boolean } | null;
};

/**
 * Een gebouw dat af is, of een werf die bleef staan. Een werf maak je nooit meer af
 * (`completed: false` staat altijd al vast), dus op het eiland is ze een ruïne die je
 * kan laten ruimen (`STUDY_RUIN_CLEAR_PRICE`). Een geruimde komt hier niet meer in.
 */
export type AppStudyBuild = {
  id: string;
  building: string;
  startedAt: string;
  seconds: number;
  completed: boolean;
  subject: string | null;
  coins: number;
  /** Enkel bij een ruïne op je eiland (29 december 2026): wie er helpt ruimen, en wat jij kan. */
  ruin?: AppStudyRuin;
};

/** Wie iets tekende, achterliet of een kar puin nam. Zie `AppStudyNote.from`. */
export type AppStudyVisitor = {
  userId: string;
  name: string;
  fullName?: string | null;
  avatar: string | null;
  avatarUrl: string | null;
};

/**
 * Een ruïne die je samen ruimt (29 december 2026). `carts` is hoeveel karren het in totaal zijn,
 * volgens hoeveel actieve mensen de eigenaar in zijn groepen en bij zijn vrienden heeft
 * (`studyRuinCarts`); ze ligt vast zodra de eerste een kar neemt. 0: er is niemand.
 */
export type AppStudyRuin = {
  carts: number;
  /** Een per kar, de eerste eerst. */
  helpers: AppStudyVisitor[];
  /** Op bezoek: je kan nu een kar nemen. Op je eigen eiland altijd `false`. */
  canHelp: boolean;
  /**
   * Op je eigen eiland: vanaf wanneer je ze zelf kan laten ruimen, en voor hoeveel bakstenen.
   * `null` op bezoek.
   */
  self: { from: string; price: number } | null;
};

/** Wat een sessie opleverde aan muntjes, regel per regel. */
export type AppStudyReward = {
  /** Voor de tijd met je apps op slot. */
  time: number;
  /** Omdat je de timer of de pomodoro uitzat. */
  finished: number;
  /** Omdat je hiermee je dagdoel haalde, op een reeks van minstens twee dagen. */
  streak: number;
  total: number;
  /** De rem: je zat over het maximum van de dag, of midden in de nacht. */
  capped: boolean;
};

/** `GET /studeren/stad?periode=&terug=`: je eiland over een dag, week, maand of jaar. */
export type AppStudyCityPeriod = "dag" | "week" | "maand" | "jaar";
export type AppStudyCity = {
  period: AppStudyCityPeriod;
  /** 0 = de lopende periode, 1 = de vorige, ... */
  back: number;
  /** `yyyy-mm-dd`, allebei inbegrepen. Een jaar is een academiejaar. */
  from: string;
  to: string;
  seconds: number;
  /**
   * In de volgorde waarin ze op het eiland staan: het oudste in het midden, tenzij het lid
   * ze verplaatste (`PATCH /studeren/gebouwen/:id`). Zoek het laatste gebouw op `startedAt`.
   */
  builds: AppStudyBuild[];
  /** Tijd per vak, meeste eerst. `name` is null voor tijd zonder vak. */
  subjects: { name: string | null; seconds: number }[];
  /** Er is nog iets ouders om naar terug te bladeren. */
  hasOlder: boolean;
  /** De grote bouwwerken waar al tijd in zit, zoals ze op het einde van deze periode stonden. */
  landmarks?: AppStudyLandmark[];
  /** Wie er vandaag rondloopt; enkel in de lopende periode. `found`: vandaag al gevonden. */
  visitors?: { key: AppStudyVisitorKey; found: boolean }[];
  /** Wat groepsgenoten nu op je eiland achterlieten; enkel in de lopende periode. */
  notes?: AppStudyNote[];
  /**
   * De parade (december 2026): een groot bouwwerk dat de laatste 24 uur af raakte, met je
   * avatars en de bezoekers die je ooit vond, die tot `until` rond dat plein lopen. Enkel in
   * de lopende periode; `null` of afwezig is geen parade.
   */
  parade?: { landmark: AppStudyLandmarkKey; until: string; avatars: string[]; visitors: AppStudyVisitorKey[] } | null;
};

/** Zolang loopt de parade na het afwerken van een groot bouwwerk. */
export const STUDY_PARADE_HOURS = 24;

/**
 * Wie er af en toe over je eiland wandelt. Elke dag lopen er een paar rond; wie je
 * aantikt, levert die dag muntjes op, de eerste keer het meest.
 */
export const STUDY_VISITORS = [
  "rector",
  "merckx",
  "selahsue",
  "erasmus",
  "vesalius",
  "lemaitre",
  "damiaan",
  "margriet",
  "paepthoon",
  "duif",
  "frietkot",
  "rosbeiaard",
  "fathi",
] as const;
export type AppStudyVisitorKey = (typeof STUDY_VISITORS)[number];
export const STUDY_VISITORS_PER_DAY = 2;
export const STUDY_VISITOR_COINS = { first: 5, again: 1 } as const;

/**
 * VTK-dagen op het eiland (december 2026): op de dag van een groot evenement staat het
 * in ieders stad. Het bestuur duidt het evenement aan in de admin (`CalendarEvent.islandScene`);
 * de app kent enkel de tekening. Een scène die een oudere app niet kent, slaat ze over.
 */
export const STUDY_ISLAND_SCENES = ["jobfair", "urenloop", "galabal"] as const;
export type AppStudyIslandScene = (typeof STUDY_ISLAND_SCENES)[number];
/**
 * `GET /studeren/feest`, zonder login. `from` is middernacht in Brussel op de dag dat het
 * begint, `until` het einde van het evenement: daartussen staat het op het eiland, en de
 * app hoeft niet opnieuw te vragen om het weer weg te halen.
 */
export type AppStudyFestivity = {
  scene: AppStudyIslandScene;
  eventId: string;
  slug: string;
  title: string;
  from: string;
  until: string;
};
export type AppStudyFestivityResponse = { festivity: AppStudyFestivity | null };

/** `POST /studeren/bezoeker` met `{ key }`. `coins` is 0 wanneer je deze vandaag al vond. */
export type AppStudyVisitorFind = { key: AppStudyVisitorKey; coins: number; first: boolean; balance: number };
export type AppStudyVisitorErrorCode = "NOT_HERE";

/**
 * Op bezoek (december 2026): een groepsgenoot laat iets achter op je eiland. Een bloem
 * voor een gebouw, een tekening op een muur of een briefje aan de deur. Eén per dag van
 * dezelfde persoon, en het blijft een paar dagen staan (`STUDY_NOTE_DAYS`). Wie het
 * kreeg, kan het altijd weghalen.
 */
export const STUDY_NOTE_KINDS = ["bloem", "tekening", "briefje"] as const;
export type AppStudyNoteKind = (typeof STUDY_NOTE_KINDS)[number];
export const STUDY_NOTE_DAYS: Record<AppStudyNoteKind, number> = { bloem: 3, tekening: 7, briefje: 7 };
/** Een briefje is één regel. */
export const STUDY_NOTE_MAX_TEXT = 80;
/**
 * Een bloem kies je uit zoveel (december 2026). 0 is de bloem van vroeger, zodat wat een
 * oudere app achterlaat (zonder keuze) dezelfde blijft; de tekeningen en de namen staan in de app.
 */
export const STUDY_NOTE_FLOWERS = 16;

export type AppStudyNote = {
  id: string;
  kind: AppStudyNoteKind;
  /** Enkel bij een briefje, en enkel voor wie het schreef en wie het kreeg. */
  text: string | null;
  /**
   * Bij een tekening: wat er op het muurtje staat (december 2026), in de vorm van een
   * getekende avatar (`isStudyDrawing`). Iedereen die op bezoek komt, ziet ze (sinds 13
   * december 2026; daarvoor enkel wie ze tekende en wie ze kreeg). `null` bij een tekening
   * van een oudere app; ontbreekt bij een oudere server.
   */
  drawing?: string | null;
  /** Bij een bloem: welke (`STUDY_NOTE_FLOWERS`, 0 is de bloem van vroeger). Ontbreekt bij een oudere server. */
  flower?: number | null;
  /**
   * `name`: de voornaam, met de initialen van de achternaam erbij als er meer dan één persoon met
   * die voornaam bij de kijker op bezoek kan (29 december 2026). `fullName`: voor een tik op de
   * naam; `null` als de kijker die persoon niet kent, en ontbreekt bij een oudere server. Zo ook
   * bij een eiland, een succeswens en een vraag om pauze.
   */
  from: { userId: string; name: string; fullName?: string | null; avatar: string | null; avatarUrl: string | null };
  /** Het gebouw waar het bij staat; `null` als dat er niet meer is. De app zet het dan bij het nieuwste. */
  buildId: string | null;
  createdAt: string;
  expiresAt: string;
  /** Het staat op jouw eiland: je kan het weghalen (`DELETE /studeren/bezoek/:id`). */
  removable: boolean;
};

/**
 * `GET /studeren/groepen/:id/leden/:userId/eiland`: het eiland van een groepsgenoot, zoals
 * je het op bezoek ziet. Enkel de gebouwen van deze week, zonder vakken of tijden.
 */
export type AppStudyMemberIsland = {
  userId: string;
  name: string;
  fullName?: string | null;
  theme: string;
  builds: {
    id: string;
    building: string;
    completed: boolean;
    /** Bij een ruïne (29 december 2026): hoelang eraan gewerkt werd, en hoe je helpt ruimen. */
    seconds?: number;
    ruin?: AppStudyRuin;
  }[];
  landmarks: AppStudyLandmark[];
  /**
   * Het grote bouwwerk waar die persoon nu naartoe studeert (december 2026), zodat je op
   * bezoek ziet hoever het staat. `null` = geen gekozen, of het is af. Ontbreekt bij een
   * oudere server.
   */
  landmark?: AppStudyLandmarkKey | null;
  notes: AppStudyNote[];
  /** Je liet vandaag al iets achter bij deze persoon. */
  leftToday: boolean;
};

/**
 * `POST /studeren/groepen/:id/leden/:userId/bezoek` met `{ kind, text?, drawing?, flower? }`.
 * `BAD_DRAWING`: een tekening die geen 20 bij 20 is, of een leeg blad.
 */
export const STUDY_NOTE_ERRORS = ["ALREADY_TODAY", "EMPTY_TEXT", "NOT_FOUND", "SELF", "BAD_DRAWING"] as const;
export type AppStudyNoteErrorCode = (typeof STUDY_NOTE_ERRORS)[number];

/**
 * `GET /studeren/bezoek`: alles wat je ooit op je eiland kreeg, het nieuwste eerst (29 december
 * 2026), ook wat er al lang niet meer staat. De app maakt er je plakboek (tekeningen en
 * briefjes) en je boeket (bloemen) van. Wat je weghaalde, is ook hier weg.
 */
export type AppStudyKeepsake = {
  id: string;
  kind: AppStudyNoteKind;
  text: string | null;
  drawing: string | null;
  flower: number | null;
  from: AppStudyVisitor;
  createdAt: string;
};
export type AppStudyKeepsakes = { notes: AppStudyKeepsake[] };
export const STUDY_KEEPSAKES_MAX = 1000;

/**
 * `POST /studeren/groepen/:id/leden/:userId/ruines/:buildId`: een kar puin nemen bij een ander,
 * voor `STUDY_RUIN_CART_PRICE`. Twee keer tikken neemt één kar. `cleared`: dat was de laatste.
 */
export type AppStudyRuinCart = { coins: number; cleared: boolean; ruin: AppStudyRuin };

/**
 * `GET /studeren/groepen/:id/puin`: bij wie in de groep je nu een kar puin kan nemen, het
 * nieuwste eerst. `left`: hoeveel karren er nog liggen.
 */
export type AppStudyGroupRuins = {
  ruins: { id: string; building: string; seconds: number; userId: string; name: string; fullName?: string | null; left: number }[];
};

/**
 * De muur van een groep (29 december 2026): samen één tekening, een pixel per tien minuten studeren.
 * Elke groep heeft er een, behalve die met al je vrienden (die is voor iedereen een andere).
 *
 * Een plaats telt vanaf het midden, `x` van `-width / 2` tot `width / 2 - 1` en `y` net zo van
 * boven naar onder. Zo groeit de muur aan alle kanten zonder dat er iets verschuift. Hoe groot ze
 * is, volgt uit hoeveel leden er de laatste `STUDY_ACTIVE_DAYS` dagen studeerden
 * (`studyWallScale`); ze wordt nooit kleiner.
 */
/** Eerst een kwartier; de eerste dag al naar tien minuten, want een vlak van 20 bij 20 kostte honderd uur. */
export const STUDY_WALL_PIXEL_SECONDS = 10 * 60;
/** De muur is `scale` keer zo breed en zo hoog; 2 is 64 bij 32, 8 is 256 bij 128. */
export const STUDY_WALL_STEP = { width: 32, height: 16 } as const;
export const STUDY_WALL_SCALES = { min: 2, max: 8 } as const;
/** Zoveel pixels zet je hoogstens in een keer. */
export const STUDY_WALL_BATCH = 200;

/** Ongeveer 512 pixels per actief lid: 4 mensen krijgen 64 bij 32, 9 mensen 96 bij 48, 50 mensen 256 bij 128. */
export function studyWallScale(active: number): number {
  return Math.min(STUDY_WALL_SCALES.max, Math.max(STUDY_WALL_SCALES.min, Math.ceil(Math.sqrt(active))));
}

/** `GET /studeren/groepen/:id/muur`, en het antwoord op `POST` met `{ pixels: AppStudyWallPixel[] }`. */
export type AppStudyWall = {
  width: number;
  height: number;
  /**
   * `width` × `height` tekens, rij per rij van boven naar onder: de plaats van de kleur in
   * `STUDY_DRAWING_PALETTE` in base 36, of `.` waar nog niets staat.
   */
  pixels: string;
  /** Zoveel pixels mag je nu zetten. */
  left: number;
  /** Zoveel seconden studeren tot de volgende. */
  nextIn: number;
  /** Wie er als laatste tekende, en wanneer. */
  last: { name: string; fullName?: string | null; at: string } | null;
};
export type AppStudyWallPixel = { x: number; y: number; color: number };
export const STUDY_WALL_ERRORS = ["NOT_FOUND", "OUTSIDE", "NOT_ENOUGH_PIXELS"] as const;
export type AppStudyWallErrorCode = (typeof STUDY_WALL_ERRORS)[number];

/**
 * `POST /studeren/groepsfoto`: de groepsfoto, getekend door vtk.be en daar bijgehouden (29 december 2026). Een
 * telefoon doet er zelf seconden over. De figuren gaan mee zonder van wie ze zijn, want wie ze vraagt, heeft ze
 * al; zo werkt het ook voor een post of een andere deelgroep. Hoogstens `STUDY_PHOTO_MAX`.
 */
export const STUDY_PHOTO_MAX = 150;
export type AppStudyPhotoRequest = {
  /** `hand`: de plaats in deze lijst van wie dit lid de hand geeft. */
  members: { look: AppStudyLook; hand?: number }[];
};
export type AppStudyPhoto = {
  /** Een PNG als data-URI, `scale` keer groter dan `w` bij `h`. */
  uri: string;
  scale: number;
  w: number;
  h: number;
  /** Een panorama voor een grote groep. */
  wide: boolean;
  /** Waar elk lid staat, in pixels van `w` bij `h`; `member` is de plaats in de lijst die je stuurde. */
  people: { member: number; x: number; y: number; w: number; h: number }[];
  /** Waar een koppel elkaars hand vasthoudt. */
  hands: { x: number; y: number }[];
};

/** `GET /studeren/statistieken?periode=&terug=`: je eigen cijfers, die niemand anders ziet. */
export type AppStudyStats = {
  period: AppStudyCityPeriod;
  back: number;
  from: string;
  to: string;
  hasOlder: boolean;
  seconds: number;
  /** De hele periode ervoor. */
  previousSeconds: number;
  lockedSeconds: number;
  /**
   * Hoeveel keer je ging zitten, en het langste stuk zonder pauze (sinds december 2026;
   * tot dan de langste keer, pauzes inbegrepen). Een keer van voor de server bewaarde
   * wanneer een pauze viel, telt nog helemaal, want waar haar pauzes zaten, is niet te weten.
   */
  sessions: number;
  longestSeconds: number;
  /** Elke dag van de periode, ook de dagen zonder tijd en die nog moeten komen. */
  days: AppStudyDay[];
  /** Seconden per uur van de dag, van 0 tot 23 uur (Brussel). */
  hours: number[];
  subjects: { name: string | null; seconds: number }[];
  allTime: {
    seconds: number;
    days: number;
    streak: number;
    longestStreak: number;
    /** Ontbreken bij een oudere server, net als alles hieronder. */
    sessions?: number;
    longestSeconds?: number;
    bestDay?: { date: string; seconds: number } | null;
    /** De maandag van je beste week. */
    bestWeek?: { from: string; seconds: number } | null;
  };
  /** Pauzes die je zelf nam, in seconden. De pauzes van een pomodoro tellen niet. */
  pausedSeconds?: number;
  /**
   * Wanneer je begon en stopte, in minuten na middernacht (Brussel): gemiddeld over de
   * dagen waarop je studeerde, en het vroegste en het laatste. Een einde na middernacht
   * telt verder dan 1440, zodat het gemiddelde niet in de ochtend belandt.
   */
  rhythm?: { averageStart: number; averageEnd: number; earliestStart: number; latestEnd: number } | null;
  /** Tijd per manier van studeren. */
  modes?: { mode: AppStudyMode; seconds: number }[];
  /** Hoeveel keer je zo lang zat, per vak van `STUDY_SITTING_BUCKETS`. */
  lengths?: number[];
  /** Gebouwen die af raakten, werven die bleven staan, en wat ze opleverden. */
  builds?: { completed: number; unfinished: number; coins: number };
  /** Elke keer dat je ging zitten, oudste eerst. Niet bij een jaar. */
  sittings?: AppStudySitting[];
};

/** De vakken van `AppStudyStats.lengths`, in minuten: korter dan 30, 30 tot 60, ... */
export const STUDY_SITTING_BUCKETS = [30, 60, 90, 120] as const;

/**
 * Eén keer gaan zitten: een gebouw met al zijn rijen (een wissel van het slot knipt een
 * sessie), of een losse sessie van voor de pixelstad. `id` is dat van het gebouw of de sessie.
 */
export type AppStudySitting = {
  id: string;
  startedAt: string;
  /** `null` zolang ze loopt; dan kan je er enkel een vergeten pauze in zetten (`AppStudyForgottenBreak`). */
  endedAt: string | null;
  seconds: number;
  subject: string | null;
  mode: AppStudyMode | null;
  building: string | null;
  completed: boolean;
  coins: number;
  /** Seconden met je andere apps op slot. */
  lockedSeconds: number;
  /** Wat je zelf pauzeerde, in seconden; de pauzes van een pomodoro tellen niet. Ontbreekt bij een oudere server. */
  pausedSeconds?: number;
  /** Wanneer die pauzes vielen. Zie `AppStudyPause`. */
  pauses?: AppStudyPause[] | null;
  /**
   * De pauzes die een pomodoro zelf nam (26 december 2026, intake #68), zodat elk werkblok
   * apart te tonen is. `null`: niet te weten (een oude keer waarin je een pauze oversloeg).
   * Leeg bij een timer of stopwatch, en ontbreekt bij een oudere server.
   */
  breaks?: AppStudyPause[] | null;
};

/**
 * Een pauze die je zelf nam, binnen een keer (december 2026): van het einde van de marge
 * van een minuut tot je hervatte of stopte, dus samen precies `pausedSeconds`. Een lijst
 * is `null` voor een keer van voor de server dat bewaarde: dan is enkel de som bekend.
 * De pauzes van een pomodoro staan niet in `pauses` maar in `breaks`.
 */
export type AppStudyPause = { from: string; to: string };

/**
 * `PATCH /studeren/sessies/:id` met `{ startedAt, endedAt }` geeft een afgesloten keer een
 * ander begin en einde (13 december 2026), ook vroeger of later dan het was: het is op
 * vertrouwen. Wat er afgaat, kost de muntjes die het opleverde; **tijd erbij levert nooit
 * muntjes op** (ze telt als tijd zonder slot) en maakt een werf niet af. `OVERLAP`: dan
 * loopt ze over een andere keer; `BAD_RANGE`: het einde ligt voor het begin of in de
 * toekomst; `TOO_LONG`: meer dan `STUDY_MAX_SECONDS`. `DELETE` gooit ze weg.
 *
 * Met `{ seconds }` kort een oudere app een keer in van achteraan; langer kan daar niet
 * (`TOO_LONG`).
 *
 * Met `{ building }` kies je na een stopwatch zelf welk gebouw je tijd werd (december
 * 2026): elk gebouw dat niet langer duurt dan je zat en dat niet dicht is (`NOT_REACHED`).
 * Een stopwatch krijgt geen muntjes voor het uitzitten, dus de muntjes blijven gelijk.
 * Bij een timer of pomodoro lag het gebouw vast (`NOT_STOPWATCH`).
 *
 * Met `{ overtime }` maak je na een timer of pomodoro van je overuren een tweede gebouw
 * (december 2026): wat je langer zat dan het gebouw duurde, wordt elk gebouw dat niet langer
 * duurt (`NOT_REACHED` als het niet past of dicht is). Nog eens kiezen vervangt het, `null`
 * zet de tijd terug bij het eerste. Het levert geen bakstenen op: die kreeg je al voor de
 * tijd. `NO_OVERTIME`: een stopwatch (die kiest zelf), of een werf die niet af raakte. Een
 * keer inkorten of een ander begin en einde geven, zet de overuren terug bij het eerste
 * gebouw; weggooien neemt ze mee. `building` is dan het gebouw uit je overuren.
 *
 * Met `{ subject }` geef je een afgesloten keer achteraf een vak (16 december 2026), of haal
 * je het weg met een lege tekst. Had een deel van die keer nog geen vak, dan krijgt enkel dat
 * deel het; had alles er al een, dan wordt het overal dit. Tijd en bakstenen blijven gelijk.
 */
export type AppStudySittingChange = { seconds: number; coinsLost: number; coins: number; building?: string };
export const STUDY_SITTING_ERRORS = [
  "NOT_FOUND",
  "RUNNING",
  "TOO_LONG",
  "NOT_STOPWATCH",
  "NOT_REACHED",
  "OVERLAP",
  "BAD_RANGE",
  "NO_OVERTIME",
  "AWAY",
] as const;
export type AppStudySittingErrorCode = (typeof STUDY_SITTING_ERRORS)[number];

/**
 * Een gebouw op je eiland aanpassen (26 december 2026, intake #40 en #65).
 *
 * `PATCH /studeren/gebouwen/:id` met `{ swapWith }` wisselt het van plaats met een ander
 * gebouw van jou (een ruïne mag ook), overal waar je eiland te zien is. Een gebouw een
 * ander laten worden kan bewust niet: wat je bouwde, blijft wat het is.
 *
 * `DELETE /studeren/gebouwen/:id` breekt een gebouw af dat af is, gratis. Een ruïne ruim je
 * met `DELETE /studeren/ruines/:id`.
 *
 * Je tijd, je bakstenen en je cijfers blijven bij allebei gelijk, en een afgebroken gebouw
 * telt nog in je verzameling. `NOT_FOUND`: niet van jou, al weg, of nog in aanbouw.
 */
export type AppStudyBuildChange = { swapWith: string };
export type AppStudyBuildChanged = { id: string };

/**
 * `GET /studeren/groepen/:id/leden/:userId?periode=dag|week|maand&terug=`: de cijfers van
 * een groepsgenoot, zoals in YeolPumTa. Enkel wat ook in de ranglijst telt, niet van voor
 * de groep bestond, en een verborgen vak blijft verborgen.
 */
export type AppStudyMemberStats = {
  userId: string;
  period: "dag" | "week" | "maand";
  back: number;
  from: string;
  to: string;
  hasOlder: boolean;
  seconds: number;
  sessions: number;
  longestSeconds: number;
  lockedSeconds: number;
  /** Het begin van de eerste keer en het einde van de laatste; `lastEnd` is `null` zolang er een loopt. */
  firstStart: string | null;
  lastEnd: string | null;
  studying: boolean;
  days: { date: string; seconds: number }[];
  hours: number[];
  /** `name` is null voor tijd zonder vak, of met een verborgen vak. */
  subjects: { name: string | null; seconds: number }[];
  sittings: {
    startedAt: string;
    endedAt: string | null;
    seconds: number;
    subject: string | null;
    locked: boolean;
    /** Zie `AppStudyPause`. Ontbreekt bij een oudere server. */
    pauses?: AppStudyPause[] | null;
    /** De pauzes die een pomodoro zelf nam; zie `AppStudySitting.breaks`. */
    breaks?: AppStudyPause[] | null;
  }[];
  /**
   * De apps die open bleven terwijl de rest op slot stond, zoals het lid ze laatst
   * koos. Op een iPhone enkel hoeveel (`names` leeg); `null`: nooit een slot gezet.
   */
  allowedApps: { names: string[]; count: number } | null;
};

/** `GET /studeren/groepen/:id/stand?periode=dag|week|maand&terug=`: de ranglijst van toen. */
export type AppStudyGroupBoard = {
  /** `dag` sinds december 2026. */
  period: "dag" | "week" | "maand";
  back: number;
  from: string;
  to: string;
  /** Verder terug dan de groep bestaat, is er niets. */
  hasOlder: boolean;
  seconds: number;
  members: { userId: string; seconds: number }[];
  /** Enkel in de praesidiumgroep: het gemiddelde per lid van elke post. */
  posts: { slug: string; averageSeconds: number }[];
  /**
   * De vogels van die dag (22 december 2026), enkel bij `periode=dag` en `terug` vanaf 1.
   * Anders dan bij `AppStudyGroup.birds` is `late` hier wie die dag zelf als laatste stopte,
   * en `null` zolang die studiedag nog loopt (tot 4:00). Ontbreekt bij een oudere server en
   * in een groep van een.
   */
  birds?: AppStudyBirds;
};

/**
 * `GET /studeren/groepen/:id/eiland?periode=dag|week|maand|periode&terug=`: wat de groep in
 * die periode bouwde, voor het eiland van de groep (december 2026). Tot dan stond daar enkel
 * wat iemand op dat moment bouwde, en verdween een gebouw zodra het af was. `periode` is het
 * lopende semester of de lopende blok (`AppStudyOverview.period`), altijd met `terug=0`.
 *
 * Met `&alle=1` (21 december 2026) staan er tot `STUDY_GROUP_CITY_ALL` in `builds`: de stad in
 * de app groeit dan mee tot haar grootste plan (400 gebouwen), en daarboven komt er een eiland
 * bij. Zonder blijft het er hoogstens `STUDY_GROUP_CITY_MAX`, voor een oudere app.
 */
export type AppStudyGroupCityPeriod = "dag" | "week" | "maand" | "periode";
export type AppStudyGroupCity = {
  period: AppStudyGroupCityPeriod;
  back: number;
  from: string;
  to: string;
  /** Verder terug dan de groep bestaat, is er niets. */
  hasOlder: boolean;
  /** Hoeveel gebouwen er in die periode waren; in `builds` staan er hoogstens `STUDY_GROUP_CITY_MAX`, of met `alle=1` `STUDY_GROUP_CITY_ALL`. */
  total: number;
  /** Oudste eerst. Zijn het er te veel, dan vallen de oudste weg, nooit een werf van nu. */
  builds: AppStudyGroupBuild[];
};
export type AppStudyGroupBuild = {
  id: string;
  userId: string;
  building: string;
  /** Netto seconden aan dit gebouw, bij een werf van nu tot nu. */
  seconds: number;
  completed: boolean;
  /** Er wordt nu aan gebouwd: een werf. Niet af en niet `live` is een ruïne. */
  live: boolean;
};
/** Zoveel gebouwen krijgt een app zonder `alle=1`: het grootste plan van de stad tot 21 december 2026. */
export const STUDY_GROUP_CITY_MAX = 120;
/** Zoveel stuurt de site er hoogstens met `alle=1`. */
export const STUDY_GROUP_CITY_ALL = 2000;

// -----------------------------------------------------------------------------
// Examens in Samen blokken (december 2026)
// -----------------------------------------------------------------------------

/**
 * Je examens komen uit je blokkalender (Kalender › Planning › Blok, op Burgieclan). vtk.be
 * houdt er een kopie van bij telkens je planning langskomt, zodat je groepen ze zien:
 * enkel het vak, de dag en het uur, en enkel zolang `shareExams` aan staat (standaard wel).
 * Een examendag telt als vrije dag: je reeks loopt door zonder dat je hem koopt.
 */

/** Wie een examen heeft, met wat de app nodig heeft om zijn avatar te tekenen. */
export type AppStudyPerson = Pick<AppStudyMemberState, "userId" | "name" | "avatarUrl" | "avatar" | "look" | "drawing">;

/** Eén examen. `id` is die van vtk.be; daarmee wens je succes. */
export type AppStudyExam = {
  id: string;
  userId: string;
  subject: string;
  /** `yyyy-mm-dd`. */
  date: string;
  /** "HH:MM", of null zonder uur. */
  time: string | null;
  /** Jij wenste al succes (altijd `false` bij je eigen examen). */
  wished: boolean;
  /** Enkel bij je eigen examen: hoeveel mensen je succes wensten. */
  wishes?: number;
};

/**
 * `GET /studeren/groepen/:id/examens`: de examens van de groep van `STUDY_EXAMS_BACK_DAYS`
 * dagen terug tot `STUDY_EXAMS_AHEAD_DAYS` vooruit, oudste eerst. Wie zijn examens niet
 * deelt, staat er niet in, jezelf ook niet: je ziet wat de groep ziet (`shareExams`).
 */
export type AppStudyGroupExams = {
  today: string;
  exams: AppStudyExam[];
  shareExams: boolean;
};
export const STUDY_EXAMS_BACK_DAYS = 14;
export const STUDY_EXAMS_AHEAD_DAYS = 120;

/** Wie je succes wenste; `message` null is het standaardbericht. */
export type AppStudyExamWish = { userId: string; name: string; fullName?: string | null; message: string | null; at: string };

/**
 * `GET /studeren/examens`, voor Home: de examens van je groepsgenoten vandaag en morgen
 * (wie in twee groepen met je zit, één keer), en je eigen examens van vandaag en morgen
 * met wie je succes wenste. `PUT /studeren/examens` met `{ share }` zet het delen aan of uit
 * en geeft dit opnieuw terug.
 */
export type AppStudyExamsSoon = {
  today: string;
  /**
   * `person.name` is de volledige naam. `shortName`: hoe je hem noemt, met de initialen van de achternaam
   * als er meer dan één persoon met die voornaam bij je op bezoek kan; ontbreekt bij een oudere server.
   */
  others: (AppStudyExam & { person: AppStudyPerson; shortName?: string; groupName: string })[];
  mine: (AppStudyExam & { from: AppStudyExamWish[] })[];
  shareExams: boolean;
  /** "Wat vroegen ze?": je examens van de voorbije week waarover je nog niets instuurde. */
  recall?: AppStudyExamRecallAsk[];
  /** Je Blok Wrapped, zodra die er is. Ontbreekt bij een oudere server. */
  wrapped?: AppStudyWrappedReady | null;
};

/*
 * "Wat vroegen ze?" (december 2026). Een uur na je examen vraagt de app welke vragen je nog
 * weet. Je typt ze in, ze komen bij de examenvragen van dat vak op Burgieclan, en je krijgt er
 * een keer bakstenen voor. Het lopende document daar blijft van iedereen: er komt enkel iets bij.
 */

/** Wat je per examen krijgt: zoveel als een uur studeren met het slot op je apps. */
export const STUDY_EXAM_RECALL_COINS = 12;
/** Voor hoeveel examens per examenperiode: examens vul je zelf in, dus er is een grens. */
export const STUDY_EXAM_RECALL_REWARDS = 10;
/** Zoveel dagen na het examen kan je ze nog kwijt. */
export const STUDY_EXAM_RECALL_DAYS = 7;
/** Hoe lang na het einde de vraag komt, in minuten. */
export const STUDY_EXAM_RECALL_WAIT = 60;
/** Hoeveel vragen per keer, en hoe lang een vraag mag zijn. */
export const STUDY_EXAM_RECALL_QUESTIONS = 15;
export const STUDY_EXAM_QUESTION_MAX = 2000;

/** Hoeveel examens op een dag bakstenen geven, en hoe lang een examen daarvoor minstens duurt. */
export const STUDY_EXAM_RECALL_PER_DAY = 2;
export const STUDY_EXAM_RECALL_MIN_MINUTES = 30;

/** Een van deze woorden, met enkel woorden uit `EXAM_FILLER` errond, is geen vraag. */
const EXAM_EMPTY = new Set(
  (
    "geen niets niks idee weet kweet vergeten vergat herinner sorry nvt hallo test testje lol ja nee " +
    "no nothing none anything idea clue know remember forgot forgotten dunno idk nope yes hello stuff cant cannot dont didnt"
  ).split(" "),
);
const EXAM_FILLER = new Set(
  (
    "ik me mij je het er dat dit deze die de een van over voor niet meer nog echt helemaal alles kan kon was ben heb had is zijn " +
    "jammer genoeg vraag vragen examen vak wat welke ervan eigenlijk en maar " +
    "i my me it that this the a an of about for not more any all everything really at im was have had is do did can could " +
    "recall question questions exam course what which from and but"
  ).split(" "),
);
/** Op het toetsenbord gerammeld: "asdf", "qwerty", "blabla", "xxxx". */
const EXAM_MASHED = /^(?:(?:asdf|qsdf|sdfg|qwer|azer|zxcv|wxcv|hjkl|jklm)\w*|(?:bla|la|ha|na|he)+|([a-z])\1{2,})$/;

/** Letters, cijfers en wiskundige tekens, dus geen leestekens en geen emoji. */
function examSigns(text: string): string[] {
  const other = [[0x2000, 0x206f], [0x2600, 0x27bf], [0xd800, 0xdfff], [0xfe00, 0xfe0f], [0x1f000, 0x1ffff]];
  return [...text].filter((sign) => {
    const code = sign.codePointAt(0) ?? 0;
    return code < 0xc0 ? /[0-9a-z=+^<>]/i.test(sign) : !other.some(([from, to]) => code >= from && code <= to);
  });
}

/**
 * Of iets op een vraag lijkt. Liever te mild: "ODE 2" of "Taylorreeks" zegt een ander al iets.
 * Houdt enkel tegen wat niets zegt: minder dan drie tekens, enkel cijfers, "ik weet niets
 * meer", "no idea" en gerammel.
 */
export function looksLikeExamQuestion(text: string): boolean {
  const signs = examSigns(text);
  if (signs.length < 3 || signs.every((sign) => /[0-9]/.test(sign))) return false;
  const words = text
    .toLowerCase()
    .replace(/(^|\s)['’]t(?=\s|$)/g, "$1het")
    .replace(/['’]/g, "")
    // Een koppelteken blijft: "t-test" is een vraag, "test" niet.
    .split(/[\s.,;:!?()"/…]+/)
    .filter(Boolean);
  const says = words.some((word) => !EXAM_EMPTY.has(word) && !EXAM_FILLER.has(word) && !EXAM_MASHED.test(word) && !/^\d+$/.test(word));
  return says || !words.some((word) => EXAM_EMPTY.has(word) || EXAM_MASHED.test(word));
}

/**
 * Een examen waarover de app je iets vraagt. `coins` is wat je er nu voor zou krijgen, 0 als dat
 * niets is. `refused`: je stuurde in, maar het kon er op Burgieclan niet meer bij; zeg dat, en
 * vraag niets.
 */
export type AppStudyExamRecallAsk = Pick<AppStudyExam, "id" | "subject" | "date" | "time"> & { coins: number; refused?: true };

/** Een vak op Burgieclan. */
export type AppStudyExamCourse = { id: number; code: string; name: string };

/**
 * `GET /studeren/examens/vragen/:id`, met de id van je eigen examen (`AppStudyExam.id`).
 *
 * `state`: `early` tot het examen gedaan is (zonder ingevulde duur: tot het anderhalf uur bezig
 * is, voor wie vroeger klaar is), `open` om in te vullen, `waiting` als je vragen
 * bij vtk.be staan omdat Burgieclan even weg is, `sent` als ze erbij staan (je mag er nog
 * bij doen, zonder bakstenen), `refused` als ze er na het wachten niet meer bij konden, en
 * `closed` na `STUDY_EXAM_RECALL_DAYS` dagen.
 *
 * `DELETE` op hetzelfde adres: "ik weet niets meer". De vraag komt niet terug, nergens.
 */
export type AppStudyExamRecall = {
  exam: AppStudyExamRecallAsk;
  state: "early" | "open" | "waiting" | "sent" | "refused" | "closed";
  /** Bij welk vak ze komen, of null als je het vak zelf intypte: kies er dan een. */
  courseId: number | null;
  /** Wat je voor dit examen al kreeg. */
  earned: number;
  /** Wat er al staat, van iedereen; null als Burgieclan niet antwoordt. */
  others: { questions: string[]; total: number } | null;
  /** De pagina op Burgieclan waar ze staan, als die er al is. */
  url: string | null;
};

/** `GET /studeren/examens/vragen/:id?vak=<id>` toont wat er bij een ander vak staat. */
export type AppStudyExamRecallInput = { questions: string[]; courseId?: number };

/**
 * `POST /studeren/examens/vragen/:id`. `sent`: ze staan op Burgieclan. `waiting`: vtk.be houdt
 * ze bij en probeert het vanzelf opnieuw; `coming` bakstenen volgen als dat lukt. Twee keer dezelfde sturen
 * zet niets dubbel, en `coins` blijft wat je voor dit examen kreeg.
 */
export type AppStudyExamRecallResult = {
  state: "sent" | "waiting";
  /** Hoeveel vragen je instuurde. */
  count: number;
  coins: number;
  /** Wat er nog volgt als ze er straks bij komen; 0 als er niets meer volgt. */
  coming: number;
  /** Je saldo daarna. */
  balance: number;
  url: string | null;
};

/**
 * `EARLY`: het examen is nog bezig. `NO_COURSE`: kies een vak dat op Burgieclan staat.
 * `NO_QUESTION`: er zit iets bij dat geen vraag is (`looksLikeExamQuestion`). `TOO_LONG`:
 * een vraag is langer dan `STUDY_EXAM_QUESTION_MAX`. `LOCKED`: de examenvragen van die periode zijn op Burgieclan afgesloten.
 */
export const STUDY_EXAM_RECALL_ERRORS = ["NOT_FOUND", "EARLY", "CLOSED", "NO_COURSE", "NO_QUESTION", "TOO_LONG", "LOCKED"] as const;
export type AppStudyExamRecallErrorCode = (typeof STUDY_EXAM_RECALL_ERRORS)[number];

/**
 * `PUT /studeren/examens/kopie` met `{ exams: AppPlanningExam[] }`: de Blokken-tab van
 * Burgieclan stuurt je eigen examens door, want wie ze enkel daar invult, laat zijn planning
 * nooit langs vtk.be komen. De app hoeft dit niet: die laadt de planning via vtk.be.
 */
/** `POST /studeren/examens/succes`: zonder `message` het standaardbericht, met het klavertje. */
export type AppStudyExamWishInput = { examId: string; message?: string | null };
export const STUDY_EXAM_MESSAGE_MAX = 140;
export const STUDY_EXAM_WISH_ERRORS = ["NOT_FOUND", "OWN_EXAM", "EXAM_OVER", "ALREADY_WISHED"] as const;
export type AppStudyExamWishErrorCode = (typeof STUDY_EXAM_WISH_ERRORS)[number];
/** `sent`: of de melding vertrok (niet als de ander ze uitzette of de app niet heeft). */
export type AppStudyExamWishResult = { sent: boolean };

export const STUDY_ACHIEVEMENTS = ["first", "cba10", "week25", "early5", "streak14", "all", "hours", "visits"] as const;
export type AppStudyAchievementKey = (typeof STUDY_ACHIEVEMENTS)[number];

/**
 * Elke prestatie in drie niveaus (december 2026). Brons is wat de prestatie altijd was;
 * zilver en goud vragen meer van hetzelfde. `all` telt bij zilver en goud de gebouwen die
 * je drie en vijf keer afwerkte.
 */
export const STUDY_TIERS = ["brons", "zilver", "goud"] as const;
export type AppStudyTier = (typeof STUDY_TIERS)[number];

/** `GET /studeren/verzameling`: welke gebouwen je al maakte, en je prestaties. */
export type AppStudyCollection = {
  buildings: { key: string; count: number; firstAt: string | null }[];
  /** De vier grote bouwwerken. Ontbreekt bij een oudere server. */
  landmarks?: AppStudyLandmark[];
  /** Wie je al op je eiland vond; hoeveel dagen, en sinds wanneer. */
  visitors?: { key: AppStudyVisitorKey; count: number; firstAt: string | null }[];
  achievements: {
    key: AppStudyAchievementKey;
    /** In de eenheid van het doel: aantallen, dagen of seconden (`week25`, `hours`). Dit is brons. */
    progress: number;
    target: number;
    achievedAt: string | null;
    /** Brons, zilver en goud, in die volgorde. Ontbreekt bij een oudere server. */
    tiers?: { tier: AppStudyTier; progress: number; target: number; achievedAt: string | null }[];
  }[];
  /** De avatars die je kan verdienen; een verborgen die je nog niet hebt, staat er niet in. */
  earned?: { key: AppStudyEarnedAvatarKey; achievedAt: string | null }[];
};

/** `GET` en `POST /studeren/winkel`. */
export type AppStudyShop = {
  coins: number;
  /**
   * `avatar:<sleutel>` (ook een stijl: `avatar:panda.bamboe`), `theme:<sleutel>` en
   * `building:<sleutel>`, met wat iedereen heeft erbij, en de gekochte stukken van je figuur (`look:top.labojas`). Een verdiende avatar
   * staat hier zodra je hem hebt. Een stuk van je figuur dat 0 kost, heeft iedereen en
   * staat er niet in; een stuk voor het praesidium ook niet (zie `praesidium`).
   */
  owned: string[];
  /**
   * Gebouwen die je eerst ontgrendelt (Admin › Website › App › Gebouwen), met hun prijs.
   * Kopen met `{ buy: "building:<sleutel>" }`. Ontbreekt bij een oudere server.
   */
  buildings?: { key: string; price: number }[];
  /** `null`: je profielfoto. `figuur` (`STUDY_AVATAR_FIGURE`): je figuur. */
  avatar: string | null;
  theme: string;
  /** Je figuur zoals je hem bewaarde; `null` = nog geen. Ontbreekt bij een oudere server, en dan is er geen figuur. */
  look?: AppStudyLook | null;
  /** Je staat of stond op een post van het praesidium: de stukken met `"praesidium"` zijn van jou. */
  praesidium?: boolean;
  /**
   * De stukken met `"kring"` of `"nieuwjaar"` die van jou zijn, als sleutel (`extras.lint_lbk`). Ontbreekt
   * bij een oudere server, en voor bijna iedereen is het leeg.
   */
  granted?: string[];
  /**
   * Je tekeningen (`STUDY_DRAWING_PALETTE`), altijd `STUDY_DRAWING_SLOTS` lang; `null` =
   * een lege plaats. Bewaren kan altijd; dragen pas wanneer `avatar:tekening` in `owned`
   * staat. Ontbreekt bij een oudere server.
   */
  drawings?: (string | null)[];
  /** Welke tekening je draagt wanneer `avatar` `tekening` is. */
  drawingSlot?: number;
};

/**
 * `POST /studeren/winkel`, één ding per keer. `buy` met een lijst koopt alles of
 * niets, voor de som. `look` bewaart je figuur: elk stuk erin moet van jou zijn.
 * `{ avatar: "figuur" }` kan pas wanneer er een figuur bewaard is. `gift` opent wat je
 * kreeg (`gift` in het overzicht), en `wear` zet het meteen op: wie nog geen figuur had,
 * krijgt dan de gewone als figuur en, zonder andere avatar, ook als avatar.
 */
export type AppStudyShopInput =
  | { buy: string | string[] }
  | { avatar: string | null; slot?: number }
  | { theme: string }
  | { look: AppStudyLook }
  | { drawing: string | null; slot: number }
  | { gift: string; wear: boolean };

/**
 * `LOCKED`: een timer of pomodoro op een gebouw dat je nog niet ontgrendelde (`POST /studeren/sessie`).
 * `BAD_LOOK`: een figuur met een waarde die niet kan. `NO_LOOK`: je figuur aandoen zonder er een te hebben.
 * `BAD_DRAWING` en `NO_DRAWING`: hetzelfde voor je tekening.
 * `NOT_A_RUIN`: dat gebouw is af, of niet van jou (`DELETE /studeren/ruines/:id`).
 */
export const STUDY_SHOP_ERRORS = [
  "UNKNOWN_ITEM",
  "NOT_ENOUGH_COINS",
  "NOT_OWNED",
  "DAY_NOT_ALLOWED",
  "ONE_PER_WEEK",
  "LOCKED",
  "BAD_LOOK",
  "NO_LOOK",
  "BAD_DRAWING",
  "NO_DRAWING",
  "NOT_A_RUIN",
  "NEEDS_HELP",
  "PRICE_CHANGED",
  "NOT_ALLOWED",
] as const;
export type AppStudyShopErrorCode = (typeof STUDY_SHOP_ERRORS)[number];

/**
 * `DELETE /studeren/ruines/:id?prijs=`: zelf een ruïne ruimen, voor `AppStudyRuin.self.price`. Twee
 * keer ruimen kost één keer. `coins` is je saldo daarna. `NEEDS_HELP`: de eerste week ruimen
 * anderen. `PRICE_CHANGED`: `prijs` is niet (meer) wat het kost; een oudere app stuurt niets en
 * bedoelt `STUDY_RUIN_CLEAR_PRICE`.
 */
export type AppStudyRuinCleared = { coins: number };

/**
 * `POST /studeren/groepen/:id/bericht`. `pause` gaat naar de groep ("Lotte vraagt
 * om pauze te nemen"), `cheer` naar iemand die bezig is en `nudge` naar iemand die
 * dat niet is.
 */
export type AppStudyNudgeKind = "pause" | "cheer" | "nudge";
export const STUDY_NUDGE_ERRORS = ["TOO_SOON", "NOT_STUDYING", "IS_STUDYING", "QUIET_HOURS", "NOT_FOUND", "ENOUGH_TODAY"] as const;
export type AppStudyNudgeErrorCode = (typeof STUDY_NUDGE_ERRORS)[number];
/**
 * `sent` is naar hoeveel mensen; `0` als niemand zulke berichten wil of de app heeft.
 * `pauseId` enkel bij `pause`: de vraag zelf, om te zien wie eraan komt (`AppStudyBreakRequest`).
 */
export type AppStudyNudgeResult = { sent: number; pauseId?: string };

/**
 * Een vraag om pauze, en wie "Ik kom eraan!" aanduidde (december 2026).
 *
 * `GET /studeren/pauzes/:id` voor wie in de groep zit; `POST /studeren/pauzes/:id/kom`
 * zegt dat je komt, `DELETE` op hetzelfde adres dat je je bedacht. Wie pauze vroeg,
 * krijgt een melding per persoon die komt, en die van de vraag zelf opent dit.
 * Aanduiden kan tot `openUntil` (`STUDY_BREAK_OPEN_MINUTES` na de vraag); daarna blijft
 * de lijst te zien. `coming` staat op tijd, wie eerst kwam eerst.
 */
export const STUDY_BREAK_OPEN_MINUTES = 30;
export type AppStudyBreakReply = { userId: string; name: string; fullName?: string | null; at: string };
export type AppStudyBreakRequest = {
  id: string;
  groupId: string;
  groupName: string;
  fromId: string;
  fromName: string;
  fromFullName?: string | null;
  at: string;
  openUntil: string;
  coming: AppStudyBreakReply[];
};
export const STUDY_BREAK_ERRORS = ["NOT_FOUND", "PAUSE_OVER", "OWN_PAUSE"] as const;
export type AppStudyBreakErrorCode = (typeof STUDY_BREAK_ERRORS)[number];

/**
 * De sessie die nu loopt.
 *
 * `seconds` is de stand op het moment van het antwoord; de app telt zelf verder
 * zolang het scherm openstaat en meldt zich elke minuut opnieuw. Dat is met opzet
 * zo verdeeld: de klok moet vloeiend lopen zonder elke seconde een aanvraag, maar
 * de waarheid komt van de server, want die telt ook wanneer de app dicht is.
 */
export type AppStudySession = {
  id: string;
  subject: string | null;
  /** Verbergt het vak voor groepsgenoten; de tijd blijft wel meetellen. */
  subjectHidden: boolean;
  startedAt: string;
  /** Netto seconden tot nu, pauzes er al af. */
  seconds: number;
  paused: boolean;
  pausedAt: string | null;
  /** Waar de server afkapt, zodat de app het kan zeggen voor het gebeurt. */
  maxSeconds: number;
  /** De andere apps staan op slot. Ontbreekt bij een oudere server. */
  locked?: boolean;
  /**
   * Wanneer de server de sessie sluit als de app niets meer laat horen. Het slot
   * gaat er dan ook af, zodat niemand opgesloten blijft achter een vergeten teller.
   */
  closesAt?: string;
  /**
   * De app liet sinds dit moment (het laatste levensteken) niets van zich horen, langer
   * dan de grens (`closesAt`), terwijl de sessie liep (20 december 2026, intake #44). De
   * server telt dan tot `closesAt` en wacht op het antwoord op "Vergeten je timer af te
   * zetten?": `countAway` telt alles tot nu en de teller loopt door; `countAway` met `at`
   * en daarna stoppen met datzelfde `at` stopt op het gekozen moment, tussen dit moment
   * en nu. Een levensteken of pauze doet tot dan niets. `null` of afwezig: niets te vragen.
   */
  awaySince?: string | null;
  /** Het gebouw. Ontbreekt bij een oudere server. */
  build?: AppStudyActiveBuild | null;
};

/** Eén persoon in de zaal van een groep. */
export type AppStudyMemberState = {
  userId: string;
  name: string;
  avatarUrl: string | null;
  /** De gekozen avatar in plaats van de profielfoto; `null` of afwezig is de foto. */
  avatar?: string | null;
  /**
   * De figuur van dit lid, zodra die er een bewaarde, ook wanneer hij als avatar zijn
   * foto draagt: de groepsfoto toont iedereen die een figuur heeft.
   */
  look?: AppStudyLook | null;
  /** Zijn tekening, enkel wanneer hij die als avatar draagt (`avatar: "tekening"`). */
  drawing?: string | null;
  /** Waar dit lid nu aan bouwt, of `null`. */
  building?: string | null;
  /** Nu echt bezig: de app meldde zich net nog en staat niet op pauze. */
  studying: boolean;
  paused: boolean;
  /** Het vak, of `null` wanneer het niet ingevuld of verborgen is. */
  subject: string | null;
  /** Seconden van de lopende sessie; `null` wanneer er geen loopt. */
  liveSeconds: number | null;
  /** De lopende sessie heeft de andere apps op slot. */
  locked?: boolean;
  startedAt: string | null;
  /** Vanaf `AppStudyOverview.lockRequiredFrom` enkel tijd met de apps op slot. */
  weekSeconds: number;
  todaySeconds: number;
  /**
   * Seconden sinds het begin van `AppStudyOverview.period`. Optioneel omdat een
   * oudere server het nog niet stuurt; de app telt het dan als 0.
   */
  periodSeconds?: number;
  /** Enkel in de praesidiumgroep: de post(en) van dit lid, zoals op /praesidium. */
  post?: string | null;
  /**
   * Een easter egg (december 2026), enkel in de praesidiumgroep: de `userId` van wie dit
   * lid op de groepsfoto de hand geeft. Het bestuur duidt koppels aan in de admin; ze
   * staan vooraan, naast elkaar. Afwezig: niemand, of een oudere server.
   */
  holdsHandWith?: string;
  /**
   * Hoe jij tot dit lid staat (30 december 2026): bij `none` kan je een verzoek sturen en bij
   * `received` het zijne aanvaarden, allebei met `POST /studeren/groepen/:id/leden/:userId/vriend`
   * (geeft `AppFriends`). Afwezig bij jezelf, bij wie geen verzoek kan krijgen en bij een
   * oudere server; bied het dan niet aan.
   */
  friendship?: AppFriendCandidate["status"];
  isYou: boolean;
};

/**
 * Eén post in de competitie van de praesidiumgroep. Het gemiddelde per lid en
 * niet de som, zodat een post van twee eerlijk kan winnen van een post van zes.
 * Wie uit de groep stapte, telt niet mee in het gemiddelde.
 */
export type AppStudyPost = {
  slug: string;
  name: string;
  /** Leden van deze post die in de groep zitten. */
  memberCount: number;
  weekAverageSeconds: number;
  periodAverageSeconds: number;
};

/**
 * De periode naast "deze week" in de competitie: sinds het begin van de blok,
 * of daarbuiten sinds het begin van het semester. `from` is `yyyy-mm-dd` in
 * Brusselse tijd.
 */
export type AppStudyPeriod = {
  kind: "blok" | "semester";
  from: string;
};

export type AppStudyGroup = {
  id: string;
  name: string;
  /**
   * `praesidium`: de groep van het huidige praesidium. Daar zit je vanzelf in
   * zolang je op een post staat; er is geen code en geen eigenaar, en wie
   * uitstapt, blijft eruit tot hij zelf terugkomt. Optioneel voor een oudere
   * server; ontbreekt het, dan is het een gewone groep.
   *
   * `allFriends` (26 december 2026): jij en al je vrienden (`AppFriends`), ook vanzelf.
   * **Die groep is voor iedereen een andere**: je vrienden zien er hun eigen vrienden in.
   * Er is dus geen code, geen eigenaar en geen doel, en pauze vragen kan er niet.
   * `friends` is een gewone groep met een code.
   */
  kind?: "friends" | "praesidium" | "allFriends";
  /**
   * De code om te delen. Iedereen in de groep mag ze zien en doorgeven. Leeg bij
   * de praesidiumgroep en bij `allFriends`: daar kom je niet in met een code.
   */
  code: string;
  memberCount: number;
  liveCount: number;
  isOwner: boolean;
  /** Samen zoveel minuten per week halen. `null` betekent: niets afgesproken. */
  weeklyGoalMinutes: number | null;
  /** De som van de hele groep deze week, in seconden. */
  weekSeconds: number;
  /** Bezig eerst, daarna op tijd deze week. */
  members: AppStudyMemberState[];
  /** Enkel in de praesidiumgroep: de competitie per post, beste eerst deze week. */
  posts?: AppStudyPost[];
  /**
   * De haan en de uil (december 2026). Ontbreekt bij een oudere server en in een groep
   * van één. Zie `AppStudyBirds`.
   */
  birds?: AppStudyBirds;
  /**
   * De laatste vraag om pauze in deze groep, zolang er nog op te antwoorden valt
   * (`openUntil`). Ontbreekt bij een oudere server en wanneer er geen loopt.
   */
  breakRequest?: AppStudyBreakRequest | null;
};

/**
 * Een studiedag loopt van 4:00 tot 4:00 (`STUDY_BIRD_DAY_START`): wie om 2:00 nog
 * begint, studeert nog op de avond ervoor, en zijn einde telt daar, ook als dat na
 * 4:00 valt. `early` is wie vandaag als eerste begon, vanaf 6:00 (`STUDY_BIRD_EARLY_FROM`);
 * `late` is wie gisteren als laatste stopte. Een keer zitten telt pas vanaf een
 * kwartier (`STUDY_BIRD_MIN_SECONDS`), zodat een tik op de knop geen haan oplevert.
 * `at` is het begin bij de haan en het einde bij de uil; `null` = nog niemand.
 */
export type AppStudyBird = { userId: string; at: string };
export type AppStudyBirds = {
  early: AppStudyBird | null;
  late: AppStudyBird | null;
  /**
   * De specht (december 2026): wie vandaag het langst aan één stuk zat, met hoelang.
   * `at` is het einde, of nu als die keer nog loopt. Ontbreekt bij een oudere server.
   */
  long?: (AppStudyBird & { seconds: number }) | null;
  /** De zwaluw: wie vandaag als eerste zijn eigen dagdoel haalde. `at` is wanneer. */
  goal?: AppStudyBird | null;
};
export const STUDY_BIRD_DAY_START = 4 * 60;
export const STUDY_BIRD_EARLY_FROM = 6 * 60;
export const STUDY_BIRD_MIN_SECONDS = 15 * 60;

/** Eén dag in het weekstrookje. `date` is `yyyy-mm-dd` in Brusselse tijd. */
export type AppStudyDay = {
  date: string;
  seconds: number;
  goalMet: boolean;
};

export type AppStudyOverview = {
  now: string;
  session: AppStudySession | null;
  todaySeconds: number;
  weekSeconds: number;
  /** Dagen op rij waarop je je dagdoel haalde. */
  streak: number;
  dailyGoalMinutes: number;
  /** De laatste zeven dagen, oudste eerst. */
  week: AppStudyDay[];
  /**
   * De vakken onder "Waaraan werk je?": de lijst die je zelf beheert
   * (`PUT /studeren/vakken`), en zolang je dat nooit deed wat je eerder als vak
   * intikte, meest recent eerst.
   */
  subjects: string[];
  groups: AppStudyGroup[];
  /** De periode van `periodSeconds` en `periodAverageSeconds`. */
  period?: AppStudyPeriod;
  /**
   * Of je op een post van het huidige praesidium staat, en zo ja of je uit de
   * praesidiumgroep stapte (`left`; dan kan je terugkomen). `null`: geen praesidium.
   */
  praesidiumGroup?: "member" | "left" | null;
  /**
   * Of je in de groep met al je vrienden zit (`kind: "allFriends"`), of eruit stapte
   * (`left`; dan zie je hun tijd niet en zij de jouwe niet, en kan je terugkomen met
   * `POST /studeren/groepen/vrienden`). `null`: je hebt nog geen vrienden om te tonen.
   * Ontbreekt bij een oudere server.
   */
  friendsGroup?: "member" | "left" | null;
  /**
   * Vanaf dit moment telt in de ranglijsten enkel een sessie met de andere apps
   * op slot. `null` of afwezig: alles telt. `todaySeconds`, `weekSeconds` en
   * `week` hierboven zijn je eigen cijfers en tellen altijd alles.
   */
  lockRequiredFrom?: string | null;
  /** Je saldo aan muntjes. Ontbreekt bij een oudere server, en dan is er geen winkel. */
  coins?: number;
  /** Je avatar in plaats van je profielfoto, en het thema van je eiland. */
  avatar?: string | null;
  theme?: string;
  /** Je figuur, ook wanneer je hem niet als avatar draagt; `null` = nog geen. */
  look?: AppStudyLook | null;
  /** Je weekdoel in minuten; `null` = geen. */
  weeklyGoalMinutes?: number | null;
  /** Je vrije dagen vanaf de laatste zeven dagen (`yyyy-mm-dd`). */
  freeDays?: string[];
  /**
   * Je examendagen vanaf de laatste zeven dagen (december 2026). Ze staan ook in
   * `freeDays`, want een examendag breekt je reeks niet; hier om ze "examen" te noemen.
   */
  examDays?: string[];
  /**
   * Het grote bouwwerk waar je naartoe studeert, en de stand van alle vier, de lopende
   * sessie meegeteld. `null` = je koos er geen, of wat je koos is af. Ontbreekt bij een
   * oudere server.
   */
  landmark?: AppStudyLandmarkKey | null;
  landmarks?: AppStudyLandmark[];
  /**
   * De gebouwen die voor jou nog dicht zijn, met wat ontgrendelen kost (december 2026).
   * Leeg of afwezig: alles is open.
   */
  lockedBuildings?: { key: string; price: number }[];
  /** De verborgen gebouwen die jij mag bouwen (`STUDY_SECRET_BUILDINGS`). Afwezig: geen. */
  secretBuildings?: string[];
  /**
   * Een stuk voor je figuur dat je net kreeg en nog niet opende (28 december 2026): het hoedje van
   * wie op 1 januari om middernacht blokte, met het jaar dat toen begon. Openen doe je met
   * `{ gift, wear }` op `POST /studeren/winkel`; daarna is het hier weg. Afwezig: niets.
   */
  gift?: { item: string; year: number };
  /** Je Blok Wrapped, zolang die terug te vinden is. Ontbreekt bij een oudere server. */
  wrapped?: AppStudyWrappedReady | null;
};

/**
 * Blok Wrapped (28 december 2026): na je laatste examen je blok als verhaal, om te bekijken
 * en te delen. De server beslist wanneer ze er is (na het einde van je laatste ingevulde
 * examen, of met geen of maar een examen na de examenperiode) en tot wanneer
 * (`STUDY_WRAPPED_DAYS`); wie in die blok geen uur studeerde, krijgt er geen. Eens ze er is, blijft
 * ze zoals ze is, ook als je examens nog wijzigen. `from` en `to` zijn `yyyy-mm-dd`, allebei
 * inbegrepen: van het begin van de blok tot je laatste examendag.
 */
export type AppStudyWrappedReady = {
  from: string;
  to: string;
  /** Sinds wanneer ze er is, als ISO-moment. */
  since: string;
};
/** Zoveel dagen na je laatste examen vind je ze nog terug. */
export const STUDY_WRAPPED_DAYS = 42;
/** Zoveel gebouwen staan er hoogstens in de stad van je Wrapped: zoveel als het grootste eiland. */
export const STUDY_WRAPPED_BUILDS = 400;

/**
 * Wanneer je studeerde: een nachtuil zat minstens `STUDY_WRAPPED_RHYTHM_SHARE` van zijn tijd
 * na 22:00 (tot 4:00), een vroege vogel voor 9:00 (vanaf 4:00). Al de rest is overdag.
 */
export type AppStudyWrappedRhythm = "uil" | "haan" | "dag";
export const STUDY_WRAPPED_RHYTHM_SHARE = 0.15;

/** `GET /studeren/wrapped`: 404 `NOT_FOUND` zolang er geen is. Alles is van jou, niets over anderen. */
export type AppStudyWrapped = AppStudyWrappedReady & {
  /** Netto geblokt, zoals in je statistieken. */
  seconds: number;
  /** Op hoeveel dagen, zoals in je statistieken. */
  days: number;
  /** Het langste stuk zonder pauze, zoals in je statistieken. */
  longestSeconds: number;
  /** Seconden per uur van de dag in Brussel, van 0 tot 23. */
  hours: number[];
  rhythm: AppStudyWrappedRhythm;
  /** Je tijd na 22:00 (tot 4:00), en die van 4:00 tot 9:00. */
  lateSeconds: number;
  earlySeconds: number;
  /** De vakken waar je het langst aan zat, hoogstens drie; leeg als je meeste tijd naar geen vak ging. */
  subjects: { name: string; seconds: number }[];
  /** Hoeveel gebouwen er af raakten en nog staan. */
  built: number;
  /** De nieuwste `STUDY_WRAPPED_BUILDS`, ook ruïnes, in de volgorde van de percelen; `startedAt` zegt welk er eerst stond. */
  builds: AppStudyBuild[];
  /** De grote bouwwerken waar je in deze blok aan werkte, zoals ze op het einde stonden. */
  landmarks: AppStudyLandmark[];
  theme: string;
  look: AppStudyLook | null;
};

/** Wat het stoppen van een sessie oplevert: de uitkomst plus het verse overzicht. */
export type AppStudyStopResult = {
  finishedSeconds: number;
  subject: string | null;
  overview: AppStudyOverview;
  /** Wat je bouwde; `null` wanneer het te kort was om te bewaren. */
  build?: AppStudyBuild | null;
  tasks?: AppStudyTask[];
  reward?: AppStudyReward | null;
  /** Prestaties die je hiermee haalde. */
  achievements?: AppStudyAchievementKey[];
  /** Het grote bouwwerk waar deze sessie voor telde, met wat ze eraan toevoegde. */
  landmark?: (AppStudyLandmark & { added: number }) | null;
  /** Zilver of goud dat er net bijkwam, met het doel van dat niveau; brons staat in `achievements`. */
  tiers?: { key: AppStudyAchievementKey; tier: AppStudyTier; target: number }[];
  /** Avatars die je net verdiende. */
  earned?: AppStudyEarnedAvatarKey[];
};

/**
 * Wat de app met een lopende sessie kan doen.
 *
 * `pause` en `resume` stuurt de app zelf wanneer ze naar de achtergrond gaat en
 * weer terugkomt; `heartbeat` is het levensteken dat zegt dat het scherm nog
 * openstaat. Blijft dat weg, dan telt de sessie tot het laatste teken van leven.
 * `countAway` is "Nee, ik studeerde door" op een sessie met `awaySince`.
 */
export type AppStudyAction = "pause" | "resume" | "heartbeat" | "skipBreak" | "countAway";

/**
 * `PATCH /studeren/sessie` met een pauze die je vergat (28 december 2026, intake #74): je
 * teller liep door terwijl je pauze nam, en je bouwt nog. De tijd tussen `from` en `to` telt
 * dan niet meer; al de rest blijft wat het was, ook de rondes van een pomodoro. Het kan enkel
 * tijd weghalen. Antwoordt met het overzicht, zoals elke andere actie.
 *
 * `NOT_FOUND`: er loopt niets (meer). `BAD_RANGE`: het einde ligt voor het begin of in de
 * toekomst, of alles valt buiten deze keer. `AWAY`: antwoord eerst op "Vergeten je timer af
 * te zetten?" (`awaySince`).
 */
export type AppStudyForgottenBreak = { action: "forgotBreak"; from: string; to: string };

export const STUDY_GROUP_ERRORS = [
  "NOT_FOUND",
  "GROUP_FULL",
  "TOO_MANY_GROUPS",
  "INVALID_NAME",
  "NOT_OWNER",
  "NOT_A_MEMBER",
] as const;

export type AppStudyGroupErrorCode = (typeof STUDY_GROUP_ERRORS)[number];

/**
 * Een lokaal in de lokalenzoeker.
 *
 * `label` is wat de app groot toont en waar mensen op zoeken: de korte code van
 * het gebouw plus het lokaalnummer, zoals het in een uurrooster staat
 * ("200K 00.06"). De app bouwt die string niet zelf op; de server is ook hier
 * de waarheid.
 */
export type AppRoom = {
  id: string;
  label: string;
  code: string | null;
  name: string;
  category: string;
  /** 0 is de gelijkvloers. Null wanneer het lokaalnummer geen verdieping noemt. */
  floor: number | null;
  buildingId: string;
  buildingName: string;
  buildingShortCode: string | null;
  kulagUrl: string;
};

export type AppBuilding = {
  id: string;
  /** Het gebouwnummer van de KU Leuven, bv. "490-13". */
  kulagId: string;
  shortCode: string | null;
  name: string;
  address: string;
  city: string;
  lat: number | null;
  lng: number | null;
  /** De contour als [[lat, lng], ...]; leeg voor een terrein zonder voetafdruk. */
  outline: [number, number][];
  photoUrl: string | null;
  kulagUrl: string;
  plans: { title: string; url: string }[];
  rooms: AppRoom[];
};


/**
 * De ondergrond van de campuskaart, uit OpenStreetMap.
 *
 * KU Leuven publiceert de gebouwen maar niet de paden ertussen; dat netwerk komt
 * hier vandaan en is wat "breng me erheen" een echte route maakt. De app rekent
 * de route zelf uit over deze graaf, dus dit gaat één keer mee en werkt daarna
 * zonder netwerk.
 *
 * **ODbL: "© OpenStreetMap contributors" hoort zichtbaar bij elke kaart die
 * hiermee getekend wordt.** Dat is de licentie, niet een nette gewoonte.
 */
export type AppCampusMap = {
  attribution: string;
  /**
   * Het wandelnetwerk. `nodes` zijn [lat, lng]-paren, `edges` verwijst met
   * indexen in `nodes`. Enkel de grootste samenhangende component: een los
   * stukje pad is geen route maar wel een val, want het dichtstbijzijnde
   * knooppunt bij een gebouw kan erin liggen.
   */
  walk: { nodes: [number, number][]; edges: [number, number][] };
  /**
   * Hier eindigt een route, niet in het zwaartepunt van het gebouw. `buildingId`
   * is exclusief: staan twee gebouwen tegen elkaar, dan hoort een deur bij het
   * gebouw waar ze het dichtst tegenaan ligt en niet bij allebei.
   */
  entrances: { lat: number; lng: number; main: boolean; buildingId: string | null }[];
  /** Bruikbaar vertrekpunt zolang de app de eigen positie niet kent. */
  busStops: { lat: number; lng: number; name: string | null }[];
  /** Gebouwen die KULag niet kent (Alma, IMEC), als context op de kaart. */
  context: [number, number][][];
};

export type AppRooms = {
  buildings: AppBuilding[];
  /** Enkel gevuld bij een zoekopdracht; anders leeg. */
  results: AppRoom[];
  /**
   * KULag screent enkel op toegankelijkheid, dus niet elk lokaal staat erin. De
   * app zegt dat en verwijst door in plaats van te doen alsof het niet bestaat.
   */
  sourceUrl: string;
  /** De ondergrond van de kaart. */
  campus: AppCampusMap;
};

// -----------------------------------------------------------------------------
// Planning: het lessenrooster en de deadlines van Burgieclan, met VTK erbij
// -----------------------------------------------------------------------------

/**
 * De planning van Burgieclan, zoals de app ze toont. **Dezelfde gegevens als op
 * burgieclan.be**: de site bewaart hier niets, ze vraagt het bij elke aanvraag
 * aan de backend van Burgieclan, namens het ingelogde lid (zie
 * `docs/burgieclan-planning.md`). Wat je in de app afvinkt, staat dus meteen ook
 * op Burgieclan afgevinkt, en omgekeerd.
 *
 * Alle data en uren zijn wandkloktijd in Leuven: `date` "YYYY-MM-DD", `start`
 * "HH:MM", `startMin`/`endMin` minuten sinds middernacht op `date`.
 */
export type AppPlanningMark = "event" | "rule" | null;

/** Een les uit het lessenrooster van KU Leuven. */
export type AppPlanningSession = {
  uid: string;
  date: string;
  start: string;
  end: string | null;
  startMin: number;
  endMin: number;
  /** "Power System Calculations: Lecture", zonder de code. */
  course: string;
  code: string | null;
  /** De sleutel van het vak in `subjects`. */
  subject: string;
  /** college | practicum | oefenzitting | excursie | opdracht | other */
  type: string;
  location: string | null;
  people: string | null;
  /** Afgevinkt: gevolgd of ingehaald. */
  done: boolean;
  /** Verborgen, enkel deze les (`event`) of elke week op dit uur (`rule`). */
  hidden: AppPlanningMark;
  hiddenRule: string | null;
  mandatory: AppPlanningMark;
  mandatoryRule: string | null;
  /** Het vak op Burgieclan, wanneer het daar gekend is. */
  courseUrl: string | null;
};

/** Een deadline of een verplichte sessie die iemand zelf invulde. */
export type AppPlanningItem = {
  id: string;
  subject: string;
  subjectLabel: string;
  kind: "deadline" | "mandatory";
  title: string;
  date: string;
  /** Leeg bij een deadline op het einde van de dag. */
  time: string | null;
  end: string | null;
  note: string;
  done: boolean;
};

/** Eén keer dat een VTK-evenement plaatsvindt: het evenement zelf, of één moment van een reeks. */
export type AppPlanningOccurrence = {
  key: string;
  date: string;
  /** Na middernacht of over meerdere dagen: de laatste dag. */
  endDate: string;
  start: string | null;
  end: string | null;
  startMin: number;
  /** Loopt het na middernacht door, dan 1440 op `date`. */
  endMin: number;
  allDay: boolean;
  label: string | null;
  location: string | null;
};

/** Een VTK-evenement dat iemand in zijn planning zette. */
export type AppPlanningVtkEvent = {
  /** De id van het evenement, zoals `/kalender/<id>` in de app. */
  id: string;
  title: string;
  location: string | null;
  url: string;
  occurrences: AppPlanningOccurrence[];
};

/**
 * Een examen in de blokkalender van Burgieclan. `subject` is "course:<id>" voor
 * een vak uit de catalogus van Burgieclan, of "name:<naam>" voor een vak dat
 * iemand zelf intypte; dezelfde sleutels als `subjects` in de planning.
 */
export type AppPlanningExam = {
  id: string;
  subject: string;
  subjectLabel: string;
  date: string;
  /** "HH:MM", of null wanneer er geen uur ingevuld is. */
  time: string | null;
  /** Hoe lang het duurt, in minuten; null of afwezig voor drie uur (december 2026). */
  duration?: number | null;
};

/** Wat iemand op een dag van de blok wil doen; voorbij en niet afgevinkt = in te halen. */
export type AppPlanningTask = {
  id: string;
  date: string;
  /** null voor een taak die bij geen vak in het bijzonder hoort. */
  subject: string | null;
  subjectLabel: string | null;
  title: string;
  done: boolean;
};

/**
 * De blokkalender van Burgieclan (het tabblad Blok in de planner): examens,
 * per dag wat je wil doen, en vrije dagen. Die vult iemand zelf in; er wordt
 * niets voor hem gepland, en ze werkt ook zonder lessenrooster. De studietimer
 * van Burgieclan staat er niet bij: in de app is dat Samen blokken.
 */
export type AppPlanningBlock = {
  exams: AppPlanningExam[];
  tasks: AppPlanningTask[];
  freeDays: string[];
};

/**
 * Een eigen, privé item in de planning: een afspraak die bij geen vak en geen
 * VTK-evenement hoort ("tandarts", "verjaardag mama"). Het staat op vtk.be en
 * niet op Burgieclan, en enkel de eigenaar ziet het. Eén dag; `startMin` en
 * `endMin` zijn minuten sinds middernacht op `date` (0 en 1440 bij `allDay`).
 */
export type AppPlanningPersonal = {
  id: string;
  title: string;
  location: string | null;
  note: string;
  date: string;
  allDay: boolean;
  /** "HH:MM", null bij een hele dag. */
  start: string | null;
  end: string | null;
  startMin: number;
  endMin: number;
};

export type AppPlanningPersonalInput = {
  title: string;
  location: string | null;
  note: string;
  date: string;
  allDay: boolean;
  /** Verplicht zonder `allDay`; `end` ligt na `start`, op dezelfde dag. */
  start: string | null;
  end: string | null;
};

export type AppPlanning = {
  /**
   * `false` wanneer deze site niet met Burgieclan gekoppeld is (geen
   * `BURGIECLAN_API_URL` of geheim). De app toont de planning dan niet.
   */
  available: boolean;
  /** Een lessenrooster gekoppeld. Zonder is de rest leeg en toont de app de stap om te koppelen. */
  subscribed: boolean;
  /** Vandaag in Leuven, "YYYY-MM-DD", en het aantal minuten sinds middernacht. */
  today: string;
  now: number;
  /** ISO, of null voor de eerste geslaagde synchronisatie. */
  lastSync: string | null;
  /** Waarom de laatste synchronisatie met KU Leuven mislukte (in het Engels, van Burgieclan). */
  syncError: string | null;
  /** De abonnementslink van het lessenrooster, zoals ze bewaard is. */
  icsUrl: string | null;
  /** De geëxporteerde agenda: lessen zonder de verborgen, deadlines en VTK-evenementen. */
  feedUrl: string | null;
  /** Dezelfde link als `webcal://`, voor "Abonneren" in een agenda-app. */
  webcalUrl: string | null;
  /** De planning op Burgieclan zelf. */
  burgieclanUrl: string;
  subjects: { key: string; label: string }[];
  sessions: AppPlanningSession[];
  items: AppPlanningItem[];
  vtkEvents: AppPlanningVtkEvent[];
  /**
   * De blokkalender. Optioneel: een server van voor november 2026 stuurt ze
   * niet mee, en de app toont het tabblad Blok dan leeg.
   */
  block?: AppPlanningBlock;
  /** Je eigen privé items (sinds november 2026); een oudere server stuurt ze niet. */
  personal?: AppPlanningPersonal[];
  /**
   * Lessen van vrienden die je in je eigen planning zette. Ontbreekt het, dan kent
   * deze server geen vrienden en toont de app er niets van.
   */
  friendLessons?: AppPlanningFriendLesson[];
};

/**
 * Een les zoals een vriend ze ziet: waar en wanneer, en niets van wat iemand er
 * zelf mee deed (afgevinkt, verplicht).
 */
export type AppFriendSession = {
  uid: string;
  date: string;
  start: string;
  end: string | null;
  startMin: number;
  endMin: number;
  course: string;
  code: string | null;
  subject: string;
  type: string;
  location: string | null;
  people: string | null;
};

/** Een les van een vriend in jouw planning: één keer, of elke week op dat uur. */
export type AppPlanningFriendLesson = {
  id: string;
  friendId: string;
  friendName: string;
  weekly: boolean;
  sessions: AppFriendSession[];
};

/** `id` is die van de vriendschap, niet van het account. */
export type AppFriend = { id: string; name: string };

export type AppFriends = {
  friends: AppFriend[];
  /** Na het scannen van een code of een aanvaard verzoek: wie je net toevoegde. */
  added?: AppFriend;
  /**
   * Verzoeken die op jouw antwoord wachten, en die van jou die nog openstaan (een
   * geweigerd verzoek blijft voor de afzender openstaan). Ontbreken ze, dan kent
   * deze server geen verzoeken en toont de app er niets van.
   */
  incoming?: AppFriendRequest[];
  outgoing?: AppFriendRequest[];
};

/** Een vriendschapsverzoek; `id` is die van het verzoek, niet van het account. */
export type AppFriendRequest = { id: string; name: string; createdAt: string };

/**
 * Een lid uit `GET /vrienden/zoek?q=`. `ref` is ondertekend en vervalt na een uur:
 * een account-id gaat nooit naar buiten. Met `ref` stuur je een verzoek
 * (`POST /vrienden/verzoeken`); bij `received` staat ook het verzoek dat op je wacht.
 */
export type AppFriendCandidate = {
  ref: string;
  name: string;
  status: "none" | "friend" | "sent" | "received";
  requestId?: string;
};
export type AppFriendSearch = { results: AppFriendCandidate[] };

/** De inhoud van je eigen QR-code; ze vervalt, dus haal op tijd een nieuwe. */
export type AppFriendCode = { code: string; expiresAt: string };

/**
 * `GET /vrienden/link` (of `null` zolang je er geen maakte) en `POST /vrienden/link`:
 * een link voor in een groepschat. Wie hem opent en bevestigt, wordt je vriend. Een
 * nieuwe link maken zet de vorige uit.
 */
export type AppFriendLink = { url: string; expiresAt: string };
/** `GET /vrienden/uitnodiging/:code`: van wie de link is, voor je bevestigt. */
export type AppFriendInvite = { name: string; alreadyFriends: boolean };

/** Foutcodes van `POST /vrienden` en de routes onder `/vrienden/verzoeken`. */
export type AppFriendError =
  | "CODE_INVALID"
  | "CODE_EXPIRED"
  | "OWN_CODE"
  | "TOO_MANY_FRIENDS"
  // Enkel bij verzoeken: te veel die nog openstaan, of een verzoek dat er niet (meer) is.
  | "TOO_MANY_REQUESTS"
  | "REQUEST_NOT_FOUND";

/** Het lessenrooster van een vriend, zonder de lessen die hij verborg. */
export type AppFriendTimetable = {
  id: string;
  /** `false`: deze vriend heeft (nog) geen lessenrooster gekoppeld. */
  subscribed: boolean;
  sessions: AppFriendSession[];
};

/** Een vak bij een examen of een taak: "course:<id>" of "name:<naam>". */
/** `duration` in minuten, null voor drie uur; weggelaten blijft wat er was. */
export type AppPlanningExamInput = { subject: string; date: string; time: string | null; duration?: number | null };
/** `subject` null en een lege titel mag niet; een vak zonder titel wordt de naam van het vak. */
export type AppPlanningTaskInput = { date: string; subject: string | null; title: string };

/**
 * Eén wijziging aan de planning (`POST /planning/operations`). Dezelfde
 * operaties als op Burgieclan; elke operatie antwoordt met de hele `AppPlanning`.
 */
export type AppPlanningOperation =
  | { op: "done" | "hide" | "mandatory"; uid: string; value: boolean }
  | { op: "keepOnly"; uid: string }
  | { op: "addRule"; uid: string; action: "hide" | "mandatory" }
  | { op: "removeRule"; id: string }
  | { op: "itemDone"; id: string; value: boolean }
  | { op: "deleteItem"; id: string }
  | {
      op: "addItem";
      item: {
        subject: string;
        kind: "deadline" | "mandatory";
        title: string;
        date: string;
        time: string | null;
        end: string | null;
        note: string;
      };
    }
  | { op: "addVtkEvent" | "removeVtkEvent"; vtkEventId: string }
  // De blokkalender (sinds november 2026).
  | { op: "addExam"; exam: AppPlanningExamInput }
  | { op: "updateExam"; id: string; exam: AppPlanningExamInput }
  | { op: "deleteExam"; id: string }
  | { op: "addTask"; task: AppPlanningTaskInput }
  | { op: "updateTask"; id: string; task: AppPlanningTaskInput }
  | { op: "deleteTask"; id: string }
  | { op: "taskDone"; id: string; value: boolean }
  /** Zet elke taak die voorbij is en niet afgevinkt, op `date`. */
  | { op: "catchUp"; date: string }
  | { op: "freeDay"; date: string; value: boolean }
  // Je eigen privé items. Die bewaart vtk.be zelf; Burgieclan ziet ze niet.
  | { op: "addPersonal"; item: AppPlanningPersonalInput }
  | { op: "updatePersonal"; id: string; item: AppPlanningPersonalInput }
  | { op: "deletePersonal"; id: string }
  // Een les van een vriend in je eigen planning; ook die bewaart vtk.be zelf.
  | { op: "addFriendLesson"; friendId: string; uid: string; weekly: boolean }
  /** Met `uid` enkel die ene week van een wekelijkse les, anders helemaal. */
  | { op: "removeFriendLesson"; id: string; uid: string | null };

// -----------------------------------------------------------------------------
// Beheer: de admin in de app, voor wie er toegang toe heeft
// -----------------------------------------------------------------------------

/**
 * Een onderdeel van de admin. `url` is absoluut: de app opent het in een
 * WebView zonder de kop en de voet van de site (`html[data-vtk-app]`), met de
 * sessie die ze al heeft. Een extern adres (`external`) opent in de browser.
 */
export type AppAdminLink = {
  key: string;
  label: string;
  url: string;
  external: boolean;
  /**
   * Het pictogram uit de zijbalk van /admin als `<svg>`-tekst (24x24, lijn in
   * `currentColor`); zie `lib/admin-nav-icons.tsx`. Ontbreekt bij een oudere server.
   */
  icon?: string;
};

/** Dezelfde groepen en volgorde als de zijbalk op /admin, gefilterd op jouw rechten. */
export type AppAdminSection = {
  key: string;
  /** `null` voor een los item zonder groep. */
  label: string | null;
  /** Het pictogram van de groep, zoals bij `AppAdminLink.icon`; `null` zonder groep. */
  icon?: string | null;
  links: AppAdminLink[];
};

/** Een tegel van het dashboard: gedeeld, van je post, of je eigen. */
export type AppAdminTile = {
  id: string;
  label: string;
  url: string;
  external: boolean;
  /**
   * Het pictogram als SVG-pad (24x24, lijn van 1.6), zoals het dashboard het
   * tekent; de set is eigen aan de site en zit niet in lucide.
   */
  iconPath: string;
  /** De chip van de tegel, in de kleur die de maker koos uit het palet van de site. */
  chip: { background: string; foreground: string };
  /** Een geüpload logo in plaats van het pictogram, of null. */
  imageUrl: string | null;
  /** "Voor iedereen", de naam van je post, of "Van jou". */
  section: string;
  /** Waar de sectie vandaan komt: het bolletje voor de kop is navy, geel of grijs. */
  sectionKind?: "global" | "group" | "own";
  /** "door beheerders ingesteld", "jouw post", "alleen jij ziet deze". */
  sectionHint?: string;
  /** De host van de link, gedempt onder de naam, zoals op het dashboard. */
  host?: string;
};

/** Een resultaat dat je post nog naar het bestuursorgaan moet brengen. */
export type AppAdminBoDue = {
  post: string;
  activity: string;
  /** "budget op BO 3 · 12 dagen open", zoals op het dashboard. */
  detail: string;
  /** Het rekenblad in Drive, of Mijn budgetten. */
  url: string;
};

export type AppAdminDashboard = {
  /** De admin zelf, voor "Openen op de site". */
  adminUrl: string;
  /** Snelkoppelingen aanpassen (/admin/dashboard-tiles). */
  tilesUrl?: string;
  /** Deze persoon mag de voordeur op afstand openen (`door.remoteOpen`). */
  canOpenDoor: boolean;
  tiles: AppAdminTile[];
  boDue: AppAdminBoDue[];
  sections: AppAdminSection[];
};

// -----------------------------------------------------------------------------
// Beheer van de uitleendienst
// -----------------------------------------------------------------------------

/** Een regel van het overzicht van logistiek.vtk.be/beheer: een taak met haar aantal. */
export type AppLogisticsTask = {
  key: string;
  label: string;
  hint: string;
  count: number;
  /** De pagina waar je ze afhandelt, absoluut. */
  url: string;
  /** Geel gemarkeerd wanneer er iets te doen is. */
  urgent: boolean;
};

/** Iets van vandaag: een afhaling, iets dat terugkomt, of een rit. */
export type AppLogisticsEntry = {
  key: string;
  kind: "pickup" | "return" | "ride";
  title: string;
  /** De post die het vroeg, of de naam van de aanvrager. */
  who: string;
  /** Wat er meegaat, of het voertuig en de chauffeur. */
  detail: string;
  url: string;
};

/** Een grote knop bovenaan voor wat je met een telefoon in de loods doet. */
export type AppLogisticsShortcut = {
  key: "scan" | "logikot" | "planning" | "calendar";
  label: string;
  url: string;
};

export type AppLogisticsAdmin = {
  /** Het overzicht van het beheer op de site. */
  adminUrl: string;
  shortcuts: AppLogisticsShortcut[];
  tasks: AppLogisticsTask[];
  /** "di 22 december", al gekozen in je taal. */
  todayLabel: string;
  today: AppLogisticsEntry[];
  /** De zijbalk van logistiek.vtk.be/beheer, zonder het overzicht zelf. */
  sections: AppAdminSection[];
};

/** Waarom de deur niet openging; dezelfde codes als `openDoorRemoteAction`. */
export type AppDoorErrorCode = "not_configured" | "unreachable" | "pi_error";

// -----------------------------------------------------------------------------
// Transportplanning van Logistiek
// -----------------------------------------------------------------------------

export type AppTransportVehicle = {
  id: string;
  name: string;
  /** De bestelwagen vraagt een chauffeur met dat rijbewijs; de bakfiets geen chauffeur. */
  needsDriver: boolean;
  /**
   * De arcering van dit voertuig in de planning (`diagonal`, `vertical`, `dots`,
   * `grid`), of null. De vulkleur is de chauffeur, het patroon het voertuig.
   */
  pattern?: "diagonal" | "vertical" | "dots" | "grid" | null;
};

export type AppTransportStatus = "REQUESTED" | "APPROVED" | "COMPLETED";

/**
 * Eén rit, met wat een post erover hoort te weten. **Geen** telefoonnummers,
 * ophaaladres of nota's: die zijn van een persoon of het werkblad van Logistiek
 * (zie `transportWeekForPraesidium` in apps/logistiek).
 */
export type AppTransportTrip = {
  id: string;
  vehicleId: string;
  start: string;
  end: string;
  status: AppTransportStatus;
  /** "HEEN" of "TERUG" bij een rit in twee delen, anders null. */
  leg: "HEEN" | "TERUG" | null;
  /** De naam van het evenement, of het doel als er geen evenement is. */
  title: string;
  purpose: string | null;
  cargo: string | null;
  destination: string | null;
  /** De post die de rit aanvroeg, of de naam van een externe aanvrager. */
  requester: string | null;
  /** Wie de aanvraag indiende. */
  submittedBy: string | null;
  driver: string | null;
  /** "AH": het bolletje in het blok. */
  driverInitials?: string | null;
  /**
   * De kleuren van de chauffeur zoals logistiek.vtk.be ze tekent: de vulling van
   * het blok en de donkerdere toon van het bolletje. Zonder chauffeur het
   * neutrale grijs en null.
   */
  fill?: string;
  tone?: string | null;
  helpers: string[];
  /** Deze rit is van jou of van je post. */
  mine: boolean;
};

export type AppTransportWeek = {
  /** Maandag van de week, "YYYY-MM-DD" in Brussel. */
  weekStart: string;
  /** Het ISO-weeknummer, voor "Week 48". */
  weekNumber?: number;
  vehicles: AppTransportVehicle[];
  trips: AppTransportTrip[];
  /** logistiek.vtk.be/vervoer, om een rit aan te vragen of te wijzigen. */
  logistiekUrl: string;
};

// -----------------------------------------------------------------------------
// Burgieclan: je vakken en hun documenten
// -----------------------------------------------------------------------------

export type AppBurgieclanCourse = {
  id: number;
  code: string;
  name: string;
  credits: number | null;
  /** Zoals Burgieclan ze kent, bv. ["Semester 1"]. */
  semesters: string[];
  professors: string[];
  documentCount: number;
  favorite: boolean;
  /** De vakpagina op Burgieclan, om iets op te laden of te bespreken. */
  url: string;
};

export type AppBurgieclanDocument = {
  id: number;
  name: string;
  category: string;
  /** Academiejaar, bv. "2024 - 2025". */
  year: string | null;
  author: string | null;
  fileSize: number | null;
  hasFile: boolean;
  /** Nog niet goedgekeurd; enkel zichtbaar omdat het van jou is. */
  underReview: boolean;
  createdAt: string;
};

export type AppBurgieclanCourses = {
  /** `false` wanneer deze site niet met Burgieclan gekoppeld is. */
  available: boolean;
  courses: AppBurgieclanCourse[];
  /** Burgieclan zelf. */
  burgieclanUrl: string;
};

export type AppBurgieclanComment = {
  id: number;
  content: string;
  /** Academiejaar waarover het gaat, bv. "2024 - 2025". */
  year: string | null;
  /** Null wanneer de schrijver anoniem bleef. */
  author: string | null;
  createdAt: string;
  /** Stemmen voor min stemmen tegen. */
  score: number;
};

/** Eén rubriek van de vakevaluatie, zoals op de vakpagina van Burgieclan. */
export type AppBurgieclanEvaluationSection = {
  id: number;
  name: string;
  description: string | null;
  /** Met sterren (1 tot 5); anders enkel opmerkingen. */
  rated: boolean;
  lowLabel: string | null;
  highLabel: string | null;
  /** `average` is null onder het minimum aantal scores, zoals op Burgieclan. */
  recent: { average: number | null; count: number };
  allTime: { average: number | null; count: number };
  comments: AppBurgieclanComment[];
};

export type AppBurgieclanEvaluations = {
  /** De academiejaren die als "recent" tellen. */
  recentYears: string[];
  sections: AppBurgieclanEvaluationSection[];
};

export type AppBurgieclanCourseDetail = {
  course: AppBurgieclanCourse;
  documents: AppBurgieclanDocument[];
  /** Optioneel: een oudere server stuurt geen evaluaties. */
  evaluations?: AppBurgieclanEvaluations;
};

/** Een link naar het bestand, tien minuten geldig. */
export type AppBurgieclanFile = { url: string; expiresInMinutes: number };

// -----------------------------------------------------------------------------
// Cursusdienst (cudi.vtk.be): reserveren en je bestellingen
// -----------------------------------------------------------------------------

/**
 * Iets wat eerst op cudi zelf moet gebeuren: de voorwaarden aanvaarden (een
 * juridische stap, dus in een WebView op cudi), of de kring heeft de shop
 * dichtgezet.
 */
export type AppCudiGate = { kind: "TERMS" | "SHOP_HIDDEN"; url: string };

export type AppCudiOrdering = {
  open: boolean;
  /** Waarom er nu niet besteld kan worden, of null. */
  message: string | null;
  /** ONSITE_ONLY: betalen bij het afhalen. ONLINE_ONLY: meteen online. BOTH: de student kiest. */
  paymentMode: "ONSITE_ONLY" | "ONLINE_ONLY" | "BOTH";
  onlineCheckout: boolean;
};

export type AppCudiArticleMine = {
  kind: "ASSIGNED" | "BOOKED" | "SOLD";
  quantity: number;
  pickupDeadline: string | null;
};

export type AppCudiArticle = {
  id: string;
  title: string;
  author: string | null;
  publisher: string | null;
  type: string;
  /** Wat jij betaalt, met ledenkorting als je lid bent. */
  price: number;
  listPrice: number;
  memberPrice: boolean;
  mandatory: boolean;
  /** Null wanneer de kring de voorraad niet toont. */
  stock: { label: string; tone: "green" | "amber" | "red" } | null;
  /** Er ligt nu een exemplaar klaar; anders kom je op de wachtlijst. */
  availableNow: boolean;
  orderable: boolean;
  note: string | null;
  coverUrl: string | null;
  /**
   * Hoeveel je er nog kan reserveren: het maximum van cudi per student per
   * academiejaar, min wat je al had. Optioneel voor een oudere cudi.
   */
  maxQuantity?: number;
  /** Wat je dit academiejaar al met dit artikel deed. */
  mine: AppCudiArticleMine[];
};

export type AppCudiCatalog = {
  available: boolean;
  gate: AppCudiGate | null;
  ordering: AppCudiOrdering;
  /** De zoekterm waarop gefilterd is (`?q=`), of null. */
  query?: string | null;
  /** Gezocht in het hele aanbod; anders enkel in de vakken van je profiel. */
  searchedAll?: boolean;
  /** Je vakken op cudi; zonder vakken is er enkel algemeen materiaal. */
  hasProfileSubjects: boolean;
  /** De pagina op cudi om je vakken aan te duiden. */
  subjectsUrl: string;
  subjects: { id: string; code: string | null; name: string; articles: AppCudiArticle[] }[];
  general: { type: string; articles: AppCudiArticle[] }[];
};

export type AppCudiOrderStatus = "POS_COMPLETED" | "ONLINE_PAID" | "READY" | "PENDING" | "EXPIRED" | "CANCELLED";

export type AppCudiOrderLine = {
  id: string;
  title: string;
  quantity: number;
  price: number;
  /** BOOKED (wachtlijst), ASSIGNED (ligt klaar), SOLD, CANCELLED, EXPIRED, ... */
  status: string;
  pickupDeadline: string | null;
  cancelable: boolean;
};

export type AppCudiOrder = {
  id: string;
  number: number;
  createdAt: string;
  status: AppCudiOrderStatus;
  /** Vraagt nog iets van je: afhalen, afrekenen of wachten op levering. */
  open: boolean;
  total: number;
  paidOnline: boolean;
  membershipFee: number | null;
  lines: AppCudiOrderLine[];
};

export type AppCudiOverview = {
  /** `false` wanneer deze site niet met cudi gekoppeld is. */
  available: boolean;
  gate: AppCudiGate | null;
  ordering: AppCudiOrdering;
  orders: AppCudiOrder[];
  /** De openingsuren van deze week, zoals op Home. */
  hours: AppServiceStatus | null;
  shopUrl: string;
};

export type AppCudiOrderInput = {
  items: { articleId: string; quantity: number }[];
  paymentChoice?: "ONSITE" | "ONLINE";
};

export type AppCudiOrderResult =
  | {
      ok: true;
      orderId: string;
      nextStep: "DONE" | "CHECKOUT_ONLINE";
      /** Bij `CHECKOUT_ONLINE`: de betaalpagina, te openen in de browser. */
      checkoutUrl: string | null;
      items: { articleId: string; title: string; quantity: number; price: number; status: "ASSIGNED" | "BOOKED" }[];
    }
  | {
      ok: false;
      code: "ARTICLES_UNAVAILABLE" | "NOT_IN_PROFILE_SUBJECTS" | "OUT_OF_STOCK" | "PAYMENT_CHOICE_REQUIRED" | "REJECTED";
      message: string;
      articleIds: string[];
    };

export type AppCudiCancelResult = { ok: true } | { ok: false; code: string; message: string };

/** Een tijdslot om af te halen, zoals op *Tijdslot reserveren* bij cudi. */
export type AppCudiTimeslot = {
  id: string;
  start: string;
  end: string;
  taken: number;
  capacity: number;
  full: boolean;
  mine: boolean;
  /** Je hebt al een ander slot die dag, en de cursusdienst laat er maar één toe. */
  blockedByOtherSlot: boolean;
};

export type AppCudiTimeslots = {
  available: boolean;
  gate: AppCudiGate | null;
  /** De cursusdienst werkt met tijdsloten. Anders kom je gewoon binnen tijdens de uren. */
  enabled: boolean;
  oneTimeslotPerDay: boolean;
  /** Vanaf zoveel uur voor de start staat een reservatie vast; 0 is altijd vrij te geven. */
  cutoffHours: number;
  mine: { registrationId: string; timeslotId: string; start: string; end: string; cancelable: boolean }[];
  /** Per dag ("YYYY-MM-DD"), in volgorde. */
  days: { date: string; slots: AppCudiTimeslot[] }[];
};

export type AppCudiTimeslotResult =
  | ({ ok: true } & AppCudiTimeslots)
  | { ok: false; code: "NOT_FOUND" | "PASSED" | "FULL" | "SAME_DAY" | "ALREADY" | "CUTOFF"; message: string };


// -----------------------------------------------------------------------------
// Alma
// -----------------------------------------------------------------------------

/**
 * De Alma's, zoals alma.be ze toont (de vier op campus Arenberg, en met
 * `?alle=1` ook Alma 1, Alma 2 en Gasthuisberg): het menu van een dag
 * en de uren van de komende week. Alma heeft geen API; de site leest hun pagina's
 * (`lib/alma/`) en bewaart ze een half uur. Iedereen mag dit zien, ook zonder
 * account.
 */
export type AppAlmaDish = {
  id: string;
  name: string;
  /**
   * In eurocent: studenten en personeel van KU Leuven, andere studenten, andere
   * klanten. `null` waar Alma die prijs niet vermeldt; gratis is 0.
   */
  prices: { kuleuven: number | null; student: number | null; other: number | null };
  diet: "vegan" | "vegetarian" | "meat" | null;
  /** "Gevogelte", "Rund", "Vis", ... zoals Alma het schrijft, of `null`. */
  protein: string | null;
  /** De klimaatimpact die Alma bij een gerecht zet. */
  climate: "very-low" | "low" | "medium" | "high" | null;
  imageUrl: string | null;
  /**
   * Hoe studenten het vonden (december 2026). Enkel bij wat wisselt: de warme
   * maaltijden en de soep, geen gratis extra. Ontbreekt bij een oudere server.
   */
  rating?: AppAlmaRating | null;
};

/**
 * De score van een Alma-gerecht, op vijf. Herkend aan de Nederlandse naam
 * (`key`), want de id van alma.be geldt maar voor één menu op één dag; zo telt
 * "Spaghetti bolognaise" van vorige week mee, ook voor wie de app in het Engels
 * heeft.
 */
export type AppAlmaRating = {
  key: string;
  /** Het gemiddelde, of `null` zolang er minder dan `ALMA_RATING_MIN` scores zijn. */
  average: number | null;
  count: number;
  /** Jouw score, 1 tot 5; `null` zonder score of zonder login. */
  mine: number | null;
  /**
   * Of dit menu te scoren valt. Sinds 18 december 2026 altijd: een score hoort bij
   * het gerecht en niet bij de dag. Blijft staan voor een oudere app.
   */
  open: boolean;
};

/**
 * Vanaf zoveel scores toont een gerecht een gemiddelde. Sinds 10 december 2026 één:
 * met vijf zag niemand dat er gescoord kon worden, want onder vijf stond er niets.
 */
export const ALMA_RATING_MIN = 1;

/** `POST /api/app/v1/alma/score`. Score 0 wist je score. */
export type AppAlmaRatingInput = {
  restaurant: AppAlmaRestaurant["slug"];
  /** De dag van het menu, `YYYY-MM-DD`. */
  date: string;
  dishId: string;
  score: number;
};

export type AppAlmaMenuSection = {
  /** "Warm buffet", "Soep", "Broodjes", ... */
  title: string;
  /** "Maaltijd I", "Optioneel", ...; `null` voor een sectie zonder groepen. */
  groups: { title: string | null; dishes: AppAlmaDish[] }[];
};

export type AppAlmaRestaurant = {
  slug: "alma-3" | "alma-quadrivium" | "de-moete" | "esat2" | "alma-1" | "alma-2" | "alma-gasthuisberg";
  name: string;
  /** Korter, voor een pil of een smalle regel: "QDV". */
  shortName: string;
  address: string | null;
  location: { lat: number; lng: number } | null;
  /** De pagina op alma.be. */
  url: string;
  openNow: boolean;
  /** Eén regel: "tot 14:00", "opent 17:30", "morgen 10:00", "gesloten". */
  detail: string;
  /** De vensters van vandaag, alle soorten samen, in minuten sinds middernacht. */
  today: AppHoursWindow[];
  /** Per soort aanbod ("Warme maaltijden", ...) de komende zeven dagen. */
  hours: { kind: string; days: { date: string; windows: AppHoursWindow[] }[] }[];
  /** De dag waarvan `menu` het menu is, of `null` wanneer er geen is. */
  menuDate: string | null;
  menu: AppAlmaMenuSection[];
  /** De pagina kon niet opgehaald of gelezen worden; toon dan geen "gesloten". */
  unavailable: boolean;
};

export type AppAlma = {
  /** De gevraagde dag, of vandaag in Brussel. */
  date: string;
  /** De dagen waarvoor minstens één Alma een menu heeft, oplopend. */
  dates: string[];
  restaurants: AppAlmaRestaurant[];
};

// -----------------------------------------------------------------------------
// Bibliotheken
// -----------------------------------------------------------------------------

/**
 * De bibliotheken van KU Leuven in Leuven waar je een plaats reserveert in KURT,
 * met hoeveel mensen er nu binnen zijn. KU Leuven Bibliotheken telt dat aan de
 * deur en toont het op hun eigen pagina's (bib.kuleuven.be/agora); de site leest
 * dezelfde bron (`lib/bib/`) en bewaart ze een minuut. Iedereen mag dit zien,
 * ook zonder account.
 */
export type AppLibrary = {
  /** De afkorting bij KU Leuven Bibliotheken: "cba", "agora", ... */
  id: string;
  name: string;
  /** Korter, voor een smalle regel: "CBA", "AGORA". */
  shortName: string;
  /** Deze bibliotheek in KURT, om er een plaats te reserveren. */
  kurtUrl: string;
  /** De pagina op bib.kuleuven.be. */
  url: string;
  /** Een foto van de bib, van bib.kuleuven.be; `null` als er geen is. Optioneel voor een oudere server. */
  imageUrl?: string | null;
  /** Hoeveel mensen er nu binnen zijn; `null` wanneer dat niet bekend is. */
  occupancy: number | null;
  /** Het aantal zitplaatsen; `null` wanneer dat niet bekend is. */
  capacity: number | null;
  openNow: boolean;
  /** Eén regel: "tot 22:00", "opent 08:30", "morgen 08:30", "gesloten". */
  detail: string;
  /** De vensters van vandaag, in minuten sinds middernacht. */
  today: AppHoursWindow[];
  /**
   * De uren van vandaag en de dagen erna, tot twee weken ver, in minuten sinds
   * middernacht. Een dag zonder vensters is gesloten; een dag waarvan de bib de
   * uren nog niet kent, ontbreekt. Optioneel voor een oudere server.
   */
  days?: { date: string; windows: AppHoursWindow[] }[];
  /** De bron kon niet gelezen worden; toon dan geen "gesloten" en geen 0. */
  unavailable: boolean;
};

export type AppLibraries = {
  libraries: AppLibrary[];
};

// -----------------------------------------------------------------------------
// Bus (De Lijn), bij "Naar huis"
// -----------------------------------------------------------------------------

/**
 * Een adres, voor de bus bij "Naar huis" (`GET /api/app/v1/bus/adressen?q=`): je
 * kot of thuis. De bussen zoekt de server dan bij elke halte binnen wandelafstand.
 */
export type AppBusAddress = {
  /** "Naamsestraat 80, 3000 Leuven". */
  name: string;
  lat: number;
  lon: number;
};

export type AppBusAddresses = { addresses: AppBusAddress[] };

/**
 * Eén bus van een halte naar een andere (`GET /api/app/v1/bus/ritten`). De tijden
 * zijn ISO-instants; `departs` en `arrives` zijn wat De Lijn nu verwacht
 * (realtime, ongeveer twee uur vooruit), de `Planned` wat in de dienstregeling
 * staat. Zie `lib/delijn` op de site.
 */
export type AppBusRide = {
  /** Vast per rit en per dag, om een keuze te onthouden. */
  id: string;
  /** Het lijnnummer zoals op de bus: "2". */
  line: string;
  /** Waar de bus naartoe rijdt: "Leuven Engels Plein". */
  headsign: string;
  /** De halte waar je instapt: "Heverlee Kantineplein". */
  from: string;
  /** De halte waar je uitstapt: "Leuven Station perron 9". */
  to: string;
  departs: string;
  departsPlanned: string;
  arrives: string;
  arrivesPlanned: string;
  /** Of `departs` van een bus komt die nu rijdt, en niet uit de dienstregeling. */
  realtime: boolean;
  cancelled: boolean;
  /**
   * Minuten wandelen tussen het adres en de halte aan die kant (`from` als je van
   * een adres vertrekt, `to` als je naar een adres gaat); 0 zonder adres.
   */
  walk: number;
  /**
   * De kleuren van de lijn zoals op de bus en aan de halte (lijn 2 geel met zwart,
   * december 2026). Optioneel voor een oudere server, en `null` wanneer De Lijn
   * ze niet gaf.
   */
  color?: AppBusLineColor | null;
  /** Waar de halte van `from` en `to` ligt, voor de kaart. Optioneel voor een oudere server. */
  fromAt?: AppPoint | null;
  toAt?: AppPoint | null;
  /**
   * Om de rit op de kaart te tonen, met al haar haltes (`GET /api/app/v1/bus/rit?ref=`).
   * Ondoorzichtig; optioneel voor een oudere server.
   */
  ref?: string;
};

/** Een halte van een rit, met wanneer de bus er is. */
export type AppBusRideStop = {
  /** `3_307055`. */
  key: string;
  name: string;
  at: AppPoint | null;
  planned: string;
  /** Wat De Lijn nu verwacht; zonder realtime gelijk aan `planned`. */
  expected: string;
};

/**
 * Eén rit van de halte waar je instapt tot waar je uitstapt (`GET /api/app/v1/bus/rit`),
 * december 2026: elke halte ertussen, en de weg van de bus als lijn (`path`: langs de
 * straat tussen twee haltes, of een rechte lijn waar dat een omweg zou zijn; De Lijn geeft
 * zelf geen vorm van een rit).
 */
export type AppBusRideDetail = {
  line: string;
  headsign: string;
  color: AppBusLineColor | null;
  realtime: boolean;
  stops: AppBusRideStop[];
  path: AppPoint[];
};

/** Te voet van een plek naar een andere, langs de straat (`GET /api/app/v1/bus/wandeling`). */
export type AppWalkRoute = {
  path: AppPoint[];
  meters: number;
  /** Naar boven afgerond, met drie minuten marge, zoals `walk` bij een rit. */
  minutes: number;
};

export type AppWalkRouteResult = { route: AppWalkRoute | null };

/** Een halte in de buurt (`GET /api/app/v1/bus/haltes`), met de lijnen die er stoppen. */
export type AppBusStop = {
  key: string;
  name: string;
  at: AppPoint;
  /** Minuten stappen langs de straat; `null` als dat niet te rekenen was. */
  walk: number | null;
  lines: { line: string; color: AppBusLineColor | null }[];
};

export type AppBusStops = { stops: AppBusStop[]; unavailable: boolean };

/** Een bus die aan een halte vertrekt (`GET /api/app/v1/bus/halte`). */
export type AppBusDeparture = {
  line: string;
  headsign: string;
  color: AppBusLineColor | null;
  planned: string;
  expected: string;
  realtime: boolean;
  cancelled: boolean;
  /** Om de rit vanaf deze halte op de kaart te tonen. */
  ref: string | null;
};

export type AppBusDepartures = { departures: AppBusDeparture[]; unavailable: boolean };

/** Een plek op de kaart. */
export type AppPoint = { lat: number; lon: number };

/** De kleuren van een buslijn, als `#RRGGBB`: het vlak, het nummer en de rand van het vlak. */
export type AppBusLineColor = { background: string; text: string; border: string };

/**
 * `unavailable`: De Lijn kon niet gelezen worden, of de site heeft geen sleutel.
 * Toon dan de treinen zonder bus, en geen "geen bussen".
 */
export type AppBusRides = { rides: AppBusRide[]; unavailable: boolean };

// -----------------------------------------------------------------------------
// Treinen (iRail), bij "Naar huis" en Treinen
// -----------------------------------------------------------------------------

/**
 * De treinen van een station naar een ander (`GET /api/app/v1/treinen`), december
 * 2026. De site vraagt ze aan iRail en houdt ze even bij, zodat honderd telefoons
 * op een vrijdag om vijf uur maar één keer vragen en een hapering van iRail niet
 * meteen een lege kaart is. `connection` is wat iRail geeft (`/connections`),
 * ongewijzigd: de app leest het zoals ze iRail zelf leest. `fetchedAt` zegt
 * hoe vers het is.
 */
export type AppTrainConnections = { connection: unknown[]; fetchedAt: string };

// -----------------------------------------------------------------------------
// Gebruik: hoe de app gebruikt wordt, voor Admin › Website › App
// -----------------------------------------------------------------------------

/**
 * Welk toestel en welke versie dit is. De app stuurt het mee met elk rapport;
 * de site bewaart enkel de laatste stand per installatie.
 *
 * `installId` is een willekeurige id die de app bij de eerste start maakt en
 * bewaart. Geen toestel-id van Apple of Google: een herinstallatie is dus een
 * nieuwe installatie, en de id zegt buiten deze site niets.
 */
export type AppUsageDevice = {
  installId: string;
  platform: "ios" | "android";
  /** "18.1", "15". */
  osVersion: string | null;
  /** Enkel op Android bekend ("Pixel 8"); iOS geeft het model niet zonder extra module. */
  deviceModel: string | null;
  /** De versie uit app.config.ts ("1.2.0"). */
  appVersion: string | null;
  runtimeVersion: string | null;
  /** De EAS Update die nu draait; null voor wat in de build zelf zat. */
  updateId: string | null;
  /** Het kanaal van EAS Update ("preview", "production"). */
  channel: string | null;
  /** Draait in Expo Go in plaats van in een eigen build. */
  expoGo: boolean;
  locale: AppLocale;
  /** Heeft de gebruiker meldingen toegestaan? null wanneer dat niet gevraagd is. */
  pushEnabled: boolean | null;
};

/**
 * Wat de app sinds het vorige rapport deed (`POST /api/app/v1/gebruik`). De app
 * stuurt er een bij de start, wanneer ze naar de achtergrond gaat en om de
 * minuut zolang er iets te melden is. Lukt het niet, dan probeert ze het met het
 * volgende rapport opnieuw; er gaat niets naar schijf.
 *
 * Een sessie is een stuk gebruik zonder pauze van een halfuur of langer. Ze
 * begint bij een koude start of wanneer de app na zo'n pauze terug op de
 * voorgrond komt.
 */
export type AppUsageReport = AppUsageDevice & {
  /** Willekeurig, gemaakt door de app aan het begin van de sessie. */
  sessionId: string;
  /** Wanneer de sessie begon (ISO). */
  sessionStartedAt: string;
  /** Seconden op de voorgrond sinds het vorige rapport. */
  activeSeconds: number;
  /**
   * Schermen die geopend werden, per routepatroon ("evenement/[id]",
   * "kalender:planning"), met hoe vaak. `tab` is de tab waarin het scherm stond.
   */
  screens: { screen: string; tab: string | null; views: number }[];
  /** Losse gebeurtenissen in de app zelf, zoals "push_open". */
  events: { kind: string; at: string }[];
};

export type AppUsageResult = { ok: true };

// -----------------------------------------------------------------------------
// Spelen: het weetje van de dag, de dagelijkse quiz en de minispellen
// -----------------------------------------------------------------------------

/**
 * De minispellen, met hoe hun score werkt. De spellen zelf draaien in de app; de
 * server kent enkel de sleutel, de richting en de grenzen, zodat een score die
 * niet kan bestaan nooit in een ranglijst belandt.
 *
 * - `order`: `high` (meer is beter, een aantal) of `low` (minder is beter, een tijd
 *   in milliseconden).
 * - `min`, `max`: wat een mens kan halen. Daarbuiten weigert de server.
 *
 * Een sleutel die een oudere app niet kent, laat ze weg. Een spel weghalen kan dus
 * zonder dat er iets breekt; een sleutel hernoemen niet.
 */
export const APP_GAMES = [
  { key: "rekenen", order: "high", min: 0, max: 120 },
  { key: "eenheden", order: "high", min: 0, max: 120 },
  { key: "poorten", order: "high", min: 0, max: 120 },
  { key: "binair", order: "high", min: 0, max: 120 },
  { key: "elementen", order: "high", min: 0, max: 120 },
  { key: "grafiek", order: "high", min: 0, max: 120 },
  { key: "tandwielen", order: "high", min: 0, max: 120 },
  { key: "hefboom", order: "high", min: 0, max: 120 },
  { key: "kraan", order: "high", min: 0, max: 400 },
  { key: "sorteerband", order: "high", min: 0, max: 1000 },
  { key: "schatten", order: "high", min: 0, max: 500 },
  { key: "relais", order: "low", min: 100, max: 5_000 },
  { key: "leidingen", order: "low", min: 4_000, max: 3_600_000 },
  { key: "zekeringen", order: "low", min: 2_000, max: 3_600_000 },
  { key: "magazijn", order: "low", min: 6_000, max: 3_600_000 },
  // December 2026: vijftien erbij. "weerstand" (de kleurcode) is weg; zijn
  // scores blijven in de databank staan maar tellen nergens meer.
  { key: "netwerk", order: "high", min: 0, max: 120 },
  { key: "afgeleiden", order: "high", min: 0, max: 120 },
  { key: "matrix", order: "high", min: 0, max: 120 },
  { key: "complex", order: "high", min: 0, max: 120 },
  { key: "reeksen", order: "high", min: 0, max: 120 },
  { key: "reacties", order: "high", min: 0, max: 120 },
  { key: "katrol", order: "high", min: 0, max: 120 },
  { key: "draaien", order: "high", min: 0, max: 120 },
  { key: "geheugen", order: "high", min: 0, max: 60 },
  { key: "blijde", order: "high", min: 0, max: 30 },
  { key: "binairo", order: "low", min: 8_000, max: 3_600_000 },
  { key: "laser", order: "low", min: 3_000, max: 3_600_000 },
  { key: "robot", order: "low", min: 2_000, max: 3_600_000 },
  { key: "si", order: "low", min: 8_000, max: 3_600_000 },
  { key: "stopwatch", order: "low", min: 0, max: 30_000 },
  // December 2026: Robotdokter. Acht rondes (drie robots om te herstellen, twee keer
  // zelf afstellen, drie keer zelf de robot zijn), elk 100 punten plus tot 50 voor
  // snelheid of een strakke afstelling.
  { key: "robotica", order: "high", min: 0, max: 1_200 },
  // 29 december 2026: negentien erbij, over landen, met typen, en een paar losse. `max` is wat
  // er echt te halen valt: het aantal rondes maal de punten per ronde.
  { key: "douane", order: "high", min: 0, max: 800 },
  { key: "puzzelstuk", order: "high", min: 0, max: 800 },
  { key: "vlaggenverf", order: "high", min: 0, max: 700 },
  { key: "rij", order: "high", min: 0, max: 15 },
  { key: "zever", order: "high", min: 0, max: 1_800 },
  { key: "pintje", order: "high", min: 0, max: 1_500 },
  { key: "pixelvlag", order: "high", min: 0, max: 500 },
  { key: "duim", order: "high", min: 0, max: 300 },
  // In kilometer: zes landen, elk hoogstens een halve wereldbol van Leuven.
  { key: "ver", order: "high", min: 0, max: 120_100 },
  { key: "lift", order: "high", min: 0, max: 400 },
  { key: "lief", order: "high", min: 0, max: 500 },
  { key: "boor", order: "high", min: 0, max: 600 },
  { key: "stadland", order: "high", min: 0, max: 405 },
  { key: "top10", order: "high", min: 0, max: 20 },
  { key: "kliekjes", order: "high", min: 0, max: 1_000 },
  { key: "kroegen", order: "high", min: 0, max: 300 },
  { key: "delen", order: "high", min: 0, max: 600 },
  { key: "wipper", order: "high", min: 0, max: 640 },
  { key: "vinger", order: "high", min: 0, max: 600 },
] as const;

export type AppGameKey = (typeof APP_GAMES)[number]["key"];
export type AppGameOrder = (typeof APP_GAMES)[number]["order"];

export function appGame(key: string): (typeof APP_GAMES)[number] | null {
  return APP_GAMES.find((game) => game.key === key) ?? null;
}

/** Is `a` beter dan `b` in dit spel? Gelijk is niet beter. */
export function betterGameScore(key: AppGameKey, a: number, b: number): boolean {
  return appGame(key)?.order === "low" ? a < b : a > b;
}

/** Het weetje van vandaag, al in de gekozen taal. */
export type AppFact = {
  /** `yyyy-mm-dd`, Brussel. */
  date: string;
  text: string;
  /** Het vakgebied, kort: "Bouwkunde", "Chemie". */
  topic: string;
};

/**
 * Eén regel in een ranglijst: jij of een vriend. `friendId` is de id van de
 * vriendschap (zoals in `AppFriend`), `null` voor jezelf: een account-id gaat
 * nooit naar buiten.
 */
export type AppBoardRow = {
  friendId: string | null;
  name: string;
  me: boolean;
  score: number;
  /** Enkel bij de quiz: hoelang je erover deed, voor wie even veel juist had. */
  seconds?: number | null;
};

/** Hoe jij en je vrienden de quiz van vandaag deden. */
export type AppQuizSummary = {
  date: string;
  questionCount: number;
  /** `null`: je begon nog niet. */
  mine: { answered: number; correct: number; finished: boolean; seconds: number | null } | null;
  /** Wie de quiz al uitspeelde, beste eerst. Jij staat erbij zodra je klaar bent. */
  board: AppBoardRow[];
};

/**
 * De periode van een ranglijst van de spelletjes: een beurt van de rotatie
 * (Admin › Website › App › Spelletjes), of zonder rotatie een week, van maandag
 * tot en met zondag. Beide `yyyy-mm-dd` in Brussel, `until` inbegrepen.
 */
export type AppGamePeriod = { from: string; until: string };

/**
 * Eén minispel in het overzicht: je beste score en de beste van je vrienden in
 * deze periode. De velden heten nog `week*` van toen de periode altijd een week
 * was; een oudere app leest ze zo.
 */
export type AppGameSummary = {
  game: AppGameKey;
  /** Je beste ooit, of `null`. */
  best: number | null;
  /** Je beste in deze periode (`AppGamePeriod`). */
  weekBest: number | null;
  /** De vriend die in deze periode het best deed, of `null`. */
  leader: AppBoardRow | null;
};

/**
 * Een uitdaging: de een speelt, en de ander speelt daarna exact hetzelfde spel
 * (`seed`). Wie beter doet, wint. Na `expiresAt` kan het niet meer.
 */
export type AppDuel = {
  id: string;
  game: AppGameKey;
  /** Het zaadje van het spel (0 tot 2^31), zodat jullie dezelfde opgaven krijgen. */
  seed: number;
  /** `challenger`: jij daagde uit. `opponent`: jij werd uitgedaagd. */
  role: "challenger" | "opponent";
  friendId: string;
  friendName: string;
  myScore: number | null;
  theirScore: number | null;
  status: "open" | "done" | "expired";
  /** Vanuit jou bekeken; `null` zolang het niet gespeeld is. */
  outcome: "won" | "lost" | "draw" | null;
  createdAt: string;
  expiresAt: string;
};

/**
 * Welke spelletjes de app vandaag toont. Dat stelt het bestuur in onder Admin ›
 * Website › App › Spelletjes: alles tegelijk, of een rotatie (bijvoorbeeld één
 * spel per twee dagen), met spelletjes die uit staan of altijd blijven staan.
 *
 * Het bepaalt wat er getoond wordt, niet wat er mag: een score of uitdaging voor
 * een spel dat net uit de rotatie viel, telt nog. Wie speelt terwijl de rotatie
 * om middernacht wisselt, verliest zo niets.
 */
export type AppGameLineup = {
  /** Wat de app toont, in deze volgorde. Een sleutel die de app niet kent, laat ze weg. */
  games: AppGameKey[];
  /** De eerste dag (`yyyy-mm-dd`, Brussel) met een andere keuze, of `null` zonder rotatie. */
  changesOn: string | null;
};

/**
 * Een spel dat op een eigen adres staat, als kaart onder Almadle (29 december 2026). Dat
 * stelt het bestuur in onder Admin › Website › App › Spelletjes; het eerste is Angela
 * Unleashed. De app opent `url` in de browser van het toestel en houdt geen score bij.
 */
export type AppFeaturedGame = {
  title: string;
  text: string;
  /** Altijd https. */
  url: string;
  /** De omslag, of `null`: dan toont de app een icoon. */
  imageUrl: string | null;
};

/** `GET /spel`: alles voor de sectie op Home en het scherm Spelen. */
export type AppSpel = {
  date: string;
  fact: AppFact;
  /** `null` zonder login. */
  quiz: AppQuizSummary | null;
  /** Zonder login leeg. Altijd voor alle spelletjes; wat er getoond wordt, zegt `lineup`. */
  games: AppGameSummary[];
  lineup: AppGameLineup;
  /** `null` wanneer er geen staat; ontbreekt bij een oudere site en in een oudere cache. */
  featured?: AppFeaturedGame | null;
  /** Open uitdagingen en die van de laatste week. */
  duels: AppDuel[];
  /** Zonder vrienden is er geen ranglijst en geen uitdaging; de app zegt dan hoe. */
  friendCount: number;
};

/** Een vraag zoals de app ze krijgt: zonder het antwoord. */
export type AppQuizQuestion = {
  index: number;
  topic: string;
  question: string;
  /** Vier mogelijkheden, door elkaar; welke juist is, zegt pas het antwoord. */
  options: string[];
};

/** Wat je op een vraag antwoordde. `choice` is `-1` wanneer de tijd op was. */
export type AppQuizAnswer = {
  choice: number;
  correct: boolean;
  /** De juiste mogelijkheid. */
  answer: number;
  explanation: string | null;
};

/** `GET` en `POST /spel/quiz`. `questions` is `null` tot je begint. */
export type AppQuiz = AppQuizSummary & {
  /** Zoveel seconden per vraag; daarna telt ze als fout. */
  secondsPerQuestion: number;
  questions: AppQuizQuestion[] | null;
  /** Per vraag wat je antwoordde, `null` waar je nog niet was. */
  answers: (AppQuizAnswer | null)[];
};

/** `POST /spel/quiz/antwoord`. */
export type AppQuizAnswerResult = AppQuizAnswer & { index: number; quiz: AppQuiz };

/** Zoveel regels toont het algemene klassement. */
export const SPEL_EVERYONE_ROWS = 30;

/**
 * `GET /spel/iedereen?bord=<spel>|quiz|almadle`: het algemene klassement (26 december 2026,
 * intake #58 en #69), de beste dertig van alle leden in dezelfde periode als de ranglijst met
 * je vrienden (de quiz en Almadle: vandaag). Een ander lid staat er met zijn voornaam en de
 * eerste letter van zijn achternaam; een vriend zoals in je eigen ranglijst.
 *
 * Iedereen staat er standaard in. `PUT /spel/iedereen` met `{ hidden: true }` haalt je uit elk
 * algemeen klassement; bij je vrienden blijf je staan.
 */
export type AppEveryoneBoard = {
  board: AppGameKey | "quiz" | "almadle";
  /** Beste eerst, hoogstens `SPEL_EVERYONE_ROWS`; de plaats is de index plus een. */
  rows: AppBoardRow[];
  /** Hoeveel leden er meetellen. */
  players: number;
  /** Je eigen plaats als je niet bij die eersten staat; anders `null`. */
  mine: { rank: number; row: AppBoardRow } | null;
  /** Je staat er zelf niet in, omdat je dat uitzette. */
  hidden: boolean;
};
export type AppEveryoneSetting = { hidden: boolean };

/** `GET /spel/scores/:spel` en het antwoord op `POST /spel/scores`. */
export type AppGameBoard = {
  game: AppGameKey;
  best: number | null;
  /** Je beste in deze periode. */
  weekBest: number | null;
  /** Jij en je vrienden, in deze periode, beste eerst. */
  board: AppBoardRow[];
  /** Sinds december 2026; een oudere server stuurt het niet. */
  period?: AppGamePeriod;
};

export type AppGameScoreResult = AppGameBoard & {
  /** Dit is je beste ooit. */
  record: boolean;
  /** Ook je beste van de periode, en dus wat in de ranglijst staat. */
  weekRecord: boolean;
};

/**
 * `POST /spel/scores/:spel/start`: een nieuwe poging (december 2026). Iedereen
 * speelt in een periode dezelfde reeks: je eerste poging is voor iedereen dezelfde
 * puzzel (`seed`), je tweede ook, enzovoort. Zo vergelijkt de ranglijst dezelfde
 * opgaven. Een poging die je niet afmaakt, is toch op: opnieuw beginnen geeft de
 * volgende, zodat niemand eerst kan kijken.
 */
export type AppGameAttempt = {
  game: AppGameKey;
  /** De hoeveelste in deze periode, vanaf 1. */
  attempt: number;
  /** Het zaadje van deze poging (0 tot 2^31). */
  seed: number;
  period: AppGamePeriod;
};

/**
 * Almadle in de app (21 december 2026): wie van jou en je vrienden (zie `AppBoardRow`) het
 * gerecht van vandaag het snelst raadde. De klok loopt vanaf het moment dat je het spel van die
 * dag voor het eerst opent (`POST /spel/almadle/start`), tot je raadt of je beurten op zijn
 * (`POST /spel/almadle`). Het spel zelf blijft bij almadle.be; vtk.be houdt enkel de tijd en
 * het aantal beurten bij, per lid en per dag.
 *
 * In `board` staat enkel wie het raadde: snelst eerst, bij gelijke tijd minder beurten.
 * `score` is daar het aantal beurten, `seconds` de tijd (`null` als de start niet aankwam;
 * die staan achteraan).
 */
export type AppAlmadleBoard = {
  /** `yyyy-mm-dd`, Brussel. */
  date: string;
  /** `null`: je opende het spel van die dag nog niet. */
  mine: { guesses: number | null; won: boolean | null; seconds: number | null; finished: boolean } | null;
  board: AppBoardRow[];
};

/** `POST /spel/almadle/start`. */
export type AppAlmadleStart = { date: string };

/** `POST /spel/almadle`: het einde van je spel van die dag. Enkel het eerste telt. */
export type AppAlmadleFinish = { date: string; guesses: number; won: boolean };

export const APP_SPEL_ERRORS = [
  "QUIZ_NOT_STARTED",
  "ALREADY_ANSWERED",
  "QUIZ_CLOSED",
  "UNKNOWN_GAME",
  "SCORE_OUT_OF_RANGE",
  "NOT_A_FRIEND",
  "DUEL_NOT_FOUND",
  "DUEL_PLAYED",
  "DUEL_EXPIRED",
  "TOO_MANY_DUELS",
  // Almadle: een dag die niet vandaag (of net gisteren) is, of een aantal beurten dat niet kan.
  "ALMADLE_CLOSED",
] as const;
export type AppSpelErrorCode = (typeof APP_SPEL_ERRORS)[number];
