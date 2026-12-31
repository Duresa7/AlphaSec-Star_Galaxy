import type { Planet, StarSystem } from '@/types';

/**
 * Worlds at the heart of the Old Republic story, most important first. Their names stay on the map
 * when the whole galaxy is in view. An admin can add a planet to them, or take one out.
 */
const STORY_WORLDS = [
  'Coruscant',
  'Dromund Kaas',
  'Korriban',
  'Tython',
  'Hutta',
  'Mandalore',
  'Corellia',
  'Alderaan',
  'Tatooine',
  'Zakuul',
  'Csilla',
  'Hoth',
  'Voss',
  'Taris',
  'Balmorra',
  'Ossus',
  'Ilum',
  'Odessen',
  'Iokath',
  'Belsavis',
  'Onderon',
  'Yavin 4',
  'Rishi',
  'Dantooine',
  'Manaan',
  'Naboo',
  'Kashyyyk',
  'Exegol',
  'Ziost',
  'Makeb',
];

/** How many of them are named even where that hides part of another marker. */
const GREAT = 12;

const places = new Map(STORY_WORLDS.map((name, i) => [name.toLowerCase(), i]));
const placeOf = (name: string) => places.get(name.trim().toLowerCase()) ?? STORY_WORLDS.length;

type Named = Pick<Planet, 'name' | 'major'>;

const majorByDefault = ({ name }: Named) => placeOf(name) < STORY_WORLDS.length;

export const isMajor = (planet: Named) => planet.major ?? majorByDefault(planet);

/** What to keep for an admin's choice. Nothing, if it is what the planet would be anyway. */
export const choiceOf = (planet: Named, major: boolean) =>
  major === majorByDefault(planet) ? null : major;

/** 0 for a lesser place. Of two major ones, the more important has the higher number. */
export function standingOf(system: Pick<StarSystem, 'planets'>) {
  const major = system.planets.filter(isMajor);
  return Math.max(0, ...major.map(({ name }) => STORY_WORLDS.length - placeOf(name) + 1));
}

export const isGreat = (standing: number) => standing > STORY_WORLDS.length + 1 - GREAT;
