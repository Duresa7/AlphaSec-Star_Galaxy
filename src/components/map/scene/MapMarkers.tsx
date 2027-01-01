import { useEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useGalaxyUIStore } from '@/store/galaxyUIStore';
import { createMarkerLayer } from './markerLayer';
import type { Marker } from './markers';

/** All places and fleets on the map: plain signs from afar, and the things themselves close by. */
export function MapMarkers({
  markers,
  plain,
}: {
  /** In the order of the stack. Markers that overlap must not trade places while the map moves. */
  markers: Marker[];
  /** Keeps their size and stays a sign however near they are, unless a planet was designed. */
  plain: boolean;
}) {
  const root = useRef<THREE.Group>(null);
  const layer = useRef<ReturnType<typeof createMarkerLayer>>(null);
  useEffect(
    () => () => {
      layer.current?.dispose();
      layer.current = null;
    },
    [],
  );
  useFrame(({ camera, gl }, dt) => {
    if (!root.current) return;
    layer.current ??= createMarkerLayer(root.current);
    const { searchQuery, hoveredId } = useGalaxyUIStore.getState();
    const ratio = gl.getPixelRatio();
    layer.current.step(camera, dt, { markers, plain, searchQuery, hoveredId, ratio });
  });
  return <group ref={root} />;
}
