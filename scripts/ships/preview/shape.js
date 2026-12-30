// Draws a raw ship as plain grey clay from an exact camera. Driven by ../shapes.mjs.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const renderer = new THREE.WebGLRenderer({
  antialias: true,
  alpha: true,
  preserveDrawingBuffer: true,
});
renderer.toneMapping = THREE.ACESFilmicToneMapping;
globalThis.document.body.append(renderer.domElement);
const loader = new GLTFLoader();
const scene = new THREE.Scene();
scene.add(new THREE.HemisphereLight('#c9d3e4', '#3a3940', 1.5));
const key = new THREE.DirectionalLight('#ffffff', 2.6);
const rim = new THREE.DirectionalLight('#9fb4d8', 0.9);
scene.add(key, key.target, rim, rim.target);
const clay = new THREE.MeshStandardMaterial({
  color: '#a3a6ab',
  roughness: 0.75,
  vertexColors: true,
});
const glow = new THREE.MeshBasicMaterial({ color: '#fff3c4', toneMapped: false });
const flat = new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false });

// model scripts use +y nose, +z up; the site uses +z nose, +y up
const site = ([x, y, z]) => new THREE.Vector3(-x, z, y);
const ships = {};

globalThis.shape = async (v) => {
  if (!ships[v.url]) {
    const { scene: model } = await loader.loadAsync(v.url);
    ships[v.url] = model;
  }
  const model = ships[v.url];
  model.traverse((node) => {
    if (!node.isMesh) return;
    const { name } = node.material.name ? node.material : node.userData;
    node.userData.name ??= name;
    const part = node.userData.name;
    node.visible = part !== 'exhaust';
    node.material = v.mask ? flat : part === 'engine_glow' ? glow : clay;
  });
  const [cx, cy, cz, k] = v.frame;
  const local = (p) => site([(p[0] - cx) * k, (p[1] - cy) * k, (p[2] - cz) * k]);
  renderer.setSize(v.w, v.h);
  const cam = new THREE.PerspectiveCamera(v.fov, v.w / v.h, 0.01, 100);
  cam.matrixAutoUpdate = false;
  cam.matrix.makeBasis(site(v.right), site(v.up), site(v.back)).setPosition(local(v.eye));
  cam.matrixWorldNeedsUpdate = true;
  const from = (r, u, b) => site(v.right.map((c, i) => c * r + v.up[i] * u + v.back[i] * b));
  key.position.copy(from(...(v.key ?? [-0.7, 0.9, 0.7])));
  rim.position.copy(from(0.8, 0.2, -0.6));
  scene.add(model);
  renderer.render(scene, cam);
  scene.remove(model);
  return renderer.domElement.toDataURL('image/png');
};
