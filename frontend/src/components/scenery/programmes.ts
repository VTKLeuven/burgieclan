/**
 * A small drawing for every programme, on the tiles of the courses page (`ui/ProgramTile`). Navy lines,
 * white and pastel navy, with the house yellow as a light in it, like the windows in `leuven.ts`.
 *
 * Strings for the same reason as there: they never change, and everything in them is a constant of this
 * file. The colours are the `--color-drawing-*` tokens of globals.css, so one drawing serves light and
 * dark. Each stands on y = 100, between x = 70 and x = 210; the tile sets how the lines are drawn.
 */
import { programSubject } from '@/utils/courseSymbol';

const PAPER = 'var(--color-drawing-paper)';
const SHADE = 'var(--color-drawing-shade)';
const LIGHT = 'var(--color-drawing-light)';

const r = (value: number) => Math.round(value * 10) / 10;
const range = (length: number) => Array.from({ length }, (_, index) => index);

const shape = (d: string, fill: string) => `<path d="${d}" fill="${fill}"/>`;
const dot = (x: number, y: number, radius: number, fill: string) => `<circle cx="${r(x)}" cy="${r(y)}" r="${radius}" fill="${fill}"/>`;
const line = (d: string) => `<path d="${d}"/>`;

const gear = (x: number, y: number, radius: number, teeth: number, fill: string) => {
    const step = Math.PI * 2 / teeth;
    const points = range(teeth).flatMap((tooth) => [[0, 1], [0.12, 1.2], [0.38, 1.2], [0.5, 1]].map(([turn, reach]) => {
        const angle = step * (tooth + turn);
        return `${r(x + Math.cos(angle) * radius * reach)} ${r(y + Math.sin(angle) * radius * reach)}`;
    }));
    return shape(`M${points.join('L')}z`, fill);
};

const turbine = (x: number, y: number, blade: number, turn: number) =>
    shape(`M${x - 1.6} 100L${x - 0.7} ${y}h1.4L${x + 1.6} 100z`, PAPER)
    + [0, 120, 240].map((third) => {
        const angle = (turn + third) * Math.PI / 180;
        const [cos, sin] = [Math.cos(angle) * blade, Math.sin(angle) * blade];
        return shape(
            `M${x} ${y}L${r(x + cos * 0.3 - sin * 0.09)} ${r(y + sin * 0.3 + cos * 0.09)}L${r(x + cos)} ${r(y + sin)}z`,
            PAPER,
        );
    }).join('')
    + dot(x, y, 2, SHADE);

const pylon = (x: number, height: number) => {
    const y = 100 - height;
    const w = height * 0.17;
    return line([
        `M${r(x - w)} 100L${r(x - w * 0.25)} ${r(y + height * 0.3)}L${x} ${y}L${r(x + w * 0.25)} ${r(y + height * 0.3)}L${r(x + w)} 100`,
        `M${r(x - w * 0.8)} ${r(100 - height * 0.15)}L${r(x + w * 0.45)} ${r(100 - height * 0.45)}`,
        `M${r(x + w * 0.8)} ${r(100 - height * 0.15)}L${r(x - w * 0.45)} ${r(100 - height * 0.45)}`,
        `M${r(x - w * 1.5)} ${r(y + height * 0.2)}h${r(w * 3)}`,
        `M${r(x - w * 1.9)} ${r(y + height * 0.36)}h${r(w * 3.8)}`,
    ].join(''));
};

