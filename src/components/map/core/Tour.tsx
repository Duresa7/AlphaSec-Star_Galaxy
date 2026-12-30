import { useEffect, useLayoutEffect, useRef, useState } from 'react';

export interface TourStep {
  /** The control to point at. Without one, the step sits in the middle of the screen. */
  target?: string;
  title: string;
  body: string;
}

const CARD = { w: 340, h: 210 };
const GAP = 16;

function placeCard(box: DOMRect | null) {
  const { innerWidth: w, innerHeight: h } = window;
  const width = Math.min(CARD.w, w - 32);
  if (!box) return { left: (w - width) / 2, top: Math.max(80, h / 2 - CARD.h / 2) };
  const clampX = (x: number) => Math.min(w - width - GAP, Math.max(GAP, x));
  const clampY = (y: number) => Math.min(h - CARD.h - GAP, Math.max(GAP, y));
  if (box.right + GAP + width < w) return { left: box.right + GAP, top: clampY(box.top) };
  if (box.left - GAP - width > 0) return { left: box.left - GAP - width, top: clampY(box.top) };
  const middle = clampX(box.left + box.width / 2 - width / 2);
  if (box.top > CARD.h + GAP * 2) return { left: middle, top: box.top - CARD.h - GAP };
  // No room on any side: at the far end of the screen it covers the least.
  return { left: middle, top: box.top + box.bottom > h ? GAP : clampY(box.bottom + GAP) };
}

/** Points at each control in turn. Steps whose control is not on screen are left out. */
export function Tour({ steps, onClose }: { steps: TourStep[]; onClose: () => void }) {
  const [available, setAvailable] = useState<TourStep[]>([]);
  // The tour can arrive together with the controls, so it looks for them once they are in place.
  useLayoutEffect(() => {
    setAvailable(steps.filter((s) => !s.target || document.querySelector(s.target)));
  }, [steps]);
  return available.length > 0 && <TourCard available={available} onClose={onClose} />;
}

function TourCard({ available, onClose }: { available: TourStep[]; onClose: () => void }) {
  const [index, setIndex] = useState(0);
  const [box, setBox] = useState<DOMRect | null>(null);
  const next = useRef<HTMLButtonElement>(null);
  const step = available[index];
  const last = index === available.length - 1;

  useLayoutEffect(() => {
    const measure = () =>
      setBox(
        step.target ? (document.querySelector(step.target)?.getBoundingClientRect() ?? null) : null,
      );
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [step]);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    return () => before?.focus?.();
  }, []);
  useEffect(() => {
    next.current?.focus();
  }, [index]);

  return (
    <div
      className="p-tour"
      role="dialog"
      aria-modal="true"
      aria-label={step.title}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
        else if (e.key === 'ArrowRight' && !last) setIndex(index + 1);
        else if (e.key === 'ArrowLeft' && index > 0) setIndex(index - 1);
        else if (e.key === 'Tab') {
          const buttons = [...e.currentTarget.querySelectorAll('button')];
          const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
          buttons[(at + (e.shiftKey ? -1 : 1) + buttons.length) % buttons.length]?.focus();
        } else return;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <div
        className="p-tour-light"
        data-empty={box ? undefined : ''}
        style={
          box
            ? {
                left: box.left - 6,
                top: box.top - 6,
                width: box.width + 12,
                height: box.height + 12,
              }
            : undefined
        }
      />
      <div className="p-tour-card" style={placeCard(box)}>
        <h2>{step.title}</h2>
        <p>{step.body}</p>
        <footer>
          <span>
            {index + 1} of {available.length}
          </span>
          {!last && (
            <button type="button" className="p-button" onClick={onClose}>
              Skip
            </button>
          )}
          {index > 0 && (
            <button type="button" className="p-button" onClick={() => setIndex(index - 1)}>
              Back
            </button>
          )}
          <button
            ref={next}
            type="button"
            className="p-button p-primary"
            onClick={() => (last ? onClose() : setIndex(index + 1))}
          >
            {last ? 'Start exploring' : 'Next'}
          </button>
        </footer>
      </div>
    </div>
  );
}
