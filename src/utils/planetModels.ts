import { useLoader } from '@react-three/fiber';
import { DRACOLoader, GLTFLoader, type GLTF } from 'three-stdlib';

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

/** What reads the shapes in some of the files. The same one the ships use, so it is fetched once. */
const DRACO_DECODER = 'https://www.gstatic.com/draco/versioned/decoders/1.5.5/';

/** The files being downloaded, each with how to stop it. */
const underway = new Map<string, AbortController>();
/** The files that were asked for, by someone's choice or ahead of it. */
const asked = new Set<string>();
/** Those of them that nobody has chosen yet, until they are ready. */
const ahead = new Set<string>();
/** How to go on with one of these, once its file is here. */
const arrived = new Map<string, () => void>();
/** Set once a model could not be loaded. From then on only what is chosen is. */
let gaveUp = false;

/**
 * Planets have a loader of their own, because their downloads can be stopped, which those of the
 * library cannot. It reads files just as `useGLTF` does.
 */
class PlanetLoader extends GLTFLoader {
  constructor() {
    super();
    this.setDRACOLoader(new DRACOLoader().setDecoderPath(DRACO_DECODER));
  }

  override load(
    path: string,
    onLoad: (model: GLTF) => void,
    _onProgress?: (event: ProgressEvent) => void,
    onError?: (event: ErrorEvent) => void,
  ) {
    const stop = new AbortController();
    asked.add(path);
    underway.set(path, stop);
    fetch(path, { signal: stop.signal, priority: ahead.has(path) ? 'low' : 'auto' })
      .then((answer) => {
        if (!answer.ok) throw new Error(`it was answered with ${answer.status}`);
        return answer.arrayBuffer();
      })
      .finally(() => {
        if (underway.get(path) === stop) underway.delete(path);
      })
      .then(async (file) => {
        // Large pictures hold up the page for a moment, so they wait until nobody would notice.
        if (ahead.has(path)) await new Promise<void>((goOn) => arrived.set(path, goOn));
        return this.parseAsync(file, '');
      })
      .then((model) => {
        ahead.delete(path);
        onLoad(model);
      })
      .catch((error: unknown) => {
        if (!stop.signal.aborted) {
          // Whoever waits for this one asks for it again, and has the connection to themselves.
          gaveUp = true;
          if (ahead.has(path)) forget(path);
        }
        onError?.(error as ErrorEvent);
      });
  }
}

const download = (path: string) => useLoader.preload(PlanetLoader, path);

/** The model of a planet that has one. Whatever shows it waits until it is there. */
export const usePlanetModel = (planetId: string) =>
  useLoader(PlanetLoader, getPlanetModelPath(planetId));

/** Drops a model that could not be loaded, so that it can be asked for again. */
export const clearPlanetModel = (path: string) => useLoader.clear(PlanetLoader, path);

/** As if it was never asked for, so that whoever needs it gets it anew. */
function forget(path: string) {
  underway.get(path)?.abort();
  underway.delete(path);
  ahead.delete(path);
  asked.delete(path);
  clearPlanetModel(path);
}

function unpack(path: string) {
  arrived.get(path)?.();
  arrived.delete(path);
}

/** Loads the model of a planet someone is about to open. */
export function preloadPlanetModel(planetId: string) {
  if (!hasPlanetModel(planetId)) return;
  const path = getPlanetModelPath(planetId);
  ahead.delete(path);
  unpack(path);
  download(path);
  // It has the connection to itself. What was loading ahead of time begins again later.
  if (underway.has(path)) for (const other of ahead) if (underway.has(other)) forget(other);
}

/** Downloads one more model of these planets ahead of time, unless one is on its way. */
export function loadNextModel(planetIds: string[]) {
  if (gaveUp || underway.size) return;
  const next = planetIdsWithModel.find(
    (id) => planetIds.includes(id) && !asked.has(getPlanetModelPath(id)),
  );
  if (!next) return;
  const path = getPlanetModelPath(next);
  ahead.add(path);
  download(path);
}

/** Unpacks what has arrived ahead of time: all of it, or one after the other. */
export function unpackModels(all: boolean) {
  const busy = [...ahead].some((path) => !underway.has(path) && !arrived.has(path));
  if (busy && !all) return;
  for (const path of [...arrived.keys()].slice(0, all ? undefined : 1)) unpack(path);
}
