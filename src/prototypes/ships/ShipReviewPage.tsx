import { useCallback, useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { ShipPreviewGrid } from './ShipPreviewGrid';
import { createSharedView } from './sharedView';
import { LoadingNote, ShipStage, type LightingMode } from './ShipStage';
import { REVIEW_SHIPS, STAGE_NOTE, type Version } from './ships';

// The fleet builder defines these on its overlay, so the real cards need them here too.
const MODAL_TOKENS = {
  '--m-raised': '#191d27',
  '--m-inset': '#0c0e14',
  '--m-line': 'rgba(255, 255, 255, 0.07)',
  '--m-line-strong': 'rgba(255, 255, 255, 0.13)',
  '--m-text': '#eef1f6',
  '--m-text-dim': '#a3adbe',
  '--m-state': '#5ad6f0',
  '--m-state-soft': 'rgba(90, 214, 240, 0.13)',
  '--m-radius-md': '12px',
  '--m-radius-sm': '8px',
} as CSSProperties;

interface ChoiceProps<T extends string> {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}

function Choice<T extends string>({ label, value, options, onChange }: ChoiceProps<T>) {
  return (
    <div role="group" aria-label={label} className="flex rounded-md bg-white/10 p-0.5">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
          className="cursor-pointer rounded-[5px] px-3 py-1.5 text-sm text-white/70 transition-colors hover:text-white focus-visible:outline-2 focus-visible:outline-[#ffe08a] aria-pressed:bg-white/90 aria-pressed:text-[#0b0d13]"
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function ShipReviewPage() {
  const [params, setParams] = useSearchParams();
  const [view, setView] = useState(createSharedView);
  const [skyFailed, setSkyFailed] = useState(false);

  const index = Math.max(
    0,
    REVIEW_SHIPS.findIndex((ship) => ship.id === params.get('ship')),
  );
  const ship = REVIEW_SHIPS[index];
  const page = params.get('page') === 'previews' ? 'previews' : 'ship';
  const lighting: LightingMode = params.get('light') === 'proposed' ? 'proposed' : 'fleet';
  const comparing = params.get('compare') === '1' && Boolean(ship.currentModel);
  const escorts = params.get('escorts') === '1';
  const effects = params.get('effects') !== 'off';
  const version: Version = params.get('version') === 'light' ? 'light' : 'full';
  const file = ship.files[version];
  const stageNote = STAGE_NOTE[ship.stage];

  const update = useCallback(
    (changes: Record<string, string | null>) =>
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          for (const [key, value] of Object.entries(changes)) {
            if (value === null) next.delete(key);
            else next.set(key, value);
          }
          return next;
        },
        { replace: true },
      ),
    [setParams],
  );

  const step = useCallback(
    (by: number) => {
      const next = (index + by + REVIEW_SHIPS.length) % REVIEW_SHIPS.length;
      update({ ship: REVIEW_SHIPS[next].id, page: null });
    },
    [index, update],
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === 'ArrowRight') step(1);
      else if (event.key === 'ArrowLeft') step(-1);
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [step]);

  const stage = { lighting, view, onSkyError: () => setSkyFailed(true) };

  return (
    <main className="fixed inset-0 flex flex-col bg-[#030308] text-white">
      <header className="z-10 flex flex-wrap items-center gap-x-6 gap-y-3 border-b border-white/10 bg-[#0b0d13] px-5 py-3">
        <h1 className="mr-auto text-base font-semibold">Fleet ship review</h1>
        <Choice
          label="Page"
          value={page}
          options={[
            { value: 'ship', label: 'One ship' },
            { value: 'previews', label: 'Fleet builder previews' },
          ]}
          onChange={(value) => update({ page: value === 'ship' ? null : value })}
        />
        <Choice
          label="Effects"
          value={effects ? 'on' : 'off'}
          options={[
            { value: 'on', label: 'Effects on' },
            { value: 'off', label: 'Effects off' },
          ]}
          onChange={(value) => update({ effects: value === 'on' ? null : value })}
        />
        {page === 'ship' && ship.stage === 'finished' && (
          <Choice
            label="Version"
            value={version}
            options={[
              { value: 'full', label: 'Full version' },
              { value: 'light', label: 'Light version' },
            ]}
            onChange={(value) => update({ version: value === 'full' ? null : value })}
          />
        )}
        {page === 'ship' && (
          <Choice
            label="Lighting"
            value={lighting}
            options={[
              { value: 'fleet', label: 'Fleet View lighting' },
              { value: 'proposed', label: 'Proposed lighting' },
            ]}
            onChange={(value) => update({ light: value === 'fleet' ? null : value })}
          />
        )}
      </header>

      {page === 'previews' ? (
        <div className="min-h-0 flex-1 overflow-y-auto" style={MODAL_TOKENS}>
          <p className="mx-auto w-full max-w-[1060px] px-4 pt-6 pb-4 text-sm text-white/70">
            All seven at the size, angle and lighting the fleet builder uses. Point at a card to
            bring it to life.
          </p>
          <ShipPreviewGrid effects={effects} onPick={(id) => update({ ship: id, page: null })} />
        </div>
      ) : (
        <>
          <section className="relative flex min-h-0 flex-1">
            <div className="relative min-w-0 flex-1">
              <ShipStage
                {...stage}
                ship={ship}
                version={version}
                effects={effects}
                label={`${ship.name}, new model`}
                escorts={escorts && !comparing}
              />
              {comparing && <p className="absolute top-4 right-4 text-sm font-medium">New</p>}
            </div>
            {comparing && ship.currentModel && (
              <div className="relative min-w-0 flex-1 border-l border-white/15">
                <ShipStage
                  {...stage}
                  ship={ship.currentModel}
                  label={`${ship.name}, current model`}
                />
                <p className="absolute top-4 right-4 text-sm font-medium">On the site today</p>
              </div>
            )}

            <div className="pointer-events-none absolute top-4 left-5 max-w-sm pr-5">
              <h2 className="text-2xl font-semibold" aria-live="polite">
                {ship.name}
              </h2>
              <p className="text-sm text-white/80">
                {ship.shipClass}, {ship.side}
              </p>
              {!comparing && (
                <>
                  <p className="mt-2 text-sm text-white/70">{ship.note}</p>
                  {stageNote && <p className="mt-2 text-sm text-[#ffe08a]">{stageNote}</p>}
                  <p className="mt-2 text-sm text-white/70 tabular-nums">
                    {file.triangles.toLocaleString('en-GB')} triangles, {file.megabytes.toFixed(2)}{' '}
                    MB
                  </p>
                </>
              )}
              <LoadingNote />
              {skyFailed && lighting === 'fleet' && (
                <p role="status" className="mt-2 text-sm text-[#ffe08a]">
                  The app&apos;s sky reflection map did not download, so this looks darker than the
                  live Fleet View.
                </p>
              )}
            </div>

            <div className="absolute right-5 bottom-4 flex flex-wrap justify-end gap-2">
              {ship.currentModel ? (
                <ToggleButton
                  pressed={comparing}
                  onClick={() => update({ compare: comparing ? null : '1' })}
                >
                  Compare with current
                </ToggleButton>
              ) : (
                <p className="self-center text-sm text-white/70">New ship, nothing to compare</p>
              )}
              {!comparing && (
                <ToggleButton
                  pressed={escorts}
                  onClick={() => update({ escorts: escorts ? null : '1' })}
                >
                  Show escorts
                </ToggleButton>
              )}
              <ToggleButton onClick={() => setView(createSharedView())}>Reset view</ToggleButton>
            </div>
            <p className="pointer-events-none absolute bottom-5 left-5 text-sm text-white/70">
              Drag to rotate, scroll to zoom
            </p>
          </section>

          <nav
            aria-label="Ships"
            className="flex items-stretch gap-1 border-t border-white/10 bg-[#0b0d13] p-2"
          >
            <StepButton label="Previous ship" onClick={() => step(-1)}>
              <ChevronLeft size={18} aria-hidden="true" />
            </StepButton>
            <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto">
              {REVIEW_SHIPS.map((item, i) => (
                <button
                  key={item.id}
                  type="button"
                  aria-current={i === index}
                  onClick={() => update({ ship: item.id })}
                  className="min-w-max flex-1 cursor-pointer rounded-md px-3 py-2 text-sm text-white/70 transition-colors hover:bg-white/5 hover:text-white focus-visible:outline-2 focus-visible:outline-[#ffe08a] aria-[current=true]:bg-white/15 aria-[current=true]:text-white"
                >
                  {item.name}
                </button>
              ))}
            </div>
            <StepButton label="Next ship" onClick={() => step(1)}>
              <ChevronRight size={18} aria-hidden="true" />
            </StepButton>
          </nav>
        </>
      )}
    </main>
  );
}

function ToggleButton({
  pressed,
  onClick,
  children,
}: {
  pressed?: boolean;
  onClick: () => void;
  children: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className="cursor-pointer rounded-md border border-white/20 bg-[#0b0d13]/85 px-3 py-1.5 text-sm text-white/80 transition-colors hover:border-white/40 hover:text-white focus-visible:outline-2 focus-visible:outline-[#ffe08a] aria-pressed:border-white/90 aria-pressed:bg-white/90 aria-pressed:text-[#0b0d13]"
    >
      {children}
    </button>
  );
}

function StepButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="grid w-10 shrink-0 cursor-pointer place-items-center rounded-md text-white/80 transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-[#ffe08a]"
    >
      {children}
    </button>
  );
}
