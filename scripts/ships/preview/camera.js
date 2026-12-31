import * as THREE from 'three';

// model scripts use +y nose, +z up; the site uses +z nose, +y up
export const site = ([x, y, z]) => new THREE.Vector3(-x, z, y);

/** The camera worked out for a reference picture: { frame, eye, right, up, back, fov, w, h }. */
export function exactCamera(v) {
  const [cx, cy, cz, k] = v.frame;
  const [x, y, z] = v.eye;
  const cam = new THREE.PerspectiveCamera(v.fov, v.w / v.h, 0.01, 100);
  cam.matrixAutoUpdate = false;
  cam.matrix
    .makeBasis(site(v.right), site(v.up), site(v.back))
    .setPosition(site([(x - cx) * k, (y - cy) * k, (z - cz) * k]));
  cam.matrixWorldNeedsUpdate = true;
  return cam;
}
