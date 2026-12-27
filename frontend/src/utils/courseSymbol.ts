import type { Course } from '@/types/entities';
import {
    Accessibility,
    Anvil,
    Atom,
    AudioWaveform,
    BatteryCharging,
    Bone,
    BookMarked,
    BookOpen,
    Bot,
    Box,
    Brain,
    BrainCircuit,
    Briefcase,
    Building2,
    Calculator,
    Car,
    ChartLine,
    CircuitBoard,
    Clapperboard,
    CodeXml,
    Cog,
    Coins,
    Cpu,
    Database,
    Dna,
    Droplets,
    Dumbbell,
    Earth,
    Eye,
    FlaskConical,
    Gauge,
    Gem,
    Glasses,
    GraduationCap,
    Grid3x3,
    HardHat,
    HeartPulse,
    KeyRound,
    Landmark,
    Languages,
    Layers,
    Lightbulb,
    Magnet,
    Map as MapIcon,
    Mic,
    Microscope,
    Mountain,
    Network,
    Orbit,
    Pi,
    Plane,
    PlugZap,
    Presentation,
    Printer,
    Puzzle,
    Radiation,
    RadioTower,
    Ruler,
    Satellite,
    Scale,
    ScanLine,
    ShieldCheck,
    Sigma,
    SlidersHorizontal,
    Sun,
    Target,
    Thermometer,
    TrafficCone,
    Truck,
    UtilityPole,
    Volume2,
    Waypoints,
    Wind,
    Workflow,
    Wrench,
    Zap,
    type LucideIcon,
} from 'lucide-react';

/**
 * A symbol for every course, picked from words in its name, so nobody has to choose one and a
 * course the importer adds tomorrow has one at once. The patterns run over the Dutch and the
 * English title together, in lower case and without accents, and the first that matches wins: they
 * go from narrow to broad, so "nuclear energy" is not just "energy". A symbol that does not fit is
 * fixed by a rule higher up.
 */
