import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import type * as THREE from 'three';
import { useGalaxyUIStore } from '@/store/galaxyUIStore';
import { markerMatches } from '../core/search';
import { strongOf } from '../upclose/light';
import { closeUpBefore, forgetMarker, noteMarker } from './continuity';
import { asideOf } from './berths';
import { drawnRadius, insideBand, showsReal, sizeAt, soonReal } from './markerPictures';
import { mapView, middlePixel, paintedRadius } from './mapView';
import { BACKING, base, chevron, disc, pictureMaterial, ring, sheet } from './markerShapes';
import { screenSpots, type Marker } from './markers';
import {
  holdPicture,
  PICTURE_SIDES,
  releasePicture,
  sizeToStart,
  type Held,
  type PictureSize,
} from './pictureStore';

type Painted = THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
/** Fades a part. What cannot be seen is not drawn. */
function show(part: Painted | null, opacity: number) {
  if (!part) return;
  part.visible = opacity > 0;
  part.material.opacity = opacity;
}

/** Pictures are asked for a little before they come into sight. */
const NEARBY = 120;
const inSight = (id: string) => {
  const spot = screenSpots.get(id);
  const edge = NEARBY + (spot?.r ?? 0);
  return (
    spot !== undefined &&
    spot.x > -edge &&
    spot.y > -edge &&
    spot.x < mapView.width + edge &&
    spot.y < mapView.height + edge
  );
};

/** The largest and most central ones are what someone looks at first. */
const patience = (id: string) => {
  const spot = screenSpots.get(id);
  const middle = middlePixel();
  return spot ? Math.hypot(spot.x - middle.x, spot.y - middle.y) / spot.r : Infinity;
};

/** The picture of one marker. While a sharper one is on its way, the one before is still shown. */
function usePicture(picture: Marker['picture']) {
  const held = useRef<{ now: Held | null; next: Held | null }>({ now: null, next: null });
  const letGo = () => {
    const { now, next } = held.current;
    if (now) releasePicture(now);
    if (next) releasePicture(next);
    held.current = { now: null, next: null };
  };
  useEffect(() => letGo, [picture?.key]);
  /** Asks for a picture of some size, or for none, and tells what there is to show. */
  return (id: string, size: PictureSize | null) => {
    if (!picture || !size) {
      letGo();
      return null;
    }
    const all = held.current;
    if (!all.now) all.now = holdPicture(picture, sizeToStart(picture, size));
    else if (size === 'large' && all.now.size === 'small') all.next ??= holdPicture(picture, size);
    if (all.next?.texture) {
      releasePicture(all.now);
      [all.now, all.next] = [all.next, null];
    }
    for (const entry of [all.now, all.next]) {
      if (entry && !entry.texture) entry.patience = patience(id);
    }
    return all.now.texture;
  };
}

/** A ship is narrow, so it may be longer than the arrow it takes the place of. */
const SHIP = 1.12;
/** How dark it is behind the thing itself. A ship leaves some of its sign to be seen. */
const WELL = { system: 1, fleet: 0.72 };
/** Leaves a dark edge between a planet and its band. */
const APART = 0.93;
const HOVER = 1.18;
const FADE_PER_SECOND = 11;
const SETTLE_PER_SECOND = 7;

