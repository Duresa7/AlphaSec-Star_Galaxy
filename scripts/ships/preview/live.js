// Draws live ships at exact moments in time. Driven by ../live.mjs.
import * as THREE from 'three';
import { exactCamera } from './camera.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import {
  AMBIENT_LIGHT,
  BACKGROUND_COLOR,
  DIRECTIONAL_LIGHT,
  HEMISPHERE_LIGHT,
} from './fleetViewLighting.ts';
import { advanceClock, clock } from '/src/components/three/liveShip/clock.ts';
import { createLiveShip } from '/src/components/three/liveShip/createLiveShip.ts';

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
globalThis.document.body.append(renderer.domElement);
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const scene = new THREE.Scene();
scene.background = new THREE.Color(BACKGROUND_COLOR);
const { galaxy: hemi } = HEMISPHERE_LIGHT;
const sun = new THREE.DirectionalLight(
  DIRECTIONAL_LIGHT.galaxy.color,
  DIRECTIONAL_LIGHT.galaxy.intensity,
);
sun.position.set(...DIRECTIONAL_LIGHT.galaxy.position);
scene.add(
  new THREE.HemisphereLight(hemi.skyColor, hemi.groundColor, hemi.intensity),
  new THREE.AmbientLight(AMBIENT_LIGHT.galaxy.color, AMBIENT_LIGHT.galaxy.intensity),
  sun,
);

globalThis.ready = (async () => {
  const hdr = await new HDRLoader().loadAsync('/scripts/ships/.cache/night.hdr');
  scene.environment = new THREE.PMREMGenerator(renderer).fromEquirectangular(hdr).texture;
})();

const ships = {};
let shown = null;
/** A camera on a sphere round the target, unless the exact one of a reference is given. */
function viewpoint(v, w, h) {
  if (v.eye) return exactCamera({ ...v, w, h });
  const cam = new THREE.PerspectiveCamera(v.fov ?? 32, w / h, 0.004, 50);
  const target = new THREE.Vector3(...(v.target ?? [0, 0, 0]));
  const az = THREE.MathUtils.degToRad(v.az);
  const el = THREE.MathUtils.degToRad(v.el);
  cam.position
    .set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el))
    .multiplyScalar(v.dist ?? 1.9)
    .add(target);
  cam.lookAt(target);
  return cam;
}

/** Draw one frame: { url, quality, look, az, el, dist, fov, target, time, effects, w, h }. */
globalThis.frame = async (v) => {
  await globalThis.ready;
  const key = `${v.url}|${v.quality}|${v.look}`;
  if (!ships[key]) {
    const { scene: model } = await loader.loadAsync(v.url);
    // The engine bench can borrow any ship's colours.
    if (v.look) model.traverse((node) => node.userData.scheme && (node.name = v.look));
    ships[key] = createLiveShip(model, v.quality ?? 'full');
  }
  const ship = ships[key];
  if (shown !== ship) {
    if (shown) scene.remove(shown.object);
    scene.add(ship.object);
    shown = ship;
  }
  ship.setEffects(v.effects ?? true);
  // `hide: ["windows"]` shows what the windows alone add to a picture.
  ship.object.traverse((node) => {
    if (node.name === 'windows') node.visible = !v.hide?.includes('windows');
  });
  const w = v.w ?? 900;
  const h = v.h ?? 560;
  renderer.setSize(w, h);
  const cam = viewpoint(v, w, h);
  clock.time = v.time ?? 3;
  advanceClock(0, false);
  ship.update();
  renderer.render(scene, cam);
  return renderer.domElement.toDataURL('image/jpeg', 0.94);
};

/** Megabytes of textures and geometry the ships hold on the graphics chip. */
function graphicsMemory(ships) {
  const textures = new Set();
  const buffers = new Set();
  let texture = 0;
  let geometry = 0;
  const add = (map) => {
    if (!map?.isTexture || textures.has(map.source)) return;
    textures.add(map.source);
    const { width, height, depth } = map.image;
    texture += depth ? width * height * depth : (width * height * 4 * 4) / 3;
  };
  for (const { object } of ships)
    object.traverse((node) => {
      if (!node.isMesh) return;
      for (const value of Object.values(node.material)) add(value);
      for (const item of Object.values(node.material.uniforms ?? {})) add(item.value);
      for (const item of [node.geometry.index, ...Object.values(node.geometry.attributes)]) {
        const array = item?.data?.array ?? item?.array;
        if (!array || buffers.has(array)) continue;
        buffers.add(array);
        geometry += array.byteLength;
      }
    });
  return { textureMB: Math.round(texture / 1048576), geometryMB: Math.round(geometry / 1048576) };
}

