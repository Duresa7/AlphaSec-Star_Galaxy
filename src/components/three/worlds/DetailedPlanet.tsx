import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useReducedMotion } from 'framer-motion';
import * as THREE from 'three';
import { borrowBake, canBake, isShelved, pictureKey, workshopOf, type Detailed } from './bake';
import {
  createAirMaterial,
  createCloudMaterial,
  createLandMaterial,
  createShared,
  showLook,
  showPictures,
} from './materials';
import { Around } from './Around';
import { evenBall, RING_TILT } from './shapes';

/** Pixels along a face, and how many pieces each is worked on in. */
const FULL = { side: 768, pieces: 6 };
const SMALL = { side: 256, pieces: 1 };
/** Shown within a moment, while the full one is made and while someone moves a slider. */
const ROUGH = { side: 128, pieces: 1, perFrame: 3 };
/** The very first one is made all at once, so that nobody ever sees the planet without it. */
const FIRST = { side: 96, pieces: 1 };
/** Seconds nothing has changed before the full one is made. */
const QUIET = 0.22;
/** From here on a planet fills enough of the screen to be made in full. */
const CLOSE = 64;

/** Corners along each side of a face, for a planet that is asked for in this much detail. */
const CORNERS = 1.6;

const TURN_PER_SECOND = 0.06;
/** Clouds drift on by themselves. */
const DRIFT_PER_SECOND = 0.018;

/** Seconds between two flashes in the busiest storm. Slow enough not to bother anybody's eyes. */
const BETWEEN_FLASHES = 0.7;

/** Lights up the clouds from within, here and there, twice in a row and then dark for a while. */
function strike(bolt: THREE.Vector4, storm: { since: number; wait: number }, power: number) {
  if (storm.since > storm.wait) {
    storm.since = 0;
    storm.wait = BETWEEN_FLASHES + (Math.random() * 3.5 + 0.4) * (1.3 - power);
    const up = Math.random() * 1.6 - 0.8;
    const around = Math.random() * Math.PI * 2;
    const out = Math.sqrt(1 - up * up);
    bolt.set(Math.cos(around) * out, up, Math.sin(around) * out, 0);
  }
  const { since } = storm;
  bolt.w = (0.5 + power) * (Math.exp(-since * 9) + 0.6 * Math.exp(-(((since - 0.22) * 16) ** 2)));
}

const RING_UP = new THREE.Vector3(0, 0, 1).applyEuler(RING_TILT);
const home = new THREE.Vector3();
const UPRIGHT = new THREE.Vector3(0, 1, 0);
/** How fast lava runs. */
const STREAM_PER_SECOND = 0.012;

type Loan = ReturnType<typeof borrowBake> & { key: string; sharp: boolean };
interface Progress {
  shown?: Loan;
  making?: Loan;
  /** What was wanted last, and how long until it counts as settled. */
  key: string;
  quiet: number;
  /** Pieces worked on in a frame. */
  pace: number;
}

