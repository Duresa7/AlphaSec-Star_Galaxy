// Renders ship GLBs under the app's own lights. Driven by ../render.mjs.

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import {
  AMBIENT_LIGHT,
  BACKGROUND_COLOR,
  DIRECTIONAL_LIGHT,
  HEMISPHERE_LIGHT,
} from '/src/config/lightingConfig.ts';
import { PROPOSED_LIGHTING } from '/src/prototypes/ships/proposedLighting.ts';

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
globalThis.document.body.append(renderer.domElement);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const loader = new GLTFLoader()
  .setMeshoptDecoder(MeshoptDecoder)
  .setDRACOLoader(
    new DRACOLoader().setDecoderPath('/node_modules/three/examples/jsm/libs/draco/gltf/'),
  );
let night = null;

const LIGHTS = {
  fleet(scene) {
    const { galaxy: hemi } = HEMISPHERE_LIGHT;
    scene.add(new THREE.HemisphereLight(hemi.skyColor, hemi.groundColor, hemi.intensity));
    scene.add(new THREE.AmbientLight(AMBIENT_LIGHT.galaxy.color, AMBIENT_LIGHT.galaxy.intensity));
    const d = DIRECTIONAL_LIGHT.galaxy;
    const sun = new THREE.DirectionalLight(d.color, d.intensity);
    sun.position.set(...d.position);
    scene.add(sun);
    scene.environment = night;
  },
  fleetNoEnv(scene) {
    LIGHTS.fleet(scene);
    scene.environment = null;
  },
  card(scene) {
    scene.add(new THREE.AmbientLight('#fff', 0.6));
    const sun = new THREE.DirectionalLight('#fff', 1.2);
    sun.position.set(5, 5, 5);
    const rim = new THREE.PointLight('#4DD0E1', 0.4);
    rim.position.set(-3, 2, -3);
    scene.add(sun, rim);
    scene.environment = night;
  },
  proposed(scene) {
    const { hemisphere, directional } = PROPOSED_LIGHTING;
    scene.add(new THREE.HemisphereLight(hemisphere.sky, hemisphere.ground, hemisphere.intensity));
    for (const { color, intensity, position } of directional) {
      const light = new THREE.DirectionalLight(color, intensity);
      light.position.set(...position);
      scene.add(light);
    }
  },
};

globalThis.ready = (async () => {
  const pm = new THREE.PMREMGenerator(renderer);
  const hdr = await new HDRLoader().loadAsync('/scripts/ships/.cache/night.hdr');
  night = pm.fromEquirectangular(hdr).texture;
})();

/** views: [{ url, az, el, dist, fov, target, light, w, h, center }] laid out in columns. */
globalThis.sheet = async ({ views, columns, background = BACKGROUND_COLOR }) => {
  await globalThis.ready;
  const cells = [];
  const cache = {};
  for (const v of views) {
    cache[v.url] ??= (await loader.loadAsync(`${v.url}?t=${Date.now()}`)).scene;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(background);
    LIGHTS[v.light ?? 'fleet'](scene);
    const model = cache[v.url];
    const holder = new THREE.Group();
    holder.add(model);
    if (v.center) {
      const b = new THREE.Box3().setFromObject(model);
      holder.position.copy(b.getCenter(new THREE.Vector3())).negate();
    }
    scene.add(holder);
    const w = v.w ?? 900;
    const h = v.h ?? 560;
    renderer.setSize(w, h);
    const cam = new THREE.PerspectiveCamera(v.fov ?? 32, w / h, 0.005, 50);
    const t = new THREE.Vector3(...(v.target ?? [0, 0, 0]));
    const az = THREE.MathUtils.degToRad(v.az);
    const el = THREE.MathUtils.degToRad(v.el);
    cam.position
      .set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el))
      .multiplyScalar(v.dist ?? 1.9)
      .add(t);
    cam.lookAt(t);
    renderer.render(scene, cam);
    const c = globalThis.document.createElement('canvas');
    c.width = w;
    c.height = h;
    const pen = c.getContext('2d');
    pen.drawImage(renderer.domElement, 0, 0);
    if (v.label) {
      pen.fillStyle = '#e8e8ec';
      pen.font = '600 24px "Segoe UI", sans-serif';
      pen.fillText(v.label, 28, 44);
    }
    cells.push(c);
    holder.remove(model);
  }
  const rows = [];
  for (let i = 0; i < cells.length; i += columns) rows.push(cells.slice(i, i + columns));
  const out = globalThis.document.createElement('canvas');
  out.width = Math.max(...rows.map((r) => r.reduce((a, c) => a + c.width, 0)));
  out.height = rows.reduce((a, r) => a + Math.max(...r.map((c) => c.height)), 0);
  const g = out.getContext('2d');
  let y = 0;
  for (const r of rows) {
    let x = 0;
    for (const c of r) {
      g.drawImage(c, x, y);
      x += c.width;
    }
    y += Math.max(...r.map((c) => c.height));
  }
  return out.toDataURL('image/png');
};
