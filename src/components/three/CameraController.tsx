import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useThree, useFrame } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { useShallow } from 'zustand/react/shallow';
import { useGalaxySelectionStore } from '@/store/galaxySelectionStore';
import { useGalaxyUIStore } from '@/store/galaxyUIStore';
import { useGalaxyDataStore } from '@/store/galaxyDataStore';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { createCameraRig, type CameraPose, type CameraRig } from '@/components/three/cameraRig';
import { selectCameraPlace } from '@/components/three/cameraPlace';
import { crossfadeFrom } from '@/components/three/viewCrossfade';

/** How far a held pointer must travel before it counts as a drag and not a click. */
const DRAG_START_PX = 3;

const CONTROL_SPEEDS = {
  topdown: { pan: 1.5, rotate: 0 },
  system: { pan: 0.5, rotate: 0.5 },
  fleet: { pan: 0.5, rotate: 0.5 },
};

const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const _offset = new THREE.Vector3();
const _spherical = new THREE.Spherical();

function readPose(camera: THREE.Camera, controls: OrbitControlsImpl): CameraPose {
  _spherical.setFromVector3(_offset.subVectors(camera.position, controls.target));
  const { x, y, z } = controls.target;
  return {
    target: { x, y, z },
    distance: _spherical.radius,
    polar: _spherical.phi,
    azimuth: _spherical.theta,
  };
}

function writePose(camera: THREE.Camera, controls: OrbitControlsImpl, pose: CameraPose) {
  controls.target.set(pose.target.x, pose.target.y, pose.target.z);
  _spherical.set(pose.distance, pose.polar, pose.azimuth);
  camera.position.setFromSpherical(_spherical).add(controls.target);
  camera.lookAt(controls.target);
}

function applyLimits(controls: OrbitControlsImpl, rig: CameraRig) {
  // While the rig owns travel, discard the incidental pan from each half
  // of a pinch. Damping would otherwise carry it past the end of the move.
  controls.enableDamping = !rig.isMoving();
  const limits = rig.limits();
  controls.minDistance = limits.minDistance;
  controls.maxDistance = limits.maxDistance;
  controls.minPolarAngle = limits.minPolar;
  controls.maxPolarAngle = limits.maxPolar;
  controls.minAzimuthAngle = limits.minAzimuth;
  controls.maxAzimuthAngle = limits.maxAzimuth;
}

