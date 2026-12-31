/** Each class of ship seen from above, pointing right, on a sheet of 54 by 33. */
const dart = (x: number, y: number) => `M${x} ${y}l11 4.5-11 4.5 2.6-4.5z`;
const SIGNS: Record<string, string> = {
  Corvette: 'M9 14h5l2-3h8l3 3h13l6 2.5-6 2.5H27l-3 3h-8l-2-3H9z',
  Frigate: 'M7 12h6v2.5h20V10h7l4 3v7l-4 3h-7v-4.5H13V21H7z',
  Cruiser: 'M6 11.5 12 9h13l22 6.2v2.6L25 24H12l-6-2.5 2.5-5z',
  Destroyer: 'M5 6h9l4 4 31 6.5L18 23l-4 4H5l3.5-10.5zM15 15v3l12-1.5z',
  Dreadnought: 'M4 3 16 6l33 9.5v2L16 27 4 30v-8l3-1v-9l-3-1zM12 11v11l6-1.5v-8zM22 14v5l12-2.5z',
  'Fighter Wing': `${dart(30, 12)}${dart(13, 3)}${dart(13, 21)}`,
  Transport: 'M6 9h26v3h7l8 3v3l-8 3h-7v3H6zM10 12v9h5v-9zM18 12v9h5v-9zM26 12v9h3v-9z',
};
const UNKNOWN = 'M7 7l40 9.5L7 26l5-9.5zM15 13l2 3.5-2 3.5 14-3.5z';

/**
 * The sign of a class of ship, for ships people made up themselves, which have no picture. The
 * class is always written beside it.
 */
export function ClassSign({ shipClass }: { shipClass: string }) {
  return (
    <svg viewBox="0 0 54 33" className="up-class" aria-hidden="true">
      <path d={SIGNS[shipClass] ?? UNKNOWN} fillRule="evenodd" />
    </svg>
  );
}
