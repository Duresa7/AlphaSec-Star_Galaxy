import { useEffect } from 'react';
import { useLoader } from '@react-three/fiber';
import * as THREE from 'three';
import { DRACOLoader, GLTFLoader } from 'three-stdlib';
import { create } from 'zustand';
import { partsOf, picturesOf } from '@/components/three/modelParts';

/** The smallest file first, so that most of them are soon there. */
const PLANET_MODEL_PATHS: Record<string, string> = {
  'hoth-prime': '/models/planets/hoth.glb',
  'alderaan-prime': '/models/planets/alderaan.glb',
  'tython-prime': '/models/planets/tython.glb',
  'tatooine-prime': '/models/planets/tatooine.glb',
  'korriban-prime': '/models/planets/korriban.glb',
  'quesh-prime': '/models/planets/quesh.glb',
  'coruscant-prime': '/models/planets/coruscant.glb',
  'mirial-prime': '/models/planets/mirial.glb',
};

export const planetIdsWithModel = Object.keys(PLANET_MODEL_PATHS);

export function hasPlanetModel(planetId: string): boolean {
  return planetId in PLANET_MODEL_PATHS;
}

export function getPlanetModelPath(planetId: string): string {
  return PLANET_MODEL_PATHS[planetId];
}

/*
 * A file is small, but its pictures take up to 270 MB once they are unpacked, and more than that on
 * the graphics chip. So the files are all kept, and a model is unpacked when someone is about to
 * open its planet and let go of again afterwards.
 */

/** What reads the shapes in some of the files. The same one the ships use, so it is fetched once. */
const DRACO_DECODER = 'https://www.gstatic.com/draco/versioned/decoders/1.5.5/';

/** How many models out of sight stay unpacked, so that going back and forth stays quick. */
const SPARE = 1;
const TIDY_AFTER_MS = 1000;
/** For how long they do. */
const KEEP_MS = 20_000;

/** The files that are here or on their way. */
const files = new Map<string, Promise<ArrayBuffer>>();
/** Those of them that are on their way. */
const underway = new Set<Promise<ArrayBuffer>>();
/** The one of these that nobody has chosen yet, and how to stop it. */
let ahead: { path: string; stop: AbortController } | undefined;
/** Set once a model could not be loaded. From then on only what is chosen is. */
let gaveUp = false;

interface Unpacked {
  scene: THREE.Group;
  /** How many places show it. */
  users: number;
  /** Lets go of it once nobody has needed it for a while. */
  timer?: number;
}
/** The models that are unpacked, the one needed longest ago first. */
const unpacked = new Map<string, Unpacked>();
/** Goes up when models that may be on screen have to be unpacked anew. */
const useRenewals = create(() => ({ count: 0 }));
const renew = () => useRenewals.setState(({ count }) => ({ count: count + 1 }));

function fileOf(path: string, stop?: AbortController) {
  const known = files.get(path);
  if (known) return known;
  const file = fetch(path, { signal: stop?.signal, priority: stop ? 'low' : 'auto' }).then(
    (answer) => {
      if (!answer.ok) throw new Error(`it was answered with ${answer.status}`);
      return answer.arrayBuffer();
    },
  );
  files.set(path, file);
  underway.add(file);
  const done = () => {
    underway.delete(file);
    if (stop && ahead?.stop === stop) ahead = undefined;
  };
  file.then(done, () => {
    done();
    if (stop?.signal.aborted) return;
    // Whoever waits for this one asks for it again, and has the connection to themselves.
    gaveUp = true;
    if (files.get(path) === file) files.delete(path);
  });
  return file;
}

function stopAhead() {
  const file = ahead && files.get(ahead.path);
  if (!ahead || !file) return;
  ahead.stop.abort();
  files.delete(ahead.path);
  underway.delete(file);
  ahead = undefined;
}

/** Frees the pictures of a model as soon as the graphics chip has all of them. */
function freeOnceDrawn(scene: THREE.Group) {
  const pictures = picturesOf(scene);
  const left = new Set(pictures);
  for (const picture of pictures) {
    picture.onUpdate = () => {
      left.delete(picture);
      if (!left.size) pictures.forEach(free);
    };
  }
}

/** Safari unpacks pictures in a way that it looks after itself. */
const free = (picture: THREE.Texture) => (picture.image as Partial<ImageBitmap>).close?.();

class Decoder extends DRACOLoader {
  /** Its own download. Kept by the library even if it failed. */
  declare decoderPending?: Promise<unknown>;
}

