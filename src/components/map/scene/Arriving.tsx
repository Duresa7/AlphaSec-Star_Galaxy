import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { stepSpring } from '@/components/three/cameraRig';
import { markerBefore, noteCloseUp } from './continuity';
import { MARKER_VIEW } from './markerPictures';
import { pictureMaterial, sheet as sheetShape } from './markerShapes';
import type { Held } from './pictureStore';

/** As brisk as the camera descends, so that both come to rest together. */
const SPEED = 4.6;

/** How much of the marker is still in what has been opened: from one to nothing. */
const Left = createContext<RefObject<number>>({ current: 0 });

/**
 * Lets whatever is opened grow out of its marker while the camera flies there, and tells the marker
 * where to go on from on the way back. Opened any other way, it is simply there.
 */
export function Arriving({
  id,
  size,
  children,
}: {
  /** The marker it belongs to. */
  id: string;
  /**
   * Gives it its own size and tells that, in the measure of the marker. It is asked once a frame,
   * right here: a size set any later would be multiplied by one worked out for the frame before.
   */
  size: (dt: number) => number;
  children: ReactNode;
}) {
  const group = useRef<THREE.Group>(null);
  const before = useRef<ReturnType<typeof markerBefore>>(undefined);
  const left = useRef(0);
  const rate = useRef(0);
  const last = useRef(0);
  useFrame((_, dt) => {
    const now = size(dt);
    if (!group.current || !now) return;
    if (before.current === undefined) {
      before.current = markerBefore(id);
      left.current = before.current ? 1 : 0;
    } else {
      const seconds = Math.min(dt, 0.05);
      [left.current, rate.current] = stepSpring(left.current, rate.current, 0, SPEED, seconds);
    }
    const { size: was = now, aside } = before.current ?? {};
    group.current.scale.setScalar((was / now) ** left.current);
    group.current.position.set(aside?.x ?? 0, 0, aside?.z ?? 0).multiplyScalar(left.current);
    last.current = now * group.current.scale.x;
  });
  useEffect(() => () => noteCloseUp(id, last.current), [id]);
  return (
    <Left value={left}>
      <group ref={group}>{children}</group>
    </Left>
  );
}

/** The picture on the marker, for as long as the thing itself is still loading. */
export function MarkerStandIn({
  picture,
  reach,
}: {
  picture: RefObject<Held | null>;
  reach: number;
}) {
  const sheet = useRef<THREE.Mesh>(null);
  const left = useContext(Left);
  const [material] = useState(pictureMaterial);
  useEffect(() => () => material.dispose(), [material]);
  useFrame(({ camera }) => {
    const mesh = sheet.current;
    const texture = picture.current?.texture;
    if (!mesh?.parent) return;
    mesh.visible = Boolean(texture) && left.current > 0.01;
    if (!texture) return;
    material.uniforms.uPicture.value = texture;
    material.uniforms.uOpacity.value = Math.min(1, left.current * 3);
    mesh.parent.getWorldQuaternion(mesh.quaternion).invert().multiply(camera.quaternion);
  });
  return (
    <mesh ref={sheet} geometry={sheetShape} material={material} scale={reach} visible={false} />
  );
}

/** How something is turned as seen from where its picture was taken. */
const seenFrom = (eye: readonly [number, number, number]) =>
  new THREE.Quaternion()
    .setFromRotationMatrix(
      new THREE.Matrix4().lookAt(
        new THREE.Vector3(...eye),
        new THREE.Vector3(),
        new THREE.Vector3(0, 1, 0),
      ),
    )
    .invert();

const POSES = {
  planet: seenFrom(MARKER_VIEW.planet.eye),
  /** Its nose points up on the map, and along +Z in its file. */
  ship: seenFrom(MARKER_VIEW.ship.eye).multiply(
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI),
  ),
};
const REST = new THREE.Quaternion();
const around = new THREE.Quaternion();

/** Shows the side that the marker showed, and turns to its own place on the way. */
export function FacingAsBefore({
  pose,
  turn = 0,
  children,
}: {
  pose: keyof typeof POSES;
  /** How far it is turned around once it is there. */
  turn?: number;
  children: ReactNode;
}) {
  const group = useRef<THREE.Group>(null);
  const left = useContext(Left);
  useFrame(({ camera }) => {
    const own = around.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, turn);
    group.current?.quaternion
      .copy(camera.quaternion)
      .multiply(POSES[pose])
      .slerp(turn ? own : REST, 1 - left.current);
  });
  return (
    <group ref={group} rotation-y={turn}>
      {children}
    </group>
  );
}
