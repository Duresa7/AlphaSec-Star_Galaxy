import * as THREE from 'three';
import type { PlanetAppearance } from '@/types';
import { fetchAfresh } from '@/utils/fetchAfresh';
import { isCloseUp } from '../core/selection';
import { classPath, CLASS_SHEET } from '../upclose/classPaths';
import type { MarkerPicture } from './markerPictures';

/*
 * The pictures markers show close by. One is fetched or taken when the first marker needs it,
 * shared by all that show the same, and let go a while after the last one is done with it.
 */

/** Pixels along each side of a picture. */
export const PICTURE_SIDE = 384;
/** Long enough to look around and come back. */
const KEEP_MS = 10_000;

export interface Held {
  key: string;
  /** Null until it is ready, and for good if it cannot be had. */
  texture: THREE.Texture | null;
  users: number;
  letGo: () => void;
  /** Runs once nobody uses it. Starts over whenever it is used again. */
  timer?: number;
}

const held = new Map<string, Held>();
/** Planets waiting for their picture to be taken, by the key of that picture. */
const waiting = new Map<string, { appearance: PlanetAppearance; reach: number }>();

export interface Sitting {
  key: string;
  appearance: PlanetAppearance;
  reach: number;
}

/** Whose picture is being taken. */
let sitter: Sitting | null = null;

/** The next in line, once the one before has been handed in. */
export function nextSitting(): Sitting | null {
  if (sitter) return null;
  for (const [key, subject] of waiting) {
    waiting.delete(key);
    return (sitter = { key, ...subject });
  }
  return null;
}

/** Nobody takes pictures any more. Whoever was not finished waits for the next time. */
export function leaveStudio() {
  if (sitter && held.has(sitter.key)) waiting.set(sitter.key, sitter);
  sitter = null;
}

/** Hands in a picture that was taken. Nobody may be waiting for it any more. */
export function hangPicture(key: string, texture: THREE.Texture, letGo: () => void) {
  if (sitter?.key === key) sitter = null;
  const entry = held.get(key);
  if (!entry) return letGo();
  entry.texture = texture;
  entry.letGo = letGo;
}

/** Unpacks a picture away from the page, so that nothing stutters. Its edges are ready to blend. */
async function hangable(source: Blob | OffscreenCanvas) {
  const bitmap = await createImageBitmap(source, {
    premultiplyAlpha: 'premultiply',
    imageOrientation: 'flipY',
  });
  const texture = new THREE.Texture(bitmap);
  texture.flipY = false;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.needsUpdate = true;
  return { texture, letGo: () => (texture.dispose(), bitmap.close()) };
}

async function fetchPicture(url: string) {
  const read = async () => {
    const answer = await fetch(url);
    if (!answer.ok) throw new Error(`${url}: ${answer.status}`);
    return hangable(await answer.blob());
  };
  return read().catch(async () => {
    // Once more, past what the browser has stored.
    await fetchAfresh(url);
    return read();
  });
}

/** A ship's sign, turned to point up like everything that flies on the map. */
async function paintSign(shipClass: string) {
  const canvas = new OffscreenCanvas(PICTURE_SIDE, PICTURE_SIDE);
  const context = canvas.getContext('2d')!;
  const { width, height } = CLASS_SHEET;
  const scale = (PICTURE_SIDE * 0.86) / width;
  context.translate(PICTURE_SIDE / 2, PICTURE_SIDE / 2);
  context.rotate(-Math.PI / 2);
  context.scale(scale, scale);
  context.translate(-width / 2, -height / 2);
  const shape = new Path2D(classPath(shipClass));
  context.lineJoin = 'round';
  context.lineWidth = 2.4;
  context.strokeStyle = '#0a1019';
  context.stroke(shape);
  context.fillStyle = '#dbe4ef';
  context.fill(shape, 'evenodd');
  return hangable(canvas);
}

function begin(picture: MarkerPicture) {
  const { key, reach } = picture;
  if (picture.from === 'design') {
    return void waiting.set(key, { appearance: picture.appearance, reach });
  }
  // Without a picture the simple marker stays. It is asked for again when it is next needed.
  const arriving =
    picture.from === 'sign' ? paintSign(picture.shipClass) : fetchPicture(picture.url);
  void arriving.then(
    ({ texture, letGo }) => hangPicture(key, texture, letGo),
    () => undefined,
  );
}

/** Asks for a picture. Whoever does has to call `release` with it once. */
export function holdPicture(picture: MarkerPicture): Held {
  let entry = held.get(picture.key);
  if (!entry) {
    entry = { key: picture.key, texture: null, users: 0, letGo: () => undefined };
    held.set(picture.key, entry);
    begin(picture);
  }
  window.clearTimeout(entry.timer);
  entry.users += 1;
  return entry;
}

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