const RULES: [LucideIcon, RegExp][] = [
    // Exceptions: names that a broader rule further down would claim first.
    [Puzzle, /geintegreerd probleem|integrated problem/],
    [Calculator, /berekeningen voor|calculations/],
    [Ruler, /architectuurontwerp|architectural design/],
    [Building2, /beton|concrete/],
    [Dumbbell, /sterkteleer|strength of mat|elasticit/],
    [Gauge, /kwaliteitscontrole|quality control/],
    [Briefcase, /operations strat|operational manag/],
    [RadioTower, /digitale en analoge comm|telecommunicatienetw/],
    [ChartLine, /visualisatie|visualisation|visualization|probabilist/],
    [Clapperboard, /multimedia/],
    [Cog, /werktuigkunde$|werktuigkunde \//],

    [Radiation, /kernenergie|nuclear|nucleair/],
    [Languages, /natuurlijke taal|natural language|engels in|frans in|nederlandse taal|taalverwerking/],
    [Mic, /spraak|speech|audio/],
    [Presentation, /expressievaardigheid|wetenschappelijk schrijven|wetenschapscommunicatie|scientific writing|communication skills/],
    [Volume2, /akoest|acoust|lawaai|noise/],
    [Lightbulb, /verlichting|lighting|optica|optics/],
    [KeyRound, /crypto/],
    [ShieldCheck, /beveiliging|security|privacy|veilige software|secure software|e-veiligheid/],
    [HardHat, /veiligheid|safety/],
    [Scale, /recht\b|law\b|deontolog|plichtenleer|ethiek|ethic|regelgev|regulat|intellectual property/],
    [Accessibility, /inclusief|inclusive|genderstud/],
    [Plane, /vliegtuig|aircraft|luchtvaart|aviation|helikopter|aerodynam|airworth/],
    [Satellite, /satell/],
    [Car, /voertuig|vehicle|electromobil|e-mobility/],
    [TrafficCone, /verkeer|traffic|transportsystem|transport systems/],
    [Bot, /robot/],
    [BrainCircuit, /machine learning|machinaal leren|neural|artificiele intel|artificial intel|reinforcement learn|door reinforcement|\bai\b|support vector|leren en redeneren|genetische algor|kennisrep|knowledge rep/],
    [Brain, /cognitie|brein|brain|psycholog|filosofie van de geest/],
    [Glasses, /virtue|virtual reality|computergrafiek|computer graphics|mens-machine|human-computer/],
    [Eye, /computer vision|beeldverwerk|image processing/],
    [ScanLine, /medische beeld|medical imag|medische apparat|medical equip/],
    [Dna, /bio-informat|bioinformat|biologische databank|macromolec|genetic/],
    [Microscope, /celbio|cell bio|cellul|weefsel|tissue|mechanobio/],
    [Bone, /orthoped|anatom|biomech|bewegingsst|implant|biomateri|organen/],
    [HeartPulse, /biomed|medisch|medical|menselijke syst|human system|gezondheid|biovloei/],
    [Earth, /sustainab|duurza|milieu|environmental|ecolog|ecodesign|levenscycl|life cycle|circula|recycl|globale uitd/],
    [Droplets, /water|hydro|sediment|bagger|dredg|hydraul|rivier/],
    [Wind, /turbomach|stromingsle|stromingsmech|fluidum|fluid mech|turbulen|ventilat|luchtverontr|tweefasen/],
    [Sun, /hernieuwb|renewable|new energy|nieuwe energie/],
    [BatteryCharging, /energieconversie en opslag|storage/],
    [Thermometer, /therm|warmte|heat|koeling|cooling/],
    [UtilityPole, /elektriciteitsnet|power system|electric power|elektrische netten|gasmarkt|distributiesyst|smart distrib|sterkstroom|hoogspann/],
    [CircuitBoard, /vermogenelektr|power electronics|elektronische bas|schakeling|circuits|analoge|analog/],
    [Cpu, /ic-ontwerp|geintegreerde elek|digitale elek|digital elec|chip|micro-elek|microelec|nano-elek|halfgeleid|semiconduct|computerarch|platform|processor|mems|micro-elektromech|embedded|parallelle comp|hardware/],
    [Magnet, /elektromagn|electromagn|magnetisme/],
    [RadioTower, /telecom|antenn|6g|mobiele netw|digitale en analoge comm|digitale comm|digital comm|signaalverwerking|signal proc|informatieoverdracht/],
    [AudioWaveform, /signal|signaal|wavelet|trilling|vibra|golven|waves|systeemident/],
    [Network, /netwerk|network|gedistrib|distributed|internet/],
    [Cog, /aandrijv|drive|machine-elem|machine elem|tribolog|mechatron|precisie|mechanische syst/],
    [Zap, /elektri|electri|elektro/],
    [SlidersHorizontal, /regeltech|control|systeemtheor|system theory|predict/],
    [Gauge, /sensor|meetsyst|meettech|meet-|measur|meten|metingen|testtech|kwaliteits|quality|onderhoud|maintenance|betrouwbaarh|reliab/],
    [Database, /gegevensbank|database|data ?min|big data|informatieontsl/],
    [ChartLine, /statist|kansrek|probab|data|proefopz|experimental design|experimenteel ontw|stochast/],
    [Workflow, /algorit|complexiteit|complexity/],
    [CodeXml, /programmer|programmeer|programmatuur|software|compiler|informatica|computerwet|computer science|besturingssyst|operating syst|declarat|modulair|beperking-geb|informatiesys|information sys|ict/],
    [Grid3x3, /lineaire algebra|linear algebra|eindige elem|finite el|matrix/],
    [Pi, /wiskund|mathem|analyse, deel|analysis, part|calculus|algebra|getalthe|functiele|functieleer|discrete|meetkunde|geometry|differentia/],
    [Sigma, /numeri|integratietech/],
    [Target, /optimal|optimis|optimiz|beslis|decision/],
    [Orbit, /kwantum|quantum|vaste-stof|solid state|astrofys/],
    [Atom, /natuurk|physics|fysica|atoom/],
    [Printer, /3d print|additive/],
    [FlaskConical, /proeftechn|experiment|chem|scheik|scheiding|separation|react|proces|polymere|bioconv|reolog|rheolog|transportversch|transport phen/],
    [Building2, /beton|concrete|staal|bouwk|gebouw|building|bouwmat|constructiecomp|draag|bouwfys|bouwen|bouwecon|vernieuwb|civil/],
    [Layers, /composi|composiet|polym|kunststof|plastics|laminat/],
    [Anvil, /metal|metaal|metalen|vormgev|forming|productiete|productiesys|productiemach|manufactur|verspan|poeder|omvorm/],
    [Gem, /material|materia|keram|ceram|adhes|breuk|fracture|surface|oppervlak/],
    [MapIcon, /stedenb|stedelijk|urban|stad\b|landschap|ruimtelijke|topogr|geomat/],
    [Mountain, /geotech|grond|soil|geolog|fundering/],
    [Ruler, /architect|vormleer|interieur|monument|ontwerpm|ontwerpth|detaill/],
    [Dumbbell, /sterkteleer|strength|elasticit|structu|constructie|stijf|schaalcon|mechanica|mechanics|dynamica|dynamics|beweging/],
    [Box, /productontw|product design|product dev|computationeel ontw/],
    [Truck, /logist|supply/],
    [Coins, /econom|accounting|financ|marketing/],
    [Briefcase, /manag|bedrijf|business|onderne|entrepr|stage|intern|leider|leadersh|organisatie|innovat|human resource|strateg|beroepspr/],
    [Landmark, /filosof|philos|wijsbeg|relig|sociolog|geschied|history|cultuur|theologie|spiritual|generale|lessen voor|transdisc|zingeving/],
    [Wrench, /p&o|p&d|project|probleemoplossen en|practicum|problem solving/],
    [BookMarked, /masterproef|thesis|capita|seminar|onderzoek|research/],
    [Waypoints, /modeller|modelling|simulat|systeem|system/],
    [PlugZap, /energie|energy/],
];

/** The bachelors have names of their own that say nothing about their subject. */
const PROGRAM_RULES: [LucideIcon, RegExp][] = [
    [Ruler, /architect|\barchi\b/],
    [Cog, /mechanical|werktuig/],
    [Wrench, /^bachelor|\bburgie\b/],
];

const normalize = (value: string) => value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

const known = new Map<string, LucideIcon | null>();

function match(text: string): LucideIcon | null {
    let symbol = known.get(text);
    if (symbol === undefined) {
        const plain = normalize(text);
        symbol = RULES.find(([, pattern]) => pattern.test(plain))?.[0] ?? null;
        known.set(text, symbol);
    }
    return symbol;
}

/** The symbol of a course; an open book when nothing in its name says what it is about. */
export function courseSymbol(course: Pick<Course, 'name' | 'nameNl' | 'nameEn'> | null | undefined): LucideIcon {
    const names = [...new Set([course?.nameNl, course?.nameEn, course?.name].filter(Boolean))].join(' / ');
    return match(names) ?? BookOpen;
}

/**
 * What a programme is about, for matching words in it. Every one of them is an engineering degree: only
 * what comes after that tells them apart.
 */
export function programSubject(name = ''): string {
    return normalize(name.replace(/\(.*/, ''))
        .replace(/^master (of|in)( de| het| the)?( ingenieurswetenschappen| engineering)?:?/, '')
        .trim();
}

/** The symbol of a programme, from its specialisation: "Master in de ingenieurswetenschappen: bouwkunde". */
export function programSymbol(name: string | undefined): LucideIcon {
    if (!name) return GraduationCap;
    const plain = normalize(name.replace(/\(.*/, ''));
    const own = PROGRAM_RULES.find(([, pattern]) => pattern.test(plain))?.[0];
    return own ?? match(programSubject(name)) ?? GraduationCap;
}
