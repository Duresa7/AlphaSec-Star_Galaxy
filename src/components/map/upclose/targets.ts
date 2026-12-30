import { useSyncExternalStore } from 'react';

/** Something in the picture that a line can lead to, in pixels from the corner of the picture. */
export interface Spot {
  /** What it is called on the panel. Empty for something that is only in the way. */
  key: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
  /** A place on the table and not a thing: a line may end there, but nothing goes around it. */
  flat?: boolean;
  /** The one of its kind that a line leads to, whatever others there are. */
  first?: boolean;
}

export interface Mark {
  key: string | null;
  /** Pointed at in the picture itself, or on a panel. */
  from: 'view' | 'panel';
}

const NOTHING: Mark = { key: null, from: 'panel' };

/**
 * What ties a picture to the panel beside it: where everything in the picture is right now, and
 * which of it someone points at. The places change with every frame, so they are kept outside React.
 */
export class Targets {
  spots: Spot[] = [];
  canvas: HTMLCanvasElement | null = null;
  /** Run once the places of a frame are known. */
  readonly drawn = new Set<() => void>();
  private pointed = NOTHING;
  private pinned = NOTHING;
  private readonly watchers = new Set<() => void>();

  /** What is pointed at, or else what was picked last. */
  get mark(): Mark {
    return this.pointed.key === null ? this.pinned : this.pointed;
  }
  get picked() {
    return this.pinned.key;
  }
  private change(apply: () => void) {
    const [mark, picked] = [this.mark, this.picked];
    apply();
    if (mark !== this.mark || picked !== this.picked) this.watchers.forEach((tell) => tell());
  }
  point(key: string | null, from: Mark['from'] = 'panel') {
    if (key === this.pointed.key && (key === null || from === this.pointed.from)) return;
    this.change(() => void (this.pointed = key === null ? NOTHING : { key, from }));
  }
  /** Stays marked until something else is picked, or the same again. */
  pick(key: string, from: Mark['from'] = 'panel') {
    this.change(() => {
      this.pinned = this.pinned.key === key ? NOTHING : { key, from };
      if (from === 'view') this.pointed = NOTHING;
    });
  }
  clear() {
    this.change(() => {
      this.pointed = NOTHING;
      this.pinned = NOTHING;
    });
  }
  /** The smallest thing under a pixel, so that a small ship in front of a large one can be hit. */
  at(x: number, y: number) {
    let found: Spot | null = null;
    const size = (s: Spot) => (s.right - s.left) * (s.bottom - s.top);
    for (const s of this.spots) {
      if (!s.key || s.flat || x < s.left || x > s.right || y < s.top || y > s.bottom) continue;
      if (!found || size(s) < size(found)) found = s;
    }
    return found?.key ?? null;
  }
  readonly watch = (tell: () => void) => {
    this.watchers.add(tell);
    return () => void this.watchers.delete(tell);
  };
}

/** The close-up on the map, and the stage of the builder over it. */
export const closeUpTargets = new Targets();
export const stageTargets = new Targets();

export const useMark = (targets: Targets) =>
  useSyncExternalStore(targets.watch, () => targets.mark);
export const usePicked = (targets: Targets) =>
  useSyncExternalStore(targets.watch, () => targets.picked);

/** For anything on a panel that stands for something in the picture. */
export const pointsAt = (targets: Targets, key: string | null) =>
  key === null
    ? {}
    : {
        'data-spot': key,
        onPointerEnter: (e: React.PointerEvent) => {
          if (e.pointerType !== 'touch') targets.point(key);
        },
        onPointerLeave: () => targets.point(null),
        onFocus: (e: React.FocusEvent) => {
          if (e.target.matches(':focus-visible')) targets.point(key);
        },
        onBlur: () => targets.point(null),
      };

/** What a holder of a planet is called among the spots, apart from any planet or ship. */
export const holderKey = (faction: string) => `holder:${faction}`;
