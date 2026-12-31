import { useGLTF } from '@react-three/drei';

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

/** The files being downloaded, each with how to stop it. */
const underway = new Map<string, AbortController>();
/** The files that were asked for, by someone's choice or ahead of it. */
const asked = new Set<string>();
/** The one that nobody has asked for yet. */
let ahead: string | undefined;
/** Goes on with that one once its file is here. */
let unpack: (() => void) | undefined;
/** Set once a model could not be loaded. From then on only what is chosen is. */
let gaveUp = false;

/** The same as `useGLTF.preload`, except that the download can be stopped. */
function download(path: string) {
  asked.add(path);
  useGLTF.preload(path, undefined, undefined, (loader) => {
    const { load } = loader;
    // All files share one loader, and it is asked right after this. Only this file goes this way.
    loader.load = (url, onLoad, _onProgress, onError) => {
      loader.load = load;
      const stop = new AbortController();
      underway.set(path, stop);
      const priority = ahead === path ? 'low' : 'auto';
      fetch(url, { signal: stop.signal, priority })
        .then((answer) => {
          if (!answer.ok) throw new Error(`it was answered with ${answer.status}`);
          return answer.arrayBuffer();
        })
        .finally(() => {
          if (underway.get(path) === stop) underway.delete(path);
        })
        .then(async (file) => {
          // Large pictures hold up the page for a moment, so they wait until the map is still.
          if (ahead === path) await new Promise<void>((goOn) => (unpack = goOn));
          return loader.parseAsync(file, '');
        })
        .then((model) => {
          if (ahead === path) ahead = undefined;
          onLoad(model);
        })
        .catch((error: unknown) => {
          if (!stop.signal.aborted) {
            // Whoever waits for this one asks for it again, and has the connection to themselves.
            gaveUp = true;
            if (ahead === path) forget(path);
          }
          onError?.(error as ErrorEvent);
        });
    };
  });
}

/** As if it was never asked for, so that whoever needs it gets it anew. */
function forget(path: string) {
  ahead = undefined;
  asked.delete(path);
  useGLTF.clear(path);
}

/** Loads the model of a planet someone is about to open. */
export function preloadPlanetModel(planetId: string) {
  if (!hasPlanetModel(planetId)) return;
  const path = getPlanetModelPath(planetId);
  if (ahead === path) {
    ahead = undefined;
    unpack?.();
  }
  download(path);
  // It has the connection to itself. What was loading ahead of time begins again later.
  const other = ahead && underway.get(ahead);
  if (ahead && other && underway.has(path)) {
    other.abort();
    underway.delete(ahead);
    forget(ahead);
  }
}

/**
 * Called while the map is still. Loads one more model of these planets ahead of time, unless
 * something is still loading.
 */
export function loadNextModel(planetIds: string[]) {
  if (underway.size) return;
  unpack?.();
  unpack = undefined;
  if (gaveUp || ahead) return;
  const next = planetIdsWithModel.find(
    (id) => planetIds.includes(id) && !asked.has(getPlanetModelPath(id)),
  );
  if (!next) return;
  ahead = getPlanetModelPath(next);
  download(ahead);
  // It was here already.
  if (!underway.has(ahead)) ahead = undefined;
}