const DRAWINGS = {
    turbines: () => dot(94, 34, 10, LIGHT) + line('M74 101Q104 84 136 90T206 88') + turbine(118, 50, 24, 20) + turbine(168, 34, 32, 75),
    pylons: () => dot(98, 32, 10, LIGHT)
        + line('M80 74Q104 84 124 62M124 62Q152 70 178 34M80 80Q104 92 124 70M124 70Q152 82 178 48')
        + pylon(80, 34) + pylon(122, 54) + pylon(178, 88),
    gears: () => gear(148, 60, 28, 12, SHADE) + dot(148, 60, 16, PAPER) + dot(148, 60, 5.5, LIGHT)
        + gear(101, 80, 14, 9, PAPER) + dot(101, 80, 5, LIGHT)
        + gear(187, 26, 11, 8, PAPER) + dot(187, 26, 4, LIGHT),
    network: () => {
        const nodes: [x: number, y: number, radius: number, fill: string][] = [
            [92, 86, 6, SHADE], [114, 54, 8, PAPER], [140, 84, 6, LIGHT], [150, 34, 9, SHADE], [176, 62, 10, LIGHT], [192, 24, 6, PAPER], [196, 90, 7, SHADE],
        ];
        const links = [[0, 1], [1, 2], [1, 3], [2, 4], [3, 4], [3, 5], [4, 5], [4, 6], [2, 6], [0, 2]];
        return line(links.map(([from, to]) => `M${nodes[from][0]} ${nodes[from][1]}L${nodes[to][0]} ${nodes[to][1]}`).join(''))
            + nodes.map((node) => dot(...node)).join('');
    },
    /** A processor with its traces. */
    chip: () => line(range(4).map((i) => `M${134 + i * 11} 34V${16 - i * 2}M${134 + i * 11} 78V101M128 ${40 + i * 10}H${108 - i * 8}M174 ${40 + i * 10}H206`).join(''))
        + range(4).map((i) => dot(104 - i * 8, 40 + i * 10, 3, LIGHT)).join('')
        + shape('M131 32h40a4 4 0 0 1 4 4v40a4 4 0 0 1 -4 4h-40a4 4 0 0 1 -4 -4v-40a4 4 0 0 1 4 -4z', SHADE)
        + shape('M139 44h24v24h-24z', LIGHT),
    pulse: () => line('M78 60H206') + shape('M148 94C110 68 102 47 116 33C128 22 142 27 148 39C154 27 168 22 180 33C194 47 186 68 148 94z', LIGHT)
        // Always navy: the light lines of dark mode are lost on the yellow.
        + '<path d="M111 60H130L138 44L149 76L158 54L163 60H185" stroke="#3f5189"/>',
    flasks: () => shape('M134 24h18v24l24 44a5 5 0 0 1 -5 8h-56a5 5 0 0 1 -5 -8l24 -44z', PAPER)
        + shape('M121 72h44l11 20a5 5 0 0 1 -5 8h-56a5 5 0 0 1 -5 -8z', SHADE)
        + dot(137, 85, 4, LIGHT) + dot(150, 79, 3, PAPER) + dot(146, 91, 2.5, LIGHT)
        + shape('M130 19h26v6h-26z', PAPER)
        + shape('M186 46h14v47a7 7 0 0 1 -14 0z', PAPER) + shape('M186 68h14v25a7 7 0 0 1 -14 0z', LIGHT) + line('M183 46h20'),
    facade: () => shape('M96 100V52l12 -14l12 14v48z', PAPER)
        + shape('M118 100V44h6v-6h6v-6h6v-7h10v7h6v6h6v6h6v56z', SHADE)
        + shape('M164 100V56q0 -16 18 -20q18 4 18 20v44z', SHADE)
        + shape('M126 54h7v11h-7zM139 54h7v11h-7zM151 54h7v11h-7zM126 72h7v11h-7zM151 72h7v11h-7zM172 60h7v11h-7zM185 60h7v11h-7z', LIGHT)
        + shape('M137 100V80q5 -7 10 0v20zM104 60h8v10h-8z', PAPER),
    crane: () => shape('M146 100V50h42v50z', SHADE)
        + shape(range(9).map((i) => `M${152 + Math.floor(i / 3) * 12} ${57 + (i % 3) * 14}h7v8h-7z`).join(''), LIGHT)
        + line('M116 100V14M108 100h16M92 22H190M116 8L190 22M116 8L92 22M168 22V40')
        + shape('M162 40h12v7h-12z', LIGHT),
    viaduct: () => shape('M76 46H206V58H200V101H188V80a14 14 0 0 0 -28 0V101H148V80a14 14 0 0 0 -28 0V101H108V80a14 14 0 0 0 -28 0V101H76z', PAPER)
        + line('M76 53H206')
        + shape('M112 34h24l8 7v5h-34v-10a2 2 0 0 1 2 -2z', LIGHT) + dot(118, 46, 3.6, PAPER) + dot(136, 46, 3.6, PAPER),
    /** A train on a suspension bridge. */
    bridge: () => line('M74 80H206M116 100V24M174 100V24M74 76Q100 66 116 26Q145 92 174 26Q188 62 206 72')
        + line([126, 136, 145, 154, 164].map((x) => `M${x} 80V${r(64 - Math.abs(145 - x) * 0.9)}`).join(''))
        + shape('M124 67h40a4 4 0 0 1 4 4v9h-48v-9a4 4 0 0 1 4 -4z', LIGHT)
        + shape('M126 71h8v4h-8zM140 71h8v4h-8zM154 71h8v4h-8z', PAPER)
        + line('M80 94q6 -4 12 0t12 0M184 94q5 -4 10 0t10 0'),
    /** The unit cell of a crystal. */
    crystal: () => {
        const atoms: [x: number, y: number, fill: string][] = [
            [106, 35, PAPER], [146, 21, PAPER], [186, 35, LIGHT], [146, 49, LIGHT], [106, 75, LIGHT], [186, 75, PAPER], [146, 89, PAPER],
        ];
        return shape('M106 35L146 49V89L106 75zM106 35L146 21L186 35L146 49z', PAPER) + shape('M186 35L146 49V89L186 75z', SHADE)
            + line('M126 42V82M166 42V82M106 55L146 69L186 55M126 28L166 42M166 28L126 42')
            + atoms.map(([x, y, fill]) => dot(x, y, 5, fill)).join('');
    },
    /** The area under a curve, in bars. */
    integral: () => [16, 30, 49, 65, 68, 55, 38].map((height, i) =>
        shape(`M${92 + i * 15} 101v${-height - 1}h15v${height + 1}z`, i === 4 ? LIGHT : i % 2 ? SHADE : PAPER)).join('')
        + line('M80 90C112 80 126 28 150 27S186 58 206 72'),
    /** A flywheel driving a piston. */
    piston: () => shape('M146 36H206V80H146z', PAPER) + shape('M164 40h22v36h-22z', LIGHT) + line('M170 40V76M176 40V76')
        + dot(104, 68, 26, PAPER) + shape('M111 44L175 53V63L107 56z', SHADE) + dot(109, 50, 7, PAPER) + dot(175, 58, 4, PAPER) + dot(104, 70, 5, LIGHT)
        + line('M84 101H126M94 101L98 92M114 101L110 92M156 80V101M196 80V101M148 101H204'),
    /** A sheet of graphene. */
    nano: () => {
        const side = 17;
        const width = side * Math.sqrt(3);
        const corners = (x: number, y: number) => range(6).map((i) => {
            const angle = Math.PI / 3 * i + Math.PI / 6;
            return [r(x + side * Math.cos(angle)), r(y + side * Math.sin(angle))];
        });
        const cells: [x: number, y: number, fill: string][] = [
            [118, 24, PAPER], [118 + width, 24, SHADE], [118 + width * 2, 24, PAPER],
            [118 - width / 2, 49.5, PAPER], [118 + width / 2, 49.5, LIGHT], [118 + width * 1.5, 49.5, PAPER], [118 + width, 75, SHADE],
        ];
        // Neighbours share their corners, up to a rounding.
        const atoms = new Map(cells.flatMap(([x, y]) => corners(x, y)).map((atom) => [atom.map(Math.round).join(), atom]));
        return cells.map(([x, y, fill]) => shape(`M${corners(x, y).map((corner) => corner.join(' ')).join('L')}z`, fill)).join('')
            + [...atoms.values()].map(([x, y], i) => dot(x, y, 3.4, i % 2 ? SHADE : PAPER)).join('');
    },
    books: () => shape('M104 84h84v16h-84z', SHADE) + shape('M112 69h72v15h-72z', LIGHT) + shape('M100 55h80v14h-80z', SHADE) + shape('M118 43h58v12h-58z', LIGHT)
        + shape('M112 88h30v3h-30zM120 74h22v3h-22zM108 60h26v3h-26z', PAPER),
} satisfies Record<string, () => string>;

