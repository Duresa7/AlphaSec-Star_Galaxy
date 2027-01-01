import * as THREE from 'three';
import { strongOf } from '../upclose/light';
import type { Marker } from './markers';
import { BACKING, base, chevron, disc, pictureMaterial, ring, sheet } from './markerShapes';
import { EDGE, hasHalo, rankOf, SHARE } from './markerSigns';

/* A marker that shows the thing itself, in whole or on the way there. */

type Painted = THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;

/** Fades a part. What cannot be seen is not drawn. */
function show(part: Painted, opacity: number) {
  part.visible = opacity > 0;
  part.material.opacity = opacity;
}

/** A ship is narrow, so it may be longer than the arrow it takes the place of. */
const SHIP = 1.12;
/** How dark it is behind the thing itself. A ship leaves some of its sign to be seen. */
const WELL = { system: 1, fleet: 0.72 };

const flat = (toneMapped = true) =>
  new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped });

/** What a marker close by is painted with, to be prepared before the first one is. */
export const closePaints = () => [flat(), flat(false), pictureMaterial()];

export function createClose() {
  const group = new THREE.Group();
  const part = (renderOrder: number, toneMapped?: boolean): Painted => {
    const mesh = new THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>(
      disc,
      flat(toneMapped),
    );
    mesh.renderOrder = renderOrder;
    group.add(mesh);
    return mesh;
  };
  const back = part(1);
  const backing = part(2);
  const band = part(3, false);
  const face = part(4);
  const gaps = part(5);
  const well = part(6);
  const halo = part(8);
  const real = new THREE.Mesh(sheet, pictureMaterial());
  real.renderOrder = 7;
  group.add(real);
  back.scale.setScalar(EDGE);
  for (const dark of [back, backing, gaps, well]) dark.material.color.copy(BACKING);
  let worn: Marker | null = null;
  let contested = false;
  let ringed = false;

  return {
    group,
    /** Becomes the marker at some place in the stack. */
    wear(marker: Marker, slot: number) {
      group.renderOrder = rankOf(slot);
      if (worn === marker) return;
      worn = marker;
      const fleet = marker.kind === 'fleet';
      const shape = base[fleet ? 'fleet' : 'planet'];
      back.geometry = face.geometry = fleet ? chevron : disc;
      backing.geometry = shape.backing;
      band.geometry = shape.band;
      well.geometry = shape.well;
      halo.geometry = ring;
      contested = marker.contested && shape.gaps !== null;
      if (shape.gaps) gaps.geometry = shape.gaps;
      ringed = hasHalo(marker);
      band.material.color.copy(strongOf(marker.color));
      face.material.color.set(marker.color);
      halo.material.color.set(marker.color);
    },
    /**
     * @param share How much of the real thing is showing.
     * @param room The radius left for it inside the band.
     * @param inner The radius of the thing itself.
     */
    show(texture: THREE.Texture, alpha: number, share: number, room: number, inner: number) {
      const { kind, picture } = worn!;
      real.material.uniforms.uPicture.value = texture;
      show(back, alpha * SHARE.back * (1 - share));
      show(face, alpha);
      show(halo, ringed ? alpha * SHARE.halo * (1 - share) : 0);
      show(backing, 0.7 * share);
      show(band, share);
      show(well, WELL[kind] * share);
      show(gaps, contested ? share : 0);
      well.scale.setScalar(room);
      real.scale.setScalar(inner * (picture?.reach ?? 1) * (kind === 'fleet' ? SHIP : 1));
      // As dark as its well in between, so that the colour below does not shine through.
      real.material.uniforms.uOpacity.value = share;
    },
    dispose() {
      group.removeFromParent();
      for (const { material } of [back, backing, band, face, gaps, well, halo, real]) {
        material.dispose();
      }
    },
  };
}

export type Close = ReturnType<typeof createClose>;
