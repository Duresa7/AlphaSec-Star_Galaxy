import { useEffect, useMemo, useRef } from 'react';
import { useGalaxyDataStore } from '@/store/galaxyDataStore';
import { useFactionStore } from '@/store/factionStore';
import { count, unknownFaction } from '../core/text';
import { chartLanes, holdersOf } from './chart';
import { lanePointer, usePointedLane } from './pointed';
import './lanes.css';

const [WIDTH, GAP] = [268, 18];

/** What lane the pointer is on, where it goes and who holds the planets along it. */
export function LaneCard() {
  const name = usePointedLane((s) => s.name);
  const systems = useGalaxyDataStore((s) => s.systems);
  const factions = useFactionStore((s) => s.factions);
  const lane = useMemo(
    () => (name ? chartLanes(systems).find((l) => l.name === name) : undefined),
    [name, systems],
  );
  const card = useRef<HTMLDivElement>(null);

  // Beside the pointer, and always whole.
  useEffect(() => {
    if (!lane) return;
    const follow = () => {
      const [el, at] = [card.current, lanePointer.at];
      if (!el || !at) return;
      const x = Math.min(at.x + GAP, window.innerWidth - WIDTH - GAP);
      const below = at.y + GAP + el.offsetHeight + GAP < window.innerHeight;
      const y = below ? at.y + GAP : at.y - GAP - el.offsetHeight;
      el.style.transform = `translate(${x}px, ${y}px)`;
    };
    follow();
    // The map hears of a move first, and says where the pointer is.
    window.addEventListener('pointermove', follow);
    return () => window.removeEventListener('pointermove', follow);
  }, [lane]);

  if (!lane) return null;
  const held = holdersOf(lane, systems);
  const looks = new Map(factions.map((f) => [f.id, f]));
  const colorOf = (id: string) => looks.get(id)?.markerColor ?? '#808080';
  const { stops } = lane;
  return (
    <div ref={card} className="lane-card" style={{ width: WIDTH }}>
      <strong>{lane.name}</strong>
      <p>
        {stops[0].name} to {stops[stops.length - 1].name}, {count(stops.length, 'planet')}
      </p>
      <div className="lane-shares">
        {held.map(([id, n]) => (
          <i key={id} style={{ flexGrow: n, background: colorOf(id) }} />
        ))}
      </div>
      <ul>
        {held.map(([id, n]) => (
          <li key={id}>
            <i style={{ background: colorOf(id) }} />
            {looks.get(id)?.label ?? unknownFaction(id)}
            <b>{n}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}