export type ProgramDrawingName = keyof typeof DRAWINGS;

/** The first that matches wins, as in `utils/courseSymbol`; over the subject in lower case and without accents. */
const RULES: [ProgramDrawingName, RegExp][] = [
    ['facade', /architect|\barchi\b/],
    ['gears', /^bachelor|\bburgie\b/],
    ['nano', /nano/],
    ['network', /artifici|\bai\b/],
    ['pulse', /biomed|medisch/],
    ['flasks', /chem|scheik/],
    ['bridge', /mobilit|logist|supply|verkeer|traffic/],
    ['viaduct', /civil/],
    ['crane', /bouwk|construct/],
    ['chip', /comput|informati/],
    ['pylons', /elektr|electr/],
    ['turbines', /energ/],
    ['crystal', /materia/],
    ['integral', /wiskund|mathem/],
    ['piston', /mechan|werktuig/],
];

/** The drawing of a programme, from its name; gears for one that no rule knows. */
export function programDrawing(name: string | undefined): ProgramDrawingName {
    const subject = programSubject(name);
    return RULES.find(([, pattern]) => pattern.test(subject))?.[0] ?? 'gears';
}

// Drawn once each; the markup never depends on anything but this file.
const drawn = new Map<ProgramDrawingName, string>();
export function drawingMarkup(name: ProgramDrawingName): string {
    let markup = drawn.get(name);
    if (markup === undefined) {
        markup = DRAWINGS[name]();
        drawn.set(name, markup);
    }
    return markup;
}
