import { useEffect, useState, type ReactNode } from 'react';
import { animate, motion, useDragControls, useMotionValue, useReducedMotion } from 'framer-motion';

const project = (velocity: number) => ((velocity / 1000) * 0.99) / (1 - 0.99);

/**
 * Bottom sheet for phones. It follows the finger, keeps the speed of a flick, and settles on the
 * nearest of a few heights. The handle is also a button, so it works without dragging.
 */
export function Sheet({
  heights,
  snap,
  onSnap,
  onDismiss,
  className,
  label,
  children,
}: {
  /** Visible heights in pixels, smallest first. */
  heights: number[];
  snap: number;
  onSnap: (index: number) => void;
  onDismiss?: () => void;
  className: string;
  label: string;
  children: ReactNode;
}) {
  const reduce = useReducedMotion();
  const controls = useDragControls();
  const visible = heights[Math.min(snap, heights.length - 1)];
  const y = useMotionValue(0);
  const [entered, setEntered] = useState(false);

  useEffect(() => {
    if (!entered) {
      y.set(reduce ? -visible : 0);
      setEntered(true);
    }
    const run = animate(
      y,
      -visible,
      reduce ? { duration: 0 } : { type: 'spring', bounce: 0, duration: 0.42 },
    );
    return () => run.stop();
  }, [visible, y, reduce, entered]);

  return (
    <motion.section
      className={`p-sheet ${className}`}
      aria-label={label}
      style={{ y, height: visible }}
      drag="y"
      dragListener={false}
      dragControls={controls}
      dragMomentum={false}
      dragConstraints={{ top: -heights[heights.length - 1], bottom: 0 }}
      dragElastic={0.08}
      onDragEnd={(_, info) => {
        const landing = -y.get() - project(info.velocity.y);
        if (onDismiss && landing < heights[0] * 0.5) return onDismiss();
        const nearest = heights.reduce(
          (best, h, i) => (Math.abs(h - landing) < Math.abs(heights[best] - landing) ? i : best),
          0,
        );
        onSnap(nearest);
        animate(y, -heights[nearest], {
          type: 'spring',
          bounce: 0.12,
          duration: 0.4,
          velocity: info.velocity.y,
        });
      }}
    >
      <button
        type="button"
        className="p-sheet-handle"
        aria-label={snap < heights.length - 1 ? 'Show more' : 'Show less'}
        onPointerDown={(e) => controls.start(e)}
        onClick={() => onSnap(snap < heights.length - 1 ? snap + 1 : 0)}
      >
        <span aria-hidden="true" />
      </button>
      {children}
    </motion.section>
  );
}
