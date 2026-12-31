import * as THREE from 'three';
import type { PlanetAppearance } from '@/types';
import { fetchAfresh } from '@/utils/fetchAfresh';
import { isCloseUp } from '../core/selection';
import type { MarkerPicture } from './markerPictures';

/*
 * The pictures markers show close by. One is fetched or taken when the first marker needs it,
 * shared by all that show the same, and let go a while after the last one is done with it.
 */

/**
 * Pixels along each side of a picture. The small one is as sharp as the large one on most markers,
 * and takes so little room that everything on the map has one ready.
 */
export const PICTURE_SIDES = { small: 128, large: 384 } as const;
export type PictureSize = keyof typeof PICTURE_SIDES;
/** Long enough to look around and come back. */
const KEEP_MS = 10_000;

export interface Held {
  key: string;
  size: PictureSize;
  /** Null until it is ready. */
  texture: THREE.Texture | null;
  users: number;
  letGo: () => void;
  /** Runs once nobody uses it. Starts over whenever it is used again. */
  timer?: number;
  /** How long it can wait to be taken. The lowest goes first. */
  patience: number;
}

const held = new Map<string, Held>();

/** A planet waiting for its picture to be taken. */
export interface Sitting {
  /** That of the picture. */
  key: string;
  appearance: PlanetAppearance;
  reach: number;
  size: PictureSize;
}
const waiting = new Map<string, Sitting>();

/** Whoever can wait the least, of those that will do. They stay in line until their picture is handed in. */
export function nextSitting(suits: (sitting: Sitting) => boolean = () => true): Sitting | null {
  let next: Sitting | null = null;
  let least = Infinity;
  for (const sitting of waiting.values()) {
    if (!suits(sitting)) continue;
    const patience = held.get(sitting.key)?.patience ?? Infinity;
    if (!next || patience < least) [next, least] = [sitting, patience];
  }
  return next;
}

/** Whether somebody still wants this picture, and has not got it. */
export const isWaiting = ({ key }: Sitting) => waiting.has(key);

/** Whether a marker in sight needs it, or it is only being prepared. */
export const isNeeded = ({ key }: Sitting) => held.get(key)?.patience !== Infinity;

/** Hands in a picture that was taken. Nobody may be waiting for it any more. */
export function hangPicture(key: string, texture: THREE.Texture, letGo: () => void) {
  waiting.delete(key);
  const entry = held.get(key);
  if (!entry) return letGo();
  entry.texture = texture;
  entry.letGo = letGo;
}

/** Unpacks a picture away from the page, so that nothing stutters. Its edges are ready to blend. */
async function hangable(source: Blob, size: PictureSize) {
  const bitmap = await createImageBitmap(source, {
    premultiplyAlpha: 'premultiply',
    imageOrientation: 'flipY',
    resizeWidth: PICTURE_SIDES[size],
    resizeHeight: PICTURE_SIDES[size],
    resizeQuality: 'high',
  });
  const texture = new THREE.Texture(bitmap);
  texture.flipY = false;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.needsUpdate = true;
  return { texture, letGo: () => (texture.dispose(), bitmap.close()) };
}

async function fetchPicture(url: string, size: PictureSize) {
  const read = async () => {
    const answer = await fetch(url);
    if (!answer.ok) throw new Error(`${url}: ${answer.status}`);
    return hangable(await answer.blob(), size);
  };
  return read().catch(async () => {
    // Once more, past what the browser has stored.
    await fetchAfresh(url);
    return read();
  });
}

/** How long to wait before asking again for a picture that did not come. Longer every time. */
const AGAIN_MS = { first: 4_000, most: 60_000 };

function begin(picture: MarkerPicture, entry: Held, wait = AGAIN_MS.first) {
  const { key, size } = entry;
  if (picture.from === 'design') {
    const { appearance, reach } = picture;
    return void waiting.set(key, { key, appearance, reach, size });
  }
  void fetchPicture(picture.url, size).then(
    ({ texture, letGo }) => hangPicture(key, texture, letGo),
    // Until it comes the simple marker stays.
    () =>
      window.setTimeout(() => {
        if (held.get(key) === entry) begin(picture, entry, Math.min(wait * 2, AGAIN_MS.most));
      }, wait),
  );
}

/** Asks for a picture. Whoever does has to call `release` with it once. */
export function holdPicture(picture: MarkerPicture, size: PictureSize = 'large'): Held {
  const large = picture.key;
  // The large one does for both.
  const small = size === 'small' && !held.get(large)?.texture;
  const key = small ? `${large} small` : large;
  let entry = held.get(key);
  if (!entry) {
    entry = {
      key,
      size: small ? 'small' : 'large',
      texture: null,
      users: 0,
      letGo: () => undefined,
      patience: Infinity,
    };
    held.set(key, entry);
    begin(picture, entry);
  }
  window.clearTimeout(entry.timer);
  entry.users += 1;
  return entry;
}

const isThere = (key: string) => Boolean(held.get(key)?.texture);

/** The size to ask for first: the small one, if that is there and the one that is wanted is not. */
export const sizeToStart = ({ key }: MarkerPicture, wanted: PictureSize): PictureSize =>
  !isThere(key) && isThere(`${key} small`) ? 'small' : wanted;

export function releasePicture(entry: Held) {
  const { key } = entry;
  entry.users -= 1;
  if (entry.users) return;
  const tidy = () => {
    // Whoever is up close comes back to the same part of the map.
    if (isCloseUp()) return void (entry.timer = window.setTimeout(tidy, KEEP_MS));
    held.delete(key);
    waiting.delete(key);
    entry.letGo();
  };
  entry.timer = window.setTimeout(tidy, KEEP_MS);
}
