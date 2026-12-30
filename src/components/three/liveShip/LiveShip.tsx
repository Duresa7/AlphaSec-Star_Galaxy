import {
  Component,
  Suspense,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import { useReducedMotion } from 'framer-motion';
import { followPageTime } from './clock';
import { createLiveShip } from './createLiveShip';

export type ShipVersion = 'light' | 'full';

export interface LiveShipProps {
  /** Where the ship's two files are. One address is used for both versions. */
  model: string | Record<ShipVersion, string>;
  /** Full for anything seen up close. Light for lists, escorts and crowds. */
  version?: ShipVersion;
  /** Flames, lamps and living windows. Off shows the same ship, lit and still. */
  effects?: boolean;
  /** Shown while the file loads, and for good if it cannot be loaded. */
  fallback?: ReactNode;
  onError?: () => void;
}

class LoadGuard extends Component<
  { fallback: ReactNode; onError?: () => void; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch() {
    this.props.onError?.();
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

let born = 0;

function Ship({ url, version, effects }: { url: string; version: ShipVersion; effects: boolean }) {
  const { scene } = useGLTF(url);
  const still = useReducedMotion() ?? false;
  const invalidate = useThree((state) => state.invalidate);
  // Two ships of one class must not flicker together, so each has its own moment.
  const [moment] = useState(() => (born++ * 61.803) % 997);
  const ship = useMemo(() => createLiveShip(scene, version, moment), [scene, version, moment]);
  useEffect(() => () => ship.dispose(), [ship]);
  useLayoutEffect(() => {
    ship.setEffects(effects);
    invalidate();
  }, [ship, effects, still, invalidate]);
  useFrame(() => {
    followPageTime(still);
    ship.update();
  }, -1);
  return <primitive object={ship.object} />;
}

/**
 * One fleet ship, complete with its engines and lights. Put it in a group to place,
 * turn or scale it. The nose points along +Z and the longest side is 1 unit.
 */
export function LiveShip({
  model,
  version = 'full',
  effects = true,
  fallback = null,
  onError,
}: LiveShipProps) {
  const url = typeof model === 'string' ? model : model[version];
  return (
    <LoadGuard key={url} fallback={fallback} onError={onError}>
      <Suspense fallback={fallback}>
        <Ship url={url} version={version} effects={effects} />
      </Suspense>
    </LoadGuard>
  );
}
