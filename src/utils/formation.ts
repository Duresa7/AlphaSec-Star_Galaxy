import { shipOfModel } from '@/data/shipCatalog';
import type { ShipModelType } from '@/types';

/** How long the ships of a fleet are when it is seen up close. */
const LEAD_SIZE = 5;
const ESCORT_SIZE = 2.2;

/**
 * How long each ship of a fleet is. A fighter is small beside a capital ship. Among their own kind
 * small ships have all the room, so the largest one there is always as long as there is place for.
 */
export function fleetSizes(lead: ShipModelType, escorts: ShipModelType[]) {
  const own = (type: ShipModelType) => shipOfModel(type).small ?? 1;
  const largest = Math.max(own(lead), ...escorts.map(own));
  return {
    lead: (LEAD_SIZE * own(lead)) / largest,
    escorts: escorts.map((type) => (ESCORT_SIZE * own(type)) / largest),
  };
}

/**
 * One place for each of `MOST_ESCORTS`: clear of the broadest lead ship, and of each other as seen
 * from where a close-up starts.
 */
export const WING: Array<[number, number, number]> = [
  [-3.5, 0.5, -1.7],
  [3.8, -0.9, -1.3],
  [-2, -0.3, -4],
  [1.5, -1.7, -3.4],
  [-0.4, -1, -3.9],
];

/** The table under them: just wide enough for a full wing, and clear of the lowest ship. */
export const TABLE = { radius: 5.3, y: -2.7 };

/** How far each ship reaches to a side and up, for a length of one. Its nose points along +Z. */
const REACH: Record<ShipModelType, [number, number]> = {
  republic: [0.22, 0.3],
  thranta: [0.16, 0.14],
  valor: [0.19, 0.2],
  sith: [0.5, 0.13],
  terminus: [0.26, 0.12],
  interdictor: [0.16, 0.14],
  hutt: [0.23, 0.2],
  star_guard: [0.5, 0.16],
  supremacy: [0.5, 0.24],
  extinction: [0.5, 0.17],
  imperial_shuttle: [0.5, 0.2],
};
/** The dreadnought is a wedge: broad from the engines to its wing tips, narrow in front. */
const WEDGE: Partial<Record<ShipModelType, { tips: number; nose: number }>> = {
  sith: { tips: -0.1, nose: 0.15 },
};
const NOSE = 0.5;
/** Behind the engines, where the brightest part of the flames ends. */
const TAIL = -0.62;

export type Point3 = [x: number, y: number, z: number];

/** The corners of a box around every ship of a formation. */
export function formationCorners(lead: ShipModelType, escorts: ShipModelType[]): Point3[] {
  const sizes = fleetSizes(lead, escorts);
  const ships = [
    { type: lead, at: [0, 0, 0], size: sizes.lead },
    ...escorts.map((type, i) => ({ type, at: WING[i], size: sizes.escorts[i] })),
  ];
  return ships.flatMap(({ type: stored, at, size }) => {
    // An old fleet can name a ship there is no longer. This is the one drawn for it.
    const type = shipOfModel(stored).modelType;
    const [side, up] = REACH[type];
    const wedge = WEDGE[type];
    const ends = [
      { z: TAIL, half: side },
      ...(wedge ? [{ z: wedge.tips, half: side }] : []),
      { z: NOSE, half: wedge?.nose ?? side },
    ];
    return ends.flatMap(({ z, half }) =>
      [-half, half].flatMap((x) =>
        [-up, up].map((y): Point3 => [at[0] + x * size, at[1] + y * size, at[2] + z * size]),
      ),
    );
  });
}
