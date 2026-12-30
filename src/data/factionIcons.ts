/*
 * The icons factions are known by. All of them were drawn for this map, as one family: solid shapes
 * on a 24 by 24 grid, with gaps wide enough to survive at 14 pixels. They evoke their subject and
 * copy no official emblem.
 *
 * An icon is stored by its ID, so an ID that has been released is never renamed or removed.
 */

import { fold } from '@/utils/fold';

export interface FactionIconShape {
  id: string;
  name: string;
  /** What else people may search for. */
  words: string;
  /** Filled. Where shapes overlap, the inner one is a hole. */
  fill?: string;
  /** Drawn as a line, two units wide unless `width` says otherwise. */
  line?: string;
  width?: number;
}

/* ── Drawing tools ───────────────────────────────────────── */

type Point = readonly [x: number, y: number];

const at = (n: number) => Number(n.toFixed(2));
const disc = (x: number, y: number, r: number) =>
  `M${at(x - r)} ${at(y)}a${r} ${r} 0 1 0 ${at(r * 2)} 0a${r} ${r} 0 1 0 ${at(-r * 2)} 0z`;
const shape = (...points: Point[]) => `M${points.map(([x, y]) => `${at(x)} ${at(y)}`).join('L')}z`;
/** The same outline on the other side of the upright middle line. */
const both = (...points: Point[]) =>
  shape(...points) + shape(...points.map(([x, y]): Point => [24 - x, y]));
/** The same outline a number of times around the middle. */
const around = (times: number, points: Point[], start = 0) =>
  Array.from({ length: times }, (_, i) => {
    const angle = ((start + (i * 360) / times) * Math.PI) / 180;
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    return shape(
      ...points.map(([x, y]): Point => [
        12 + (x - 12) * cos - (y - 12) * sin,
        12 + (x - 12) * sin + (y - 12) * cos,
      ]),
    );
  }).join('');
/** The same curved outline a number of times around the middle: a start, then curves of three. */
const curls = (times: number, [first, ...rest]: Point[]) =>
  Array.from({ length: times }, (_, i) => {
    const angle = (i * 2 * Math.PI) / times;
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const spot = ([x, y]: Point) =>
      `${at(12 + (x - 12) * cos - (y - 12) * sin)} ${at(12 + (x - 12) * sin + (y - 12) * cos)}`;
    return `M${spot(first)}C${rest.map(spot).join(' ')}z`;
  }).join('');
/** Part of a ring around the middle, clockwise from one angle to another. Zero is up. */
const arc = (r: number, from: number, to: number, x = 12, y = 12) => {
  const spot = (degrees: number) => {
    const angle = ((degrees - 90) * Math.PI) / 180;
    return `${at(x + r * Math.cos(angle))} ${at(y + r * Math.sin(angle))}`;
  };
  return `M${spot(from)}A${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${spot(to)}`;
};

/* ── The icons ───────────────────────────────────────────── */

