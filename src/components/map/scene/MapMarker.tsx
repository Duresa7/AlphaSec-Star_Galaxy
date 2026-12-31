import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import type * as THREE from 'three';
import { useGalaxyUIStore } from '@/store/galaxyUIStore';
import { markerMatches } from '../core/search';
import { lightOf } from '../upclose/light';
import { closeUpBefore, forgetMarker, noteMarker } from './continuity';
import { drawnRadius, showsReal } from './markerPictures';
import { mapView, paintedRadius } from './mapView';
import { BACKING, base, chevron, disc, pictureMaterial, ring, sheet } from './markerShapes';
import { screenSpots, type Marker } from './markers';
import { holdPicture, releasePicture, type Held } from './pictureStore';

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

/** A ship is narrow, so it may be longer than the arrow it takes the place of. */
const SHIP = 1.12;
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
  const own = base[fleet ? 'fleet' : 'planet'];
  const group = useRef<THREE.Group>(null);
  const back = useRef<Painted>(null);
  const face = useRef<Painted>(null);
  const halo = useRef<Painted>(null);
  const plate = useRef<Painted>(null);
  const floor = useRef<Painted>(null);
  const line = useRef<Painted>(null);
  const real = useRef<THREE.Mesh>(null);
  const [material] = useState(pictureMaterial);
  const light = useMemo(() => lightOf(marker.color), [marker.color]);
  const held = useRef<Held>(null);
  const grown = useRef(1);
  const near = useRef(false);
  /** How much of the real thing is showing. */
  const share = useRef(0);
  /** How much larger it still is than a marker, just after coming back from it. */
  const extra = useRef<number>(null);

  useEffect(() => () => material.dispose(), [material]);
  useEffect(() => () => forgetMarker(marker.id), [marker.id]);
  useEffect(
    () => () => {
      if (held.current) releasePicture(held.current);
      held.current = null;
    },
    [picture?.key],
  );

  useFrame(({ camera }, dt) => {
    if (!group.current) return;
    const { searchQuery, hoveredId } = useGalaxyUIStore.getState();
    const matched = markerMatches(marker, searchQuery);
    const target = hoveredId === marker.id ? HOVER : 1;
    grown.current += (target - grown.current) * Math.min(1, dt * 16);

    const depth = camera.position.distanceTo(group.current.position);
    const painted = paintedRadius(marker.size, depth, mapView.height);
    near.current =
      matched && (plain ? marker.designed : showsReal(camera.position.y, near.current));
    const wanted = near.current && inSight(marker.id);
    if (wanted && picture) held.current ??= holdPicture(picture);
    else if (held.current) {
      releasePicture(held.current);
      held.current = null;
    }
    const texture = held.current?.texture ?? null;
    if (texture) material.uniforms.uPicture.value = texture;

    const scale =
      marker.size * (plain ? 1 : drawnRadius(painted, marker.size, mapView.height) / painted);
    if (extra.current === null) {
      const before = closeUpBefore(marker.id);
      extra.current = before && texture ? before / scale : 1;
      if (before && texture) share.current = 1;
    }
    extra.current = 1 + (extra.current - 1) * Math.exp(-dt * SETTLE_PER_SECOND);
    const size = scale * grown.current * extra.current;
    group.current.scale.setScalar(size);
    group.current.quaternion.copy(camera.quaternion);
    noteMarker(marker.id, size);

    const goal = texture ? 1 : 0;
    share.current += (goal - share.current) * (1 - Math.exp(-dt * FADE_PER_SECOND));
    if (Math.abs(goal - share.current) < 0.004) share.current = goal;
    const s = share.current;
    const alpha = matched ? 1 : 0.14;
    show(back.current, alpha * 0.7 * (1 - s));
    show(face.current, alpha * (1 - s));
    show(halo.current, alpha * 0.55 * (1 - s));
    show(plate.current, 0.6 * s);
    show(floor.current, 0.3 * s);
    show(line.current, s);
    if (real.current) {
      // Whole before the sign on top of it has gone, so that nothing shines through in between.
      real.current.visible = s > 0;
      material.uniforms.uOpacity.value = Math.min(1, s * 2.5);
    }
  });

  return (
    <group ref={group} position={[marker.x, 0, marker.z]} renderOrder={rank}>
      <mesh ref={back} geometry={fleet ? chevron : disc} scale={1.22} renderOrder={1}>
        <meshBasicMaterial color={BACKING} transparent depthWrite={false} />
      </mesh>
      <mesh ref={plate} geometry={own.plate} renderOrder={2} visible={false}>
        <meshBasicMaterial color={BACKING} transparent depthWrite={false} />
      </mesh>
      {fleet && (
        <mesh ref={floor} geometry={base.fleet.floor} renderOrder={3} visible={false}>
          <meshBasicMaterial color={light} transparent depthWrite={false} toneMapped={false} />
        </mesh>
      )}
      <mesh
        ref={line}
        geometry={marker.contested && !fleet ? base.planet.brokenLine : own.line}
        renderOrder={3}
        visible={false}
      >
        <meshBasicMaterial color={light} transparent depthWrite={false} toneMapped={false} />
      </mesh>
      <mesh
        ref={real}
        geometry={sheet}
        scale={(picture?.reach ?? 1) * (fleet ? SHIP : 1)}
        renderOrder={4}
        visible={false}
        material={material}
      />
      <mesh ref={face} geometry={fleet ? chevron : disc} renderOrder={5}>
        <meshBasicMaterial color={marker.color} transparent depthWrite={false} />
      </mesh>
      {marker.custom && !fleet && (
        <mesh ref={halo} geometry={ring} renderOrder={6}>
          <meshBasicMaterial color={marker.color} transparent depthWrite={false} />
        </mesh>
      )}
    </group>
  );
}