/** Reads the files. Its decoder comes along with them, so that it is there without a connection. */
let reader: GLTFLoader | undefined;
function readerOfModels() {
  if (reader) return reader;
  const decoder = new Decoder();
  decoder.setDecoderPath(DRACO_DECODER).preload();
  const mine = new GLTFLoader().setDRACOLoader(decoder);
  // Next time it is downloaded again.
  decoder.decoderPending?.catch(() => {
    if (reader === mine) reader = undefined;
  });
  return (reader = mine);
}

/** Unpacks the file of a planet, downloading it first if it is not here. */
class PlanetLoader extends THREE.Loader<THREE.Group> {
  override load(
    path: string,
    onLoad: (scene: THREE.Group) => void,
    _onProgress?: (event: ProgressEvent) => void,
    onError?: (error: unknown) => void,
  ) {
    // It has the connection to itself. What was loading ahead of time begins again later.
    if (!files.has(path)) stopAhead();
    if (ahead?.path === path) ahead = undefined;
    fileOf(path)
      .then((file) => readerOfModels().parseAsync(file, ''))
      .then(({ scene }) => {
        freeOnceDrawn(scene);
        rest(path, { scene, users: 0 });
        onLoad(scene);
      })
      .catch((error: unknown) => {
        // It may have come and still be of no use, so next time it is downloaded again.
        gaveUp = true;
        files.delete(path);
        onError?.(error);
      });
  }
}

/** Keeps a model that nobody shows for a while longer, but not too many of them. */
function rest(path: string, model: Unpacked) {
  window.clearTimeout(model.timer);
  model.timer = window.setTimeout(() => letGo(path), KEEP_MS);
  unpacked.delete(path);
  unpacked.set(path, model);
  // Whatever takes its place may be about to use one of the others.
  window.setTimeout(() => {
    const spare = [...unpacked].filter(([, { users }]) => !users);
    for (const [other] of spare.slice(0, -SPARE)) letGo(other);
  }, TIDY_AFTER_MS);
}

function letGo(path: string) {
  const model = unpacked.get(path);
  if (!model) return;
  window.clearTimeout(model.timer);
  unpacked.delete(path);
  useLoader.clear(PlanetLoader, path);
  const { shapes, pictures } = partsOf(model.scene);
  for (const part of [...shapes, ...pictures]) part.dispose();
  pictures.forEach(free);
}

/** Keeps a model for as long as it is shown. */
function hold(path: string, scene: THREE.Group) {
  const model = unpacked.get(path);
  // It was let go of just before it could be shown.
  if (model?.scene !== scene) return renew();
  window.clearTimeout(model.timer);
  model.users += 1;
  return () => {
    model.users -= 1;
    if (!model.users && unpacked.get(path) === model) rest(path, model);
  };
}

/** The model of a planet that has one. Whatever shows it waits until it is there. */
export function usePlanetModel(planetId: string) {
  const path = getPlanetModelPath(planetId);
  useRenewals();
  const scene = useLoader(PlanetLoader, path);
  useEffect(() => hold(path, scene), [path, scene]);
  return scene;
}

/**
 * Lets go of every model, and unpacks the one on screen anew. The freed pictures are only on the
 * graphics chip, so this is needed whenever that has lost them, or another canvas takes over.
 */
export function renewPlanetModels() {
  for (const path of [...unpacked.keys()]) letGo(path);
  renew();
}

/** Drops a model that could not be loaded, so that it can be asked for again. */
export function clearPlanetModel(path: string) {
  letGo(path);
  files.delete(path);
  useLoader.clear(PlanetLoader, path);
}

/** Unpacks the model of a planet someone is about to open, once its file is here. */
export function preloadPlanetModel(planetId: string) {
  if (!hasPlanetModel(planetId)) return;
  const path = getPlanetModelPath(planetId);
  const model = unpacked.get(path);
  if (model && !model.users) rest(path, model);
  useLoader.preload(PlanetLoader, path);
}

/** Downloads one more file of these planets ahead of time, unless one is on its way. */
export function loadNextModel(planetIds: string[]) {
  if (gaveUp || underway.size) return;
  const next = planetIdsWithModel.find(
    (id) => planetIds.includes(id) && !files.has(getPlanetModelPath(id)),
  );
  if (!next) return;
  readerOfModels();
  ahead = { path: getPlanetModelPath(next), stop: new AbortController() };
  void fileOf(ahead.path, ahead.stop);
}