export const FACTION_ICONS: readonly FactionIconShape[] = [
  {
    id: 'republic',
    name: 'Republic',
    words: 'galactic senate order star wheel',
    fill:
      disc(12, 12, 2.6) +
      around(8, [
        [11.4, 8],
        [12.6, 8],
        [13.4, 2.6],
        [10.6, 2.6],
      ]),
    line: disc(12, 12, 10),
  },
  {
    id: 'sith',
    name: 'Sith Empire',
    words: 'imperial dark side red blades',
    fill:
      both([10.9, 1.2], [3, 5.7], [3, 9.6], [6.4, 11.6], [6.4, 7.7], [10.9, 5.1]) +
      both([3, 12.2], [3, 18.3], [8.2, 21.3], [6.4, 17.4], [6.4, 14.2]) +
      shape([12, 6.6], [14.4, 11], [12, 22.8], [9.6, 11]),
  },
  {
    id: 'hutt',
    name: 'Hutt Cartel',
    words: 'slug crime boss nal hutta palace',
    fill:
      'M10 1.6C5.4 1.6 2.6 4.1 2.6 7.8c0 1.5.3 2.7.8 3.6C1.7 12.9.8 14.8.8 17c0 3.3 2.2 5.4 5.6 5.4h11.2c3.5 0 5.7-2.1 5.7-5.1 0-2.7-1.7-4.5-3.9-4.5-1.3 0-2.2.5-2.7 1.5 2 .1 3.3 1.3 3.3 2.8 0 1.4-1 2.3-2.2 2.3-1.3 0-1.9-1-1.9-2.6 0-2 .6-4 .7-5.4.5-.9.8-2.1.8-3.6 0-3.7-2.8-6.2-7.4-6.2z' +
      // Heavy lids over slit eyes.
      'M4.6 5.4l4.5 1c0 1.5-.9 2.5-2.2 2.5-1.5 0-2.4-1.3-2.3-3.5zM15.4 5.4l-4.5 1c0 1.5.9 2.5 2.2 2.5 1.5 0 2.4-1.3 2.3-3.5z' +
      // A mouth from cheek to cheek, turned down.
      'M4.3 12.3c1.6-1.8 3.4-2.6 5.7-2.6s4.1.8 5.7 2.6c-1.9-.6-3.7-.9-5.7-.9s-3.8.3-5.7.9z',
  },
  {
    id: 'neutral',
    name: 'Neutral',
    words: 'scales balance independent unaligned peace',
    fill:
      disc(12, 3.2, 1.8) +
      both([6, 7.6], [9.8, 14.6], [2.2, 14.6]) +
      'M2.2 16.2h7.6c-.5 1.9-1.9 2.9-3.8 2.9s-3.3-1-3.8-2.9zM14.2 16.2h7.6c-.5 1.9-1.9 2.9-3.8 2.9s-3.3-1-3.8-2.9z' +
      shape([8, 20.6], [16, 20.6], [16, 22.6], [8, 22.6]),
    line: 'M4.5 6.3h15M12 5v16',
  },
  {
    id: 'contested',
    name: 'Contested',
    words: 'war battle crossed blades swords fight duel',
    fill: both([0.9, 0.9], [4.56, 2.64], [2.64, 4.56]),
    line: 'M3.6 3.6l14.8 14.8M20.4 3.6L5.6 18.4M13.2 20.4l7.2-7.2M10.8 20.4l-7.2-7.2M18.4 18.4l3.2 3.2M5.6 18.4l-3.2 3.2',
    width: 2.7,
  },
  {
    id: 'banner',
    name: 'Banner',
    words: 'flag standard default plain',
    fill:
      disc(12, 2.6, 1.6) +
      shape([5, 7], [19, 7], [19, 22.4], [12, 17.6], [5, 22.4]) +
      shape([12, 9], [14.6, 12], [12, 15], [9.4, 12]),
    line: 'M3 5.2h18',
  },
  {
    id: 'jedi',
    name: 'Jedi',
    words: 'light side order lightsaber knights force',
    fill:
      shape([10.4, 14.6], [13.6, 14.6], [13.6, 22.8], [10.4, 22.8]) +
      'M8.7 20.8C4.2 19.6 1.5 15.8 1.5 10.8c0-2 .4-3.9 1.1-5.6.9 4.3 2.9 7 6.1 8.3zM15.3 20.8c4.5-1.2 7.2-5 7.2-10 0-2-.4-3.9-1.1-5.6-.9 4.3-2.9 7-6.1 8.3z' +
      'M12 .9c.8 0 1.4.6 1.4 1.4v10.6h-2.8V2.3c0-.8.6-1.4 1.4-1.4z',
  },
  {
    id: 'dark_lord',
    name: 'Dark lord',
    words: 'sith mask hood dark side',
    fill:
      'M12 .8C7 2.8 4.3 6.6 3.9 12L1.2 22.8h6.2L12 18.6l4.6 4.2h6.2L20.1 12C19.7 6.6 17 2.8 12 .8zM12 5.2c3.3 1.3 5 3.5 5.2 6.6l-1 2.9-4.2 3.7-4.2-3.7-1-2.9C7 8.7 8.7 6.5 12 5.2z' +
      both([7.9, 10.2], [11.3, 12.7], [11, 14.3], [8.5, 12.8]),
  },
  {
    id: 'mandalorian',
    name: 'Mandalorian',
    words: 'helmet visor clans warriors mandalore',
    fill:
      'M12 1.2c-5.6 0-9 3.9-9 9.3v8.7l5 3.6h8l5-3.6v-8.7c0-5.4-3.4-9.3-9-9.3z' +
      shape(
        [5.2, 9.6],
        [18.8, 9.6],
        [18.4, 13],
        [13.6, 14.2],
        [13.6, 20.8],
        [10.4, 20.8],
        [10.4, 14.2],
        [5.6, 13],
      ),
  },
  {
    id: 'beast_skull',
    name: 'Beast skull',
    words: 'horns clan trophy hunters bones',
    fill:
      'M7.6 7.2h8.8l1.2 3.6-2 3.2-.9 6.3-1.5 2.5h-2.4l-1.5-2.5-.9-6.3-2-3.2z' +
      both([8.3, 10.2], [11, 11.7], [10.4, 13.4], [8.9, 12.7]) +
      both([10.7, 18.3], [11.5, 18.3], [11.5, 20.3], [10.9, 20.3]) +
      'M6.1 11.2C2.4 10.6.4 7.2 1.2 1.2c1.4 3 3 4.5 5.3 4.9zM17.9 11.2c3.7-.6 5.7-4 4.9-10-1.4 3-3 4.5-5.3 4.9z',
  },
  {
    id: 'pirates',
    name: 'Pirates',
    words: 'skull bones raiders outlaws',
    fill:
      'M12 1.2c-4.3 0-7 2.7-7 6.3 0 2.2 1 3.9 2.6 5v2.2h8.8v-2.2c1.6-1.1 2.6-2.8 2.6-5 0-3.6-2.7-6.3-7-6.3z' +
      disc(9.2, 7.8, 1.75) +
      disc(14.8, 7.8, 1.75),
    line: 'M3.2 16.4l17.6 5.6M20.8 16.4L3.2 22',
    width: 2.3,
  },
  {
    id: 'smugglers',
    name: 'Smugglers',
    words: 'freighter ship cargo scoundrels outlaws',
    fill:
      'M10.9.8v6.6h2.2V.8h1.7l3.5 7.6a8.4 8.4 0 1 1-12.6 0L9.2.8z' +
      disc(12, 14, 2.3) +
      shape([19.6, 4.2], [22.6, 4.2], [22.6, 9.4], [20.9, 9.4]),
  },
  {
    id: 'traders',
    name: 'Traders',
    words: 'merchants guild cargo crate goods commerce',
    fill:
      shape([12, 1.2], [21, 6.2], [12, 11.2], [3, 6.2]) +
      both([2.2, 8], [11, 12.9], [11, 22.8], [2.2, 17.9]) +
      both([4.2, 14.2], [7.6, 16.1], [7.6, 18.5], [4.2, 16.6]),
  },
  {
    id: 'bounty_hunters',
    name: 'Bounty hunters',
    words: 'target crosshair guild mercenaries',
    fill:
      around(4, [
        [10.9, 0.8],
        [13.1, 0.8],
        [13.1, 5],
        [10.9, 5],
      ]) +
      disc(12, 9.6, 2.1) +
      'M7.7 16.4c.3-2.6 1.9-3.9 4.3-3.9s4 1.3 4.3 3.9z',
    line: [0, 90, 180, 270].map((a) => arc(8.6, a + 17, a + 73)).join(''),
  },
  {
    id: 'droids',
    name: 'Droids',
    words: 'robots machines astromech uprising',
    fill:
      'M6.6 9.2C6.6 4.9 8.7 2 12 2s5.4 2.9 5.4 7.2z' +
      disc(12, 6, 1.5) +
      shape([6.6, 10.9], [17.4, 10.9], [17.4, 18], [15.6, 19.6], [8.4, 19.6], [6.6, 18]) +
      shape([9.2, 13], [14.8, 13], [14.8, 14.7], [9.2, 14.7]) +
      both([2.4, 9.8], [4.9, 9.8], [4.9, 19], [6.2, 22.6], [1.4, 22.6], [2.4, 19]) +
      shape([10.4, 21], [13.6, 21], [14.4, 22.6], [9.6, 22.6]),
  },
  {
    id: 'noble_house',
    name: 'Noble house',
    words: 'crown royal king queen alderaan nobility',
    fill:
      shape([2, 7], [7.2, 10.8], [12, 3.6], [16.8, 10.8], [22, 7], [20, 17], [4, 17]) +
      shape([4, 18.8], [20, 18.8], [20, 21.4], [4, 21.4]) +
      disc(12, 1.8, 1.3),
  },
  {
    id: 'syndicate',
    name: 'Syndicate',
    words: 'crime black sun exchange underworld gang',
    fill: curls(3, [
      [9.7, 9.7],
      [6.9, 5.2],
      [10.2, 0.9],
      [15.3, 1.2],
      [20, 1.5],
      [22.8, 5.3],
      [22.6, 9.7],
      [19.9, 5.2],
      [13.9, 4.7],
      [9.7, 9.7],
    ]),
  },
  {
    id: 'chiss',
    name: 'Chiss',
    words: 'ice snow ascendancy csilla cold',
    fill: around(6, [
      [12, 0.6],
      [13.05, 2.4],
      [13.05, 3.62],
      [10.95, 3.62],
      [10.95, 2.4],
    ]),
    line: Array.from({ length: 6 }, (_, i) => {
      const out = (r: number, turn: number) =>
        arc(r, i * 60 + turn, i * 60 + turn)
          .slice(1)
          .split('A')[0];
      return `M12 12L${out(8.4, 0)}M${out(9, -26)}L${out(5.2, 0)}L${out(9, 26)}`;
    }).join(''),
    width: 2.1,
  },
  {
    id: 'exiles',
    name: 'Exiles',
    words: 'outcasts refugees wanderers lost broken ring',
    fill: disc(19.6, 4.4, 2.9),
    line: arc(8.6, 82, 368, 10.6, 13.4),
    width: 3,
  },
  {
    id: 'explorers',
    name: 'Explorers',
    words: 'compass scouts pathfinders frontier navigators',
    fill: shape([17.4, 6.6], [14, 14], [6.6, 17.4], [10, 10]) + disc(12, 12, 1.4),
    line: disc(12, 12, 9.8),
  },
  {
    id: 'rebels',
    name: 'Rebels',
    words: 'torch resistance uprising freedom fire',
    fill:
      'M12.6.8c.4 3.2 4.4 4.7 4.4 8.5 0 2.8-2.2 4.6-5 4.6s-5-1.8-5-4.6c0-1.9.9-3.2 2-4.5.3 1 .7 1.7 1.4 2.1C10.3 4.5 11 2.3 12.6.8z' +
      shape([6, 15.4], [18, 15.4], [16.6, 18], [7.4, 18]) +
      shape([10, 19.6], [14, 19.6], [13.2, 23.2], [10.8, 23.2]),
  },
  {
    id: 'soldiers',
    name: 'Soldiers',
    words: 'army troops rank military chevrons',
    fill:
      shape(
        [12, 0.8],
        [13.5, 4],
        [17, 4.4],
        [14.4, 6.8],
        [15.1, 10.2],
        [12, 8.5],
        [8.9, 10.2],
        [9.6, 6.8],
        [7, 4.4],
        [10.5, 4],
      ) +
      shape([12, 11.4], [21, 15.6], [21, 18.6], [12, 14.4], [3, 18.6], [3, 15.6]) +
      shape([12, 16.2], [21, 20.4], [21, 23.4], [12, 19.2], [3, 23.4], [3, 20.4]),
  },
  {
    id: 'navy',
    name: 'Navy',
    words: 'fleet warship cruiser dreadnought',
    fill:
      both([11.1, 1.6], [11.1, 8.4], [9, 9.6], [9, 15.2], [11.1, 16], [11.1, 18.6], [3, 20.4]) +
      shape([12, 9.8], [13.3, 10.6], [13.3, 13.8], [12, 14.4], [10.7, 13.8], [10.7, 10.6]) +
      both([5, 21.3], [8.4, 20.6], [8.4, 22.8], [5, 22.8]) +
      shape([10.2, 20.4], [13.8, 20.4], [13.8, 22.8], [10.2, 22.8]),
  },
  {
    id: 'squadron',
    name: 'Squadron',
    words: 'starfighter pilots wing ace',
    fill:
      shape([12, 0.8], [13.8, 8], [14.2, 18.4], [13, 21], [11, 21], [9.8, 18.4], [10.2, 8]) +
      both([8.4, 10.4], [8.4, 17], [3.6, 19.6], [3.6, 15.4]),
    line: 'M2.3 8.4v13.2M21.7 8.4v13.2',
    width: 1.9,
  },
  {
    id: 'engineers',
    name: 'Engineers',
    words: 'gear cog builders techno union mechanics',
    fill: around(8, [
      [10.3, 6],
      [10.7, 1],
      [13.3, 1],
      [13.7, 6],
    ]),
    line: disc(12, 12, 6),
    width: 4.2,
  },
  {
    id: 'healers',
    name: 'Healers',
    words: 'medics medical bacta relief hospital',
    fill:
      'M12 .8C9 6 3.8 9.5 3.8 15a8.2 8.2 0 0 0 16.4 0C20.2 9.5 15 6 12 .8z' +
      'M10.6 10.2h2.8v3.2h3.2v2.8h-3.2v3.2h-2.8v-3.2H7.4v-2.8h3.2z',
  },
  {
    id: 'archivists',
    name: 'Archivists',
    words: 'holocron knowledge scholars library relic',
    fill:
      around(4, [
        [2, 2],
        [10, 2],
        [2, 10],
      ]) +
      shape([12, 4.2], [19.8, 12], [12, 19.8], [4.2, 12]) +
      disc(12, 12, 2.8),
  },
  {
    id: 'crystal',
    name: 'Crystal',
    words: 'kyber gem keepers treasure ilum',
    fill:
      shape([12, 0.8], [15.2, 5.8], [15.2, 17.2], [12, 23.2], [8.8, 17.2], [8.8, 5.8]) +
      both([4.9, 7.4], [7.2, 10.8], [7.2, 17], [4.9, 20.8], [2, 16.6], [2, 11.4]),
  },
  {
    id: 'spies',
    name: 'Spies',
    words: 'eye intelligence watchers secret agents',
    fill:
      'M.8 12C3.9 6.8 7.7 4.2 12 4.2s8.1 2.6 11.2 7.8c-3.1 5.2-6.9 7.8-11.2 7.8S3.9 17.2.8 12z' +
      disc(12, 12, 5) +
      disc(12, 12, 2.5),
  },
  {
    id: 'cult',
    name: 'Cult',
    words: 'flame fire believers prophets faith',
    fill:
      'M12.8.8c.6 5.2 7 7.4 7 13.9 0 4.9-3.4 8.3-7.8 8.3s-7.8-3.4-7.8-8.3c0-3.5 1.8-5.9 3.5-8.2.3 2 .9 3.3 2.1 4.1C9.7 6.5 10.3 3.2 12.8.8z' +
      'M12.2 11.8c.2 2.2 3.2 3.2 3.2 5.7 0 1.8-1.4 3.1-3.4 3.1s-3.4-1.3-3.4-3.1c0-2.4 2.5-3.4 3.6-5.7z',
  },
  {
    id: 'witches',
    name: 'Witches',
    words: 'moon night sisters magic dathomir',
    fill:
      'M14.2 1.6A10.6 10.6 0 1 0 22.4 14.8 8.8 8.8 0 0 1 14.2 1.6z' +
      shape(
        [19, 2.4],
        [20.2, 6.2],
        [23.4, 7.4],
        [20.2, 8.6],
        [19, 12.4],
        [17.8, 8.6],
        [14.6, 7.4],
        [17.8, 6.2],
      ),
  },
  {
    id: 'nomads',
    name: 'Nomads',
    words: 'desert twin suns dunes tatooine tribes',
    fill:
      disc(8.4, 8.4, 5) +
      disc(18.2, 5.2, 3) +
      'M1.2 18.2c3.4-3.7 7.2-3.7 10.8-1.2s7.2 2.3 10.8-1.4v6.9H1.2z',
  },
  {
    id: 'forest',
    name: 'Forest folk',
    words: 'tree wookiee ewok kashyyyk nature',
    fill:
      'M12 .8C8.2.8 5.5 2.9 4.7 6 2.3 6.7.8 8.5.8 10.8c0 2.9 2.2 4.7 5.2 4.7h4.2c.1 3-1.2 5.4-3.6 7.3h10.8c-2.4-1.9-3.7-4.3-3.6-7.3H18c3 0 5.2-1.8 5.2-4.7 0-2.3-1.5-4.1-3.9-4.8C18.5 2.9 15.8.8 12 .8z' +
      both([11.2, 13.4], [7.2, 9.7], [8.4, 8.5], [11.2, 11]),
  },
  {
    id: 'world',
    name: 'Homeworld',
    words: 'planet ring local system people',
    fill:
      disc(12, 12, 5.8) +
      'M4.2 13.6C.9 17-.3 19.8 1.3 21.4c1.9 1.9 6.2.2 10.9-3.3-4.1.1-7.4-1.5-8-4.5z' +
      'M19.8 10.4c3.3-3.4 4.5-6.2 2.9-7.8-1.9-1.9-6.2-.2-10.9 3.3 4.1-.1 7.4 1.5 8 4.5z',
  },
  {
    id: 'bankers',
    name: 'Bankers',
    words: 'credits money coin clan wealth',
    fill:
      disc(12, 12, 10.8) +
      shape([12, 4.4], [19.6, 12], [12, 19.6], [4.4, 12]) +
      shape([12, 8], [16, 12], [12, 16], [8, 12]),
  },
  {
    id: 'guardians',
    name: 'Guardians',
    words: 'shield protectors defenders wardens',
    fill: 'M11 1.2L2.6 4v7.4c0 5 3 8.9 8.4 11.4zM13 1.2L21.4 4v7.4c0 5-3 8.9-8.4 11.4z',
  },
];

