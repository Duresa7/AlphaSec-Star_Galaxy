import { useEffect, useState } from 'react';
import { useHolders } from '../core/hooks';
import { factionOf, idOf, markerIdOf, type Resolved } from '../core/selection';
import { frameListeners, mapView } from '../scene/mapView';
import { shipLabel } from './roster';
import { TargetLines } from './TargetLines';
import { closeUpTargets, holderKey } from './targets';
import { useDress } from './tone';
import './upclose.css';

/** True from the moment the camera is nearly there until it leaves. */
function useArrived(id: string) {
  const [arrived, setArrived] = useState(false);
  useEffect(() => {
    const follow = () => {
      const { placeId, remaining } = mapView;
      setArrived(Boolean(placeId?.startsWith(id)) && remaining < 0.25);
    };
    frameListeners.add(follow);
    return () => void frameListeners.delete(follow);
  }, [id]);
  return arrived;
}

/** What lies over the picture while something is seen up close, in Modern and Console. */
export function UpClose({ resolved }: { resolved: Resolved }) {
  const id = idOf(resolved);
  const arrived = useArrived(markerIdOf(resolved));
  useEffect(() => () => closeUpTargets.clear(), [id]);
  return (
    <div className="up up-over" {...useDress(factionOf(resolved))}>
      <div className="up-tint" data-open={arrived ? '' : undefined} aria-hidden="true" />
      {resolved.kind === 'planet' ? (
        <PlanetLines key={id} resolved={resolved} on={arrived} />
      ) : (
        <TargetLines
          key={id}
          targets={closeUpTargets}
          rest={resolved.kind === 'fleet' ? resolved.fleet.modelType : null}
          on={arrived}
          nameOf={(key) =>
            resolved.kind === 'fleet'
              ? shipLabel(resolved.fleet, key)
              : (resolved.system.planets.find((p) => p.id === key)?.name ?? '')
          }
        />
      )}
    </div>
  );
}

function PlanetLines({
  resolved: { planet },
  on,
}: {
  resolved: Extract<Resolved, { kind: 'planet' }>;
  on: boolean;
}) {
  const [first] = useHolders(planet);
  return (
    <TargetLines targets={closeUpTargets} rest={holderKey(first.id)} on={on} nameOf={() => ''} />
  );
}
