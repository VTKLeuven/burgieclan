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
const line = (d: string, width?: number) => `<path d="${d}"${width ? ` stroke-width="${width}"` : ''}/>`;
const box = (x: number, y: number, width: number, height: number, fill: string, radius = 0) =>
    `<rect x="${r(x)}" y="${r(y)}" width="${r(width)}" height="${r(height)}"${radius ? ` rx="${radius}"` : ''} fill="${fill}"/>`;
/** A band with an outline: a wide line with a narrower one in `fill` over it. */
const ribbon = (d: string, fill: string, width: number) =>
    `<path d="${d}" stroke-width="${width}" stroke-linecap="butt"/><path d="${d}" stroke="${fill}" stroke-width="${r(width - 3.2)}" stroke-linecap="butt"/>`;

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

const DRAWINGS = {
    turbines: () => dot(94, 34, 10, LIGHT) + line('M74 101Q104 84 136 90T206 88') + turbine(118, 50, 24, 20) + turbine(168, 34, 32, 75),
    gears: () => gear(148, 60, 28, 12, SHADE) + dot(148, 60, 16, PAPER) + dot(148, 60, 5.5, LIGHT)
        + gear(101, 80, 14, 9, PAPER) + dot(101, 80, 5, LIGHT)
        + gear(187, 26, 11, 8, PAPER) + dot(187, 26, 4, LIGHT),
    /** A house in two shifted blocks, with a tree. */
    villa: () => line('M85 100V58') + dot(85, 56, 13, PAPER) + line('M85 72l7 -8M85 66l-6 -6')
        + box(102, 62, 62, 39, PAPER) + box(108, 70, 28, 20, LIGHT) + line('M122 70V90') + box(144, 72, 12, 29, SHADE)
        + box(112, 26, 90, 36, SHADE) + box(120, 34, 50, 20, LIGHT) + line('M136.7 34V54M153.3 34V54') + box(180, 34, 13, 12, PAPER)
        + line('M194 62V100M72 100.5H208'),
    /** A hard hat on a pile of course books. */
    helmet: () => box(92, 85, 96, 16, SHADE, 2) + box(100, 91, 26, 4, PAPER) + box(100, 71, 82, 14, PAPER, 2) + box(108, 76, 20, 4, SHADE)
        + shape('M107 64C107 36 122 22 141 22S175 36 175 64z', LIGHT) + line('M121 62V44M161 62V44')
        + shape('M133 62V24q8 -6 16 0V62z', PAPER) + box(97, 62, 94, 9, LIGHT, 4),
    /** The layers of a neural network. */
    layers: () => {
        const layers: [x: number, fill: string, ys: number[]][] = [
            [90, PAPER, [22, 52, 82]], [140, SHADE, [12, 38.7, 65.3, 92]], [190, PAPER, [36, 68]],
        ];
        const links = layers.slice(1).flatMap(([x, , ys], i) => {
            const [fromX, , fromYs] = layers[i];
            return fromYs.flatMap((from) => ys.map((y) => `M${fromX} ${from}L${x} ${y}`));
        });
        return line(links.join(''), 1.1)
            // The answer it settles on is lit.
            + layers.flatMap(([x, fill, ys], i) => ys.map((y, j) => dot(x, y, 8, i === 2 && j === 0 ? LIGHT : fill))).join('');
    },
    excavator: () => shape('M160 101Q184 72 208 101z', PAPER) + shape('M138 62L160 16L170 18L150 72z', SHADE)
        + shape('M160 14L169 12L193 48L185 53z', PAPER) + shape('M180 48L196 45Q204 62 190 70L176 66Q186 60 180 48z', SHADE)
        + shape('M86 58H112V80H86z', LIGHT) + shape('M112 80V36H134L142 58V80z', PAPER) + shape('M118 42H131L136 58H118z', SHADE)
        + box(82, 74, 66, 9, LIGHT, 2) + box(80, 84, 70, 17, SHADE, 8.5) + [90, 115, 140].map((x) => dot(x, 92.5, 4.5, PAPER)).join(''),
    /** A car on a cable-stayed bridge. */
    cableBridge: () => dot(92, 22, 9, LIGHT)
        + line(range(5).map((i) => `M140 ${12 + i * 6}L${76 + i * 13} 70M140 ${12 + i * 6}L${204 - i * 13} 70`).join(''), 1.3)
        + box(72, 70, 136, 6, PAPER) + shape('M134 100L138 6h4L146 100z', SHADE)
        + shape('M160 62l4 -6h12l5 5l5 1v6h-28v-4z', LIGHT) + dot(165, 68.5, 3, PAPER) + dot(180, 68.5, 3, PAPER)
        + line([78, 104, 160, 186].map((x) => `M${x} 90q4 -4 8 0t8 0`).join('')),
    dna: () => {
        const x = (turn: number, side: number) => r(140 + side * 27 * Math.cos(turn));
        const y = (turn: number) => r(7 + turn * 13.8);
        // Half a turn of one strand, and a little over it, so that the halves join.
        const strand = (half: number, side: number) => ribbon(
            `M${range(15).map((i) => Math.PI * (half + (i - 1) / 12)).map((turn) => `${x(turn, side)} ${y(turn)}`).join('L')}`,
            side > 0 ? SHADE : PAPER,
            8.5,
        );
        const back = strand(0, -1) + strand(1, 1);
        const rungs = [0.35, 0.95, 2.2, 2.8, 3.5, 4.1, 5.3, 5.95]
            .map((turn, i) => ribbon(`M${x(turn, 1)} ${y(turn)}H${x(turn, -1)}`, i % 3 === 1 ? LIGHT : PAPER, 6));
        return rungs.join('') + back + strand(0, 1) + strand(1, -1);
    },
    oscilloscope: () => box(92, 92, 12, 8, PAPER, 2) + box(176, 92, 12, 8, PAPER, 2) + box(80, 14, 120, 80, SHADE, 9) + box(89, 23, 76, 54, LIGHT, 4)
        // Always navy, like the wave: the light lines of dark mode are lost on the yellow.
        + '<g stroke="#3f5189"><path d="M89 50H165M127 23V77M108 23V77M146 23V77" stroke-width="0.7"/>'
        + '<path d="M89 50C96 22 102 22 108 50S121 78 127 50S140 22 146 50S159 78 165 50" stroke-width="2.6"/></g>'
        + dot(183, 32, 8, PAPER) + line('M183 32V25') + dot(183, 54, 8, PAPER) + line('M183 54L188 49') + dot(183, 74, 4, LIGHT)
        + dot(100, 85.5, 3, PAPER) + dot(114, 85.5, 3, PAPER) + line('M126 85.5H160'),
    /** Two windows, the one in front a terminal. */
    terminal: () => box(80, 8, 88, 62, SHADE, 6) + line('M80 20H168') + dot(88, 14, 2, PAPER) + dot(95, 14, 2, PAPER)
        + box(102, 28, 100, 70, PAPER, 6) + shape('M102 41V34a6 6 0 0 1 6 -6H196a6 6 0 0 1 6 6V41z', LIGHT)
        + [111, 119, 127].map((x) => dot(x, 34.5, 2.2, PAPER)).join('')
        + line('M112 52L120 59L112 66M126 66H140', 2.8) + line('M112 77H150M156 77H172M112 87H134M140 87H184'),
    containerShip: () => {
        const stacks: [row: number, fills: string[]][] = [
            [0, [PAPER, SHADE, SHADE, PAPER, LIGHT]], [1, [PAPER, LIGHT, PAPER, SHADE, SHADE]], [2, [PAPER, LIGHT, PAPER]],
        ];
        return stacks.flatMap(([row, fills]) => fills.map((fill, i) => box(84 + i * 18, 58 - row * 12, 18, 12, fill)
            + line(`M${90 + i * 18} ${61 - row * 12}v6M${96 + i * 18} ${61 - row * 12}v6`, 1))).join('')
            + box(180, 32, 18, 38, PAPER) + box(176, 26, 26, 9, SHADE) + shape('M184 42h10v5h-10zM184 53h10v5h-10z', LIGHT) + line('M189 26V14')
            + shape('M72 70H208L200 92H84z', SHADE) + line('M76 77H205') + line(range(8).map((i) => `M${74 + i * 16} 98q4 -4 8 0t8 0`).join(''));
    },
    flasks: () => shape('M134 24h18v24l24 44a5 5 0 0 1 -5 8h-56a5 5 0 0 1 -5 -8l24 -44z', PAPER)
        + shape('M121 72h44l11 20a5 5 0 0 1 -5 8h-56a5 5 0 0 1 -5 -8z', SHADE)
        + dot(137, 85, 4, LIGHT) + dot(150, 79, 3, PAPER) + dot(146, 91, 2.5, LIGHT)
        + shape('M130 19h26v6h-26z', PAPER)
        + shape('M186 46h14v47a7 7 0 0 1 -14 0z', PAPER) + shape('M186 68h14v25a7 7 0 0 1 -14 0z', LIGHT) + line('M183 46h20'),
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
    ['villa', /architect|\barchi\b/],
    ['helmet', /^bachelor|\bburgie\b/],
    ['nano', /nano/],
    ['layers', /artifici|\bai\b/],
    ['dna', /biomed|medisch/],
    ['flasks', /chem|scheik/],
    ['containerShip', /mobilit|logist|supply|verkeer|traffic/],
    ['cableBridge', /civil/],
    ['excavator', /bouwk|construct/],
    ['terminal', /comput|informati/],
    ['oscilloscope', /elektr|electr/],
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