/** For a faction nobody knows any more. It cannot be chosen. */
export const UNKNOWN_ICON: FactionIconShape = {
  id: 'unknown',
  name: 'Unknown',
  words: '',
  fill: disc(12, 17.4, 1.5),
  line:
    [0, 90, 180, 270].map((from) => arc(9.8, from + 10, from + 80)).join('') +
    'M8.9 9.5a3.1 3.1 0 1 1 4.7 2.7c-1.1.7-1.6 1.3-1.6 2.5',
};

const BY_ID = new Map(FACTION_ICONS.map((icon) => [icon.id, icon]));
const PLAIN = 'banner';

/** What the factions that come with the map are known by, unless someone picked another icon. */
const BUILT_IN = new Map([
  ['galactic_republic', 'republic'],
  ['sith_empire', 'sith'],
  ['hutt_cartel', 'hutt'],
  ['neutral', 'neutral'],
  ['contested', 'contested'],
]);

interface Marked {
  id?: string;
  icon?: string | null;
}

/** False for no icon, and for one from a newer version of the map than this one. */
export const isKnownIcon = (id: string | null | undefined): id is string =>
  typeof id === 'string' && BY_ID.has(id);

/** The icon a faction is shown with, whatever is or is not stored for it. */
export function iconOf({ id = '', icon }: Marked): FactionIconShape {
  if (icon === UNKNOWN_ICON.id) return UNKNOWN_ICON;
  const own = isKnownIcon(icon) ? icon : (BUILT_IN.get(id) ?? PLAIN);
  return BY_ID.get(own) ?? UNKNOWN_ICON;
}

const wordsOf = (text: string) =>
  fold(text)
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length > 2);
const alike = (a: string, b: string) => a === b || a === `${b}s` || `${a}s` === b;

const SEARCHABLE = FACTION_ICONS.map((icon) => ({
  icon,
  name: wordsOf(icon.name),
  words: wordsOf(icon.words),
}));

/** The icon that suits a faction's name best, so that someone who does not choose has a good one. */
export function suggestIcon(name: string): string {
  const typed = wordsOf(name);
  let best = { id: PLAIN, score: 0 };
  for (const { icon, name, words } of SEARCHABLE) {
    const score = typed.reduce(
      (sum, word) =>
        sum + (name.some((n) => alike(word, n)) ? 3 : words.some((w) => alike(word, w)) ? 1 : 0),
      0,
    );
    if (score > best.score) best = { id: icon.id, score };
  }
  return best.id;
}

/** The icons with every word of a search in their name or in what they stand for. */
export function findIcons(query: string): readonly FactionIconShape[] {
  const asked = fold(query).split(/\s+/).filter(Boolean);
  return FACTION_ICONS.filter(({ name, words }) => {
    const text = fold(`${name} ${words}`);
    return asked.every((word) => text.includes(word));
  });
}
