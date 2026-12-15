/**
 * The four-leaf clover for wishing luck, in place of the emoji (15 December 2026, port of
 * `src/components/Clover.tsx` in vtk-app): slanted as an X with a stem, because a plus
 * reads as a flower. The leaves sit a little higher so the whole, stem included, is
 * centred in its box. The same colours in every theme.
 */
const LEAF =
    'M12 11.2C10.2 9.9 7.9 8.1 7.9 5.6C7.9 3.8 9.1 2.6 10.5 2.6C11.3 2.6 11.8 3.1 12 4.6C12.2 3.1 12.7 2.6 13.5 2.6C14.9 2.6 16.1 3.8 16.1 5.6C16.1 8.1 13.8 9.9 12 11.2Z';
const STEM = 'M12 11.6C12.2 15.3 13.2 18.5 15.6 21.4';
const FILLS = ['#2FA84F', '#62D37F', '#2FA84F', '#62D37F'];

export function Clover({ size = 22 }: { size?: number }) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
            <path d={STEM} fill="none" stroke="#2A9446" strokeWidth={1.7} strokeLinecap="round" />
            <g transform="translate(12 10.2) rotate(45) translate(-12 -12)">
                {FILLS.map((fill, k) => (
                    <path key={k} d={LEAF} fill={fill} transform={k === 0 ? undefined : `rotate(${k * 90} 12 12)`} />
                ))}
            </g>
        </svg>
    );
}
