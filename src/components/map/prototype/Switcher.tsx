import { useEffect, useRef } from 'react';
import { reframe } from '../scene/mapView';
import { DIRECTIONS, setDirection, useDirection } from './direction';

/** Not part of any design: it only changes which one is on screen. */
export function Switcher() {
  const current = useDirection();
  // Each direction covers other edges of the screen, so the ships move over when it changes.
  const last = useRef(current);
  useEffect(() => {
    if (last.current === current) return;
    last.current = current;
    const frame = requestAnimationFrame(reframe);
    return () => cancelAnimationFrame(frame);
  }, [current]);
  return (
    <div className="sv-switcher" role="group" aria-label="Prototype: ship view">
      {DIRECTIONS.map(({ id, name }) => (
        <button
          key={id}
          type="button"
          aria-pressed={current === id}
          onClick={() => setDirection(id)}
        >
          {name}
        </button>
      ))}
    </div>
  );
}
