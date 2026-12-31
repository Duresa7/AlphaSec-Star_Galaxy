import { useEffect, useState, type CSSProperties } from 'react';
import { clearArrival, useArrival } from './arrival';
import { Drawing } from './Drawing';
import type { Picture } from './pictures';
import { canDraw } from './screens';

/** Long enough to see what it is. */
const LEAST_MS = 1300;
/** The ships jump away, and the sky makes way for the map. */
const ENDING_MS = 900;
const PROGRESS = [0.18, 0.45, 0.8, 1];

/** Ships in flight. They pull away towards one point, and everything else comes past from there. */
export function Ships({ picture, onLeaving }: { picture: Picture; onLeaving: () => void }) {
  const { layers, towards, direction } = picture;
  const [dusty] = useState(canDraw);
  const step = useArrival((s) => s.step);
  const ready = useArrival((s) => s.map !== null);
  const wanted = Object.keys(layers).length;
  const [loaded, setLoaded] = useState(0);
  const [seenAt, setSeenAt] = useState<number>();
  const [leaving, setLeaving] = useState(false);
  const seen = loaded >= wanted;
  const count = () => setLoaded((n) => n + 1);

  useEffect(() => {
    if (seen) setSeenAt(performance.now());
  }, [seen]);
  useEffect(() => {
    if (!ready) return;
    // The map does not wait for pictures that are slower than it is.
    if (!seen) return clearArrival();
    if (seenAt === undefined) return;
    const timer = window.setTimeout(
      () => {
        setLeaving(true);
        onLeaving();
      },
      Math.max(0, LEAST_MS - (performance.now() - seenAt)),
    );
    return () => window.clearTimeout(timer);
  }, [ready, seen, seenAt, onLeaving]);
  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(clearArrival, ENDING_MS);
    return () => window.clearTimeout(timer);
  }, [leaving]);

  const layer = (src: string, className?: string) => (
    <img src={src} alt="" className={className} onLoad={count} />
  );
  const [x, y] = towards;
  const point = `${50 + x * (9 / 16) * 100}% ${50 + y * 100}%`;
  return (
    <div
      className="ld-ships"
      data-seen={seen ? '' : undefined}
      style={{ '--ld-towards': point } as CSSProperties}
    >
      <div className="ld-picture">
        <div className="ld-sky">{layer(layers.sky)}</div>
        <div className="ld-ship ld-far">
          <div>{layer(layers.far)}</div>
        </div>
        <div className="ld-ship ld-lead">
          <div>
            <div>
              {layer(layers.lead)}
              {layer(layers.glow, 'ld-glow')}
            </div>
          </div>
        </div>
        {layers.near && (
          <div className="ld-ship ld-near">
            <div>
              <div>{layer(layers.near)}</div>
            </div>
          </div>
        )}
      </div>
      {seen && dusty && <Drawing scene="dust" heading={direction} leave={leaving} />}
      <div className="ld-title">
        <p>Galaxy Map</p>
        <div>
          <i style={{ transform: `scaleX(${PROGRESS[step]})` }} />
        </div>
      </div>
    </div>
  );
}