/** One place or fleet on the map: a plain sign from afar, and the thing itself close by. */
export function MapMarker({
  marker,
  rank,
  plain,
}: {
  marker: Marker;
  /** Its place in the stack. Markers that overlap must not trade places while the map moves. */
  rank: number;
  /** Keeps its size and stays a sign however near it is, unless its planet was designed. */
  plain: boolean;
}) {
  const fleet = marker.kind === 'fleet';
  const { picture } = marker;
  const shape = base[fleet ? 'fleet' : 'planet'];
  const group = useRef<THREE.Group>(null);
  const back = useRef<Painted>(null);
  const face = useRef<Painted>(null);
  const halo = useRef<Painted>(null);
  const backing = useRef<Painted>(null);
  const band = useRef<Painted>(null);
  const well = useRef<Painted>(null);
  const gaps = useRef<Painted>(null);
  const real = useRef<THREE.Mesh>(null);
  const [material] = useState(pictureMaterial);
  const strong = useMemo(() => strongOf(marker.color), [marker.color]);
  const pictureOf = usePicture(picture);
  const grown = useRef(1);
  const near = useRef(false);
  /** How much of the real thing is showing. */
  const share = useRef(0);
  /** How much larger it still is than a marker, just after coming back from it. */
  const extra = useRef<number>(null);

  useEffect(() => () => material.dispose(), [material]);
  useEffect(() => () => forgetMarker(marker.id), [marker.id]);

  useFrame(({ camera, gl }, dt) => {
    if (!group.current) return;
    const { searchQuery, hoveredId } = useGalaxyUIStore.getState();
    const matched = markerMatches(marker, searchQuery);
    const target = hoveredId === marker.id ? HOVER : 1;
    grown.current += (target - grown.current) * Math.min(1, dt * 16);

    const { y: height } = camera.position;
    const own = plain ? marker.size : sizeAt(marker.kind, marker.size, height);
    const aside = asideOf(marker.id);
    group.current.position.set(marker.x + aside.x, 0, marker.z + aside.z);
    const depth = camera.position.distanceTo(group.current.position);
    const painted = paintedRadius(own, depth, mapView.height);
    const drawn = drawnRadius(painted, own, mapView.height);
    near.current =
      matched &&
      (plain ? marker.designed : showsReal(marker.kind, marker.size, height, near.current));
    const soon =
      near.current ||
      share.current > 0 ||
      (!plain && matched && soonReal(marker.kind, marker.size, height));
    const pixels = 2 * (picture?.reach ?? 1) * drawn * gl.getPixelRatio();
    const sharp = pixels > PICTURE_SIDES.small ? 'large' : 'small';
    const texture = pictureOf(marker.id, soon && inSight(marker.id) ? sharp : null);
    if (texture) material.uniforms.uPicture.value = texture;

    // A planet lies inside the band around it. A ship reaches beyond its own.
    const room = fleet || plain ? 1 : insideBand(drawn, mapView.height);
    const inner = fleet || plain ? 1 : room * APART;
    const scale = own * (plain ? 1 : drawn / painted);
    if (extra.current === null) {
      const before = closeUpBefore(marker.id);
      extra.current = before && texture ? before / (scale * inner) : 1;
      if (before && texture) share.current = 1;
    }
    extra.current = 1 + (extra.current - 1) * Math.exp(-dt * SETTLE_PER_SECOND);
    const size = scale * grown.current * extra.current;
    group.current.scale.setScalar(size);
    group.current.quaternion.copy(camera.quaternion);
    // What is opened from here grows out of what is seen, which is the whole sign from afar.
    noteMarker(marker.id, size * (share.current > 0.5 ? inner : 1), aside);

    const goal = texture && near.current ? 1 : 0;
    share.current += (goal - share.current) * (1 - Math.exp(-dt * FADE_PER_SECOND));
    if (Math.abs(goal - share.current) < 0.004) share.current = goal;
    const s = texture ? share.current : 0;
    const alpha = matched ? 1 : 0.14;
    show(back.current, alpha * 0.7 * (1 - s));
    show(face.current, alpha);
    show(halo.current, alpha * 0.55 * (1 - s));
    show(backing.current, 0.7 * s);
    show(band.current, s);
    show(well.current, WELL[marker.kind] * s);
    show(gaps.current, s);
    well.current?.scale.setScalar(room);
    if (real.current) {
      real.current.visible = s > 0;
      real.current.scale.setScalar(inner * (picture?.reach ?? 1) * (fleet ? SHIP : 1));
      // As dark as its well in between, so that the colour below does not shine through.
      material.uniforms.uOpacity.value = s;
    }
  });

  return (
    <group ref={group} position={[marker.x, 0, marker.z]} renderOrder={rank}>
      <mesh ref={back} geometry={fleet ? chevron : disc} scale={1.22} renderOrder={1}>
        <meshBasicMaterial color={BACKING} transparent depthWrite={false} />
      </mesh>
      <mesh ref={backing} geometry={shape.backing} renderOrder={2} visible={false}>
        <meshBasicMaterial color={BACKING} transparent depthWrite={false} />
      </mesh>
      <mesh ref={band} geometry={shape.band} renderOrder={3} visible={false}>
        <meshBasicMaterial color={strong} transparent depthWrite={false} toneMapped={false} />
      </mesh>
      <mesh ref={face} geometry={fleet ? chevron : disc} renderOrder={4}>
        <meshBasicMaterial color={marker.color} transparent depthWrite={false} />
      </mesh>
      {marker.contested && shape.gaps && (
        <mesh ref={gaps} geometry={shape.gaps} renderOrder={5} visible={false}>
          <meshBasicMaterial color={BACKING} transparent depthWrite={false} />
        </mesh>
      )}
      <mesh ref={well} geometry={shape.well} renderOrder={6} visible={false}>
        <meshBasicMaterial color={BACKING} transparent depthWrite={false} />
      </mesh>
      <mesh ref={real} geometry={sheet} renderOrder={7} visible={false} material={material} />
      {marker.custom && !fleet && (
        <mesh ref={halo} geometry={ring} renderOrder={8}>
          <meshBasicMaterial color={marker.color} transparent depthWrite={false} />
        </mesh>
      )}
    </group>
  );
}