/** Lead ship and two escorts, drawn flat out for a few seconds. Times are in milliseconds. */
globalThis.measure = async (v, seconds) => {
  await globalThis.ready;
  if (shown) scene.remove(shown.object);
  shown = null;
  // A four-column formation seen head on keeps all twelve craft in the frustum.
  const fleet = v.group
    ? v.group.map((url, i) => [
        url,
        'light',
        0.41,
        [((i % 4) - 1.5) * 0.55, (1 - Math.floor(i / 4)) * 0.46, 0],
      ])
    : [
        [v.url, v.quality ?? 'full', 1, [0, 0, 0]],
        [v.escort, 'light', 0.4, [-1.5, 0.25, -1.25]],
        [v.escort, 'light', 0.4, [1.5, -0.25, -1.25]],
      ];
  const live = [];
  const scenes = new Map();
  for (const [url, quality, scale, position] of fleet) {
    // The app shares geometry and textures among ships of one type.
    if (!scenes.has(url)) scenes.set(url, (await loader.loadAsync(url)).scene);
    const ship = createLiveShip(scenes.get(url), quality);
    if (v.group) ship.object.rotation.set(0.52, 2.54, 0);
    ship.object.scale.setScalar(scale);
    ship.object.position.set(...position);
    ship.setEffects(v.effects ?? true);
    // `hide` leaves out parts by name, to find what a view spends its time on.
    ship.object.traverse((node) => v.hide?.includes(node.name) && (node.visible = false));
    scene.add(ship.object);
    live.push(ship);
  }
  renderer.setSize(v.w ?? 1920, v.h ?? 1080);
  const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.004, 50);
  const az = THREE.MathUtils.degToRad(v.az ?? (v.group ? 0 : -21));
  const el = THREE.MathUtils.degToRad(v.el ?? (v.group ? 0 : 19));
  cam.position
    .set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el))
    .multiplyScalar(v.dist ?? (v.group ? 1.5 : 1.05));
  cam.lookAt(0, 0, 0);
  const gl = renderer.getContext();
  const timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  const waiting = [];
  const gpu = [];
  const cpu = [];
  const collect = () => {
    while (waiting.length && gl.getQueryParameter(waiting[0], gl.QUERY_RESULT_AVAILABLE)) {
      const query = waiting.shift();
      if (!gl.getParameter(timer.GPU_DISJOINT_EXT))
        gpu.push(gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6);
      gl.deleteQuery(query);
    }
  };
  // Whole frames one after another, each waited for, so nothing is hidden in a queue.
  const pixel = new Uint8Array(4);
  const whole = [];
  for (let i = 0; i < 90; i++) {
    const before = globalThis.performance.now();
    advanceClock(1 / 60, false);
    for (const ship of live) ship.update();
    renderer.render(scene, cam);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    if (i > 15) whole.push(globalThis.performance.now() - before);
  }
  const start = globalThis.performance.now();
  let frames = 0;
  while (globalThis.performance.now() - start < seconds * 1000) {
    const before = globalThis.performance.now();
    advanceClock(1 / 60, false);
    for (const ship of live) ship.update();
    const query = timer && waiting.length < 8 ? gl.createQuery() : null;
    if (query) gl.beginQuery(timer.TIME_ELAPSED_EXT, query);
    renderer.render(scene, cam);
    if (query) {
      gl.endQuery(timer.TIME_ELAPSED_EXT);
      waiting.push(query);
    }
    cpu.push(globalThis.performance.now() - before);
    frames++;
    await new Promise((done) => globalThis.requestAnimationFrame(done));
    if (timer) collect();
  }
  const at = (list, f) =>
    +(list.toSorted((a, b) => a - b)[Math.floor(list.length * f)] ?? 0).toFixed(2);
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const result = {
    chip: gl.getParameter(info.UNMASKED_RENDERER_WEBGL),
    fps: +((frames * 1000) / (globalThis.performance.now() - start)).toFixed(1),
    wholeFrame: at(whole, 0.5),
    wholeWorst5: at(whole, 0.95),
    gpuMedian: at(gpu, 0.5),
    gpuWorst5: at(gpu, 0.95),
    cpuMedian: at(cpu, 0.5),
    calls: renderer.info.render.calls,
    triangles: renderer.info.render.triangles,
    heapMB: Math.round((globalThis.performance.memory?.usedJSHeapSize ?? 0) / 1048576),
  };
  Object.assign(result, graphicsMemory(live));
  for (const ship of live) {
    scene.remove(ship.object);
    ship.dispose();
  }
  return result;
};
