import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import {
  cancelPlacement,
  dismissToast,
  setDataset,
  setQuery,
  setRole,
  setUiHidden,
  stageConflict,
  stageLoadFailure,
  stageSaveFailure,
  useProto,
} from './core/store';
import { mapCamera } from './scene/camera';
import type { DatasetId } from './core/sampleData';
import { Calm } from './calm/Calm';
import { Console } from './console/Console';
import { Modern } from './modern/Modern';
import './picker.css';
import './harness.css';
import './shared/base.css';

const VARIANTS = [
  { name: 'Calm', View: Calm },
  { name: 'Console', View: Console },
  { name: 'Modern', View: Modern },
];

const fromUrl = () => {
  const v = parseInt(new URLSearchParams(window.location.search).get('v') ?? '', 10);
  return v >= 1 && v <= VARIANTS.length ? v - 1 : 0;
};

export function MapUiPrototype() {
  const [current, setCurrent] = useState(fromUrl);
  const [run, setRun] = useState(0);

  const show = useCallback((index: number) => {
    // The place you have open stays open, so versions can be compared on the same thing.
    setUiHidden(false);
    setQuery('');
    cancelPlacement();
    dismissToast();
    setCurrent(index);
    const url = new URL(window.location.href);
    url.searchParams.set('v', String(index + 1));
    window.history.replaceState(window.history.state, '', url);
  }, []);
  const replay = useCallback(() => {
    setRun((n) => n + 1);
    mapCamera.replay();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable) return;
      const num = parseInt(e.key, 10);
      if (num >= 1 && num <= VARIANTS.length) show(num - 1);
      else if (e.key === 'ArrowRight') show((current + 1) % VARIANTS.length);
      else if (e.key === 'ArrowLeft') show((current - 1 + VARIANTS.length) % VARIANTS.length);
      else if (e.key === 'r' || e.key === 'R') replay();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [current, show, replay]);

  useEffect(() => {
    document.title = 'Map interface prototypes';
  }, []);

  // Rule of this page: it is only ever run without database settings.
  if (import.meta.env.VITE_SUPABASE_URL) {
    return (
      <p style={{ padding: 32, color: '#fff' }}>
        This prototype only runs without database settings. Start it from a folder that has no .env
        file.
      </p>
    );
  }

  const { View } = VARIANTS[current];
  return (
    <>
      <View key={`${current}:${run}`} />
      <Picker current={current} onPick={show} onReplay={replay} />
      <Tools />
    </>
  );
}

function Picker({
  current,
  onPick,
  onReplay,
}: {
  current: number;
  onPick: (i: number) => void;
  onReplay: () => void;
}) {
  const items = useRef<Array<HTMLButtonElement | null>>([]);
  const [box, setBox] = useState({ width: 0, x: 0 });
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const move = () => {
      const el = items.current[current];
      if (el) setBox({ width: el.offsetWidth, x: el.offsetLeft });
    };
    move();
    window.addEventListener('resize', move);
    return () => window.removeEventListener('resize', move);
  }, [current]);
  useEffect(() => {
    const frame = requestAnimationFrame(() => requestAnimationFrame(() => setReady(true)));
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <nav
      className="proto-picker"
      aria-label="Prototype variants"
      data-position="top"
      data-ready={ready ? '' : undefined}
    >
      <span
        className="proto-picker-highlight"
        aria-hidden="true"
        style={{ width: box.width, transform: `translateX(${box.x}px)` }}
      />
      {VARIANTS.map((v, i) => (
        <button
          key={v.name}
          ref={(el) => {
            items.current[i] = el;
          }}
          type="button"
          className="proto-picker-item"
          data-active={i === current ? '' : undefined}
          aria-current={i === current ? 'true' : undefined}
          onClick={() => onPick(i)}
        >
          {v.name}
        </button>
      ))}
      <span className="proto-picker-divider" aria-hidden="true" />
      <button
        type="button"
        className="proto-picker-item proto-picker-replay"
        aria-label="Replay animation (R)"
        onClick={onReplay}
      >
        ↻
      </button>
    </nav>
  );
}

const DATASETS: Array<[DatasetId, string]> = [
  ['sample', 'Sample galaxy'],
  ['worst', 'Worst case: long names, crowds'],
  ['empty', 'Empty galaxy'],
];

function Tools() {
  const role = useProto((s) => s.role);
  const dataset = useProto((s) => s.dataset);
  const [open, setOpen] = useState(false);
  const stage = (action: () => void) => () => {
    setOpen(false);
    action();
  };
  const roles = (['viewer', 'admin'] as const).map((r) => (
    <button key={r} type="button" aria-pressed={role === r} onClick={() => setRole(r)}>
      {r === 'viewer' ? 'Viewer' : 'Admin'}
    </button>
  ));
  return (
    <div className="proto-tools" role="group" aria-label="Prototype settings">
      {roles}
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Trigger className="proto-tools-more">
          <span className="proto-tools-long">Situations</span>
          <span className="proto-tools-short" aria-label="Prototype settings">
            Test
          </span>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content className="proto-tools-menu" sideOffset={8} collisionPadding={10}>
            <p>View as</p>
            {roles}
            <p>Data</p>
            {DATASETS.map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={dataset === id}
                onClick={stage(() => setDataset(id))}
              >
                {label}
              </button>
            ))}
            <p>When things go wrong (admin)</p>
            <button type="button" onClick={stage(stageSaveFailure)}>
              A save fails
            </button>
            <button type="button" onClick={stage(() => stageConflict(false))}>
              Someone else changed this
            </button>
            <button type="button" onClick={stage(() => stageConflict(true))}>
              Someone else deleted this
            </button>
            <button type="button" onClick={stage(stageLoadFailure)}>
              The map could not load
            </button>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </div>
  );
}