/** A planet with mountains one can see against the sky, and with layers above them. */
export function DetailedPlanet({
  appearance,
  radius = 1,
  rotate = true,
  detail = CLOSE,
  onReady,
  waiting,
}: {
  appearance: Detailed;
  radius?: number;
  rotate?: boolean;
  detail?: number;
  onReady?: () => void;
  /** Shown until there is something to see, and for good where this cannot be drawn. */
  waiting: ReactNode;
}) {
  const gl = useThree((s) => s.gl);
  const able = useMemo(() => canBake(gl), [gl]);
  const still = useReducedMotion();
  const whole = useRef<THREE.Group>(null);
  const spin = useRef<THREE.Group>(null);
  const before = useRef<THREE.Group>(null);
  const [there, setThere] = useState(false);
  const [parts] = useState(() => {
    const shared = createShared();
    return {
      shared,
      land: createLandMaterial(shared),
      cloud: createCloudMaterial(shared),
      air: createAirMaterial(shared),
    };
  });
  const { shared, land, cloud, air } = parts;
  const large = detail >= CLOSE && radius > 0.6;
  const key = pictureKey(appearance);
  const progress = useRef<Progress>({ key: '', quiet: 0, pace: 3 });
  const drift = useRef(0);
  const storm = useRef({ since: 9, wait: 1 });
  const told = useRef(false);

  useEffect(() => showLook(shared, appearance), [shared, appearance]);
  useEffect(() => {
    const held = progress.current;
    return () => {
      held.shown?.giveBack();
      held.making?.giveBack();
      Object.assign(held, { shown: undefined, making: undefined, key: '' });
    };
  }, [gl]);
  useEffect(
    () => () => {
      land.dispose();
      cloud.dispose();
      air.dispose();
    },
    [land, cloud, air],
  );

  useFrame((_, dt) => {
    if (!able) {
      if (!told.current) onReady?.();
      told.current = true;
      return;
    }
    const seconds = Math.min(dt, 0.05);
    if (rotate && !still) {
      if (spin.current) spin.current.rotation.y += seconds * TURN_PER_SECOND;
      drift.current += seconds * DRIFT_PER_SECOND;
      shared.uCloudTurn.value.set(Math.cos(drift.current), Math.sin(drift.current));
      if (appearance.world.kind === 'lava') shared.uStream.value += seconds * STREAM_PER_SECOND;
      storm.current.since += seconds;
      const { lightning, storms } = appearance.world;
      if (lightning && storms) strike(shared.uBolt.value, storm.current, lightning);
      else shared.uBolt.value.w = 0;
    }
    if (whole.current && spin.current) {
      const { matrixWorld } = whole.current;
      home.setFromMatrixPosition(matrixWorld);
      shared.uHome.value.set(home.x, home.y, home.z, matrixWorld.getMaxScaleOnAxis());
      shared.uRingUp.value.copy(RING_UP).applyAxisAngle(UPRIGHT, -spin.current.rotation.y);
    }
    if (!workshopOf(gl).isReady(appearance.world.kind, true)) return;

    const now = progress.current;
    const show = (loan: Loan) => {
      now.shown?.giveBack();
      now.shown = loan;
      showPictures(shared, loan.bake.pictures, Math.round(detail * CORNERS));
      // At once, and not only when React gets to it.
      if (whole.current) whole.current.visible = true;
      if (before.current) before.current.visible = false;
      setThere(true);
      if (loan.sharp) onReady?.();
    };
    now.quiet = now.key === key ? now.quiet - dt : now.key ? QUIET : 0;
    now.key = key;
    const { making } = now;
    if (making) {
      // A rough one is always finished, so that there is something new to see while someone moves a
      // slider. A sharp one takes longer, and is dropped once it is no longer wanted.
      if (making.sharp && making.key !== key) {
        making.giveBack();
        now.making = undefined;
        return;
      }
      // As many pieces a frame as fit without the page slowing down.
      const change = dt < 0.027 ? 0.5 : dt > 0.031 ? -1 : 0;
      now.pace = Math.min(24, Math.max(1, now.pace + change));
      if (!making.bake.work(making.sharp ? Math.floor(now.pace) : ROUGH.perFrame)) return;
      now.making = undefined;
      return show(making);
    }
    const upToDate = now.shown?.key === key;
    if (upToDate && now.shown?.sharp) return;
    const size = large ? FULL : SMALL;
    if (!now.shown) {
      if (before.current) before.current.visible = false;
      // Several planets that are opened together take turns.
      if (!workshopOf(gl).isFirstNow()) return;
      const sharp = isShelved(gl, appearance, size.side);
      const { side, pieces } = sharp ? size : FIRST;
      const first = { ...borrowBake(gl, appearance, side, pieces), key, sharp };
      if (first.bake.work(Infinity)) show(first);
      // Someone else is still at the table.
      else first.giveBack();
      return;
    }
    const sharp = !large || (upToDate && now.quiet <= 0) || isShelved(gl, appearance, size.side);
    if (upToDate && !sharp) return;
    const { side, pieces } = sharp ? size : ROUGH;
    now.making = { ...borrowBake(gl, appearance, side, pieces), key, sharp };
  });

  const ball = evenBall(Math.round(detail * CORNERS));
  const shell = evenBall(24);
  const { clouds, atmosphere, world } = appearance;
  return (
    <>
      {!there && <group ref={before}>{waiting}</group>}
      <group ref={whole} scale={radius} visible={there}>
        <group ref={spin}>
          <mesh geometry={ball} material={land} />
          {(clouds > 0 || world.storms > 0) && (
            <mesh geometry={evenBall(48)} material={cloud} renderOrder={1} />
          )}
        </group>
        {atmosphere > 0 && <mesh geometry={shell} material={air} renderOrder={2} />}
        <Around look={appearance} shared={shared} close={large} still={Boolean(still) || !rotate} />
      </group>
    </>
  );
}