export function CameraController() {
  const controlsRef = useRef<OrbitControlsImpl>(null);
  const camera = useThree((s) => s.camera);
  const canvas = useThree((s) => s.gl.domElement);
  const eventSource = useThree((s) => s.events.connected as HTMLElement | undefined);
  const [rig] = useState(() => createCameraRig(prefersReducedMotion));
  const shownPlaceRef = useRef<string | null | undefined>(undefined);

  const viewMode = useGalaxySelectionStore((s) => s.viewMode);
  const selectedSystemId = useGalaxySelectionStore((s) => s.selectedSystemId);
  const selectedPlanetId = useGalaxySelectionStore((s) => s.selectedPlanetId);
  const selectedFleetId = useGalaxySelectionStore((s) => s.selectedFleetId);
  // Compared by value: saves and realtime updates replace these objects constantly.
  const { placeId, x, y, z } = useGalaxyDataStore(
    useShallow((s) =>
      selectCameraPlace(s, { viewMode, selectedSystemId, selectedPlanetId, selectedFleetId }),
    ),
  );
  const draggingCustomPlanet = useGalaxyUIStore((s) => s.draggingCustomPlanet);
  const draggingCustomFleet = useGalaxyUIStore((s) => s.draggingCustomFleet);

  // Before paint, so OrbitControls never runs a frame with the old view's limits.
  useLayoutEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;
    if (shownPlaceRef.current !== undefined) {
      rig.sync(readPose(camera, controls));
      if (shownPlaceRef.current !== placeId) {
        crossfadeFrom(canvas);
        // Consume leftover pan/rotation from the old view before writing the
        // new pose. Otherwise it can leak through when a drag interrupts early.
        controls.enableDamping = false;
        controls.update();
      }
    }
    shownPlaceRef.current = placeId;

    rig.show({ mode: viewMode, placeId, position: placeId === null ? null : { x, y, z } });
    writePose(camera, controls, rig.pose());
    applyLimits(controls, rig);
  }, [rig, camera, canvas, viewMode, placeId, x, y, z]);

  // A drag takes over travel. A wheel, middle-button dolly or pinch changes
  // only the radius, which the rig reads back before advancing each frame.
  useEffect(() => {
    const source = eventSource ?? canvas;
    const pressed = new Map<number, { x: number; y: number; dx: number; dy: number }>();

    const onWheel = (event: WheelEvent) => {
      const controls = controlsRef.current;
      if (!controls?.enabled || !controls.enableZoom || !event.deltaY) return;
      // OrbitControls counts every wheel event as one full notch, even a
      // single trackpad pixel. Keep its scale for a 100 px / 3 line notch.
      event.preventDefault();
      event.stopPropagation();
      const unit = event.deltaMode === 0 ? 100 : event.deltaMode === 1 ? 3 : 1;
      controls.dollyIn(0.95 ** ((-controls.zoomSpeed * event.deltaY) / unit));
      // Preserve reversals even when several events precede a single frame.
      if (rig.isMoving()) rig.sync(readPose(camera, controls));
    };
    const onDown = (event: PointerEvent) => {
      if (event.button === 1) return;
      pressed.set(event.pointerId, { x: event.clientX, y: event.clientY, dx: 0, dy: 0 });
    };
    const onMove = (event: PointerEvent) => {
      const start = pressed.get(event.pointerId);
      const controls = controlsRef.current;
      if (!start || !controls || !rig.isMoving()) return;
      start.dx = event.clientX - start.x;
      start.dy = event.clientY - start.y;
      if (Math.hypot(start.dx, start.dy) < DRAG_START_PX) return;
      if (pressed.size === 2) {
        // Both fingers travelling together pan. Opposing fingers (or one
        // stationary finger) pinch, even when their events arrive separately.
        const [a, b] = pressed.values();
        if (a.dx * b.dx + a.dy * b.dy <= 0) return;
      }
      rig.takeOver();
      applyLimits(controls, rig);
    };
    const onUp = (event: PointerEvent) => pressed.delete(event.pointerId);

    source.addEventListener('wheel', onWheel, { capture: true, passive: false });
    source.addEventListener('pointerdown', onDown, true);
    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onUp, true);
    return () => {
      source.removeEventListener('wheel', onWheel, true);
      source.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', onUp, true);
    };
  }, [rig, camera, canvas, eventSource]);

  useFrame((_, delta) => {
    const controls = controlsRef.current;
    if (!controls) return;
    rig.sync(readPose(camera, controls));

    const store = useGalaxySelectionStore.getState();
    const reset = store.resetCameraFlag && viewMode === 'topdown';
    if (reset) {
      store.clearResetCameraFlag();
      if (prefersReducedMotion()) crossfadeFrom(canvas);
      rig.reset();
    }
    if (store.zoomDelta !== 0) {
      store.clearZoomDelta();
      rig.zoomBy(store.zoomDelta);
    }

    const wasMoving = rig.isMoving();
    rig.step(delta);
    applyLimits(controls, rig);
    if (wasMoving || store.zoomDelta !== 0 || reset) {
      writePose(camera, controls, rig.pose());
    }
  });

  const speeds = CONTROL_SPEEDS[viewMode];
  const isMap = viewMode === 'topdown';

  // The distance and angle limits are set in applyLimits, never as props: props
  // would apply a new view's limits while the camera is still on its way there.
  return (
    <OrbitControls
      ref={controlsRef}
      dampingFactor={0.08}
      enablePan={!draggingCustomPlanet && !draggingCustomFleet}
      panSpeed={speeds.pan}
      screenSpacePanning={!isMap}
      enableZoom
      enableRotate={!isMap}
      rotateSpeed={speeds.rotate}
      zoomSpeed={0.9}
      touches={{ ONE: isMap ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN }}
      mouseButtons={{
        LEFT: THREE.MOUSE.PAN,
        MIDDLE: THREE.MOUSE.DOLLY,
        RIGHT: isMap ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE,
      }}
    />
  );
}
