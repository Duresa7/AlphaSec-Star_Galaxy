import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Check, Minus, Pencil, Plus, Trash2, X } from 'lucide-react';
import type { Fleet, FleetShipEntry, Planet } from '@/types';
import { shipCatalog } from '@/data/shipCatalog';
import { CUSTOM_SHIP_CLASSES } from '@/constants/ships';
import {
  addOrIncrementCustomShipEntry,
  clampCustomShipQuantity,
  CUSTOM_SHIP_QUANTITY_MAX,
} from '@/utils/fleetComposition';
import { PLANET_PRESETS } from '@/config/planetPresets';
import { hasPlanetModel } from '@/utils/planetModels';
import {
  addFaction,
  dismissToast,
  notify,
  patchFaction,
  patchPlanet,
  removeFaction,
  setControl,
  undo,
  useProto,
} from '../core/store';
import { useFactionStats } from './hooks';
import { count, planetColor, planetPresetId, readableOnDark } from './text';

/* Small pieces all three versions use. They carry no layout; each version styles and arranges them. */

export function Dot({ color }: { color: string }) {
  return <span className="p-dot" style={{ background: color }} aria-hidden="true" />;
}

export function IconButton({
  label,
  children,
  className = '',
  ...rest
}: { label: string } & React.ComponentProps<'button'>) {
  return (
    <button
      type="button"
      className={`p-icon ${className}`}
      aria-label={label}
      title={label}
      {...rest}
    >
      {children}
    </button>
  );
}

export function Switch({
  checked,
  onChange,
  children,
}: {
  checked: boolean;
  onChange: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      className="p-switch"
      onClick={onChange}
    >
      <span className="p-switch-text">{children}</span>
      <span className="p-switch-track" aria-hidden="true">
        <span />
      </span>
    </button>
  );
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: (id: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div className="p-field">
      <label htmlFor={id}>{label}</label>
      {children(id)}
      {hint && <p className="p-hint">{hint}</p>}
    </div>
  );
}

export function TextField({
  label,
  value,
  onChange,
  placeholder,
  maxLength = 60,
  autoFocus,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  maxLength?: number;
  autoFocus?: boolean;
}) {
  return (
    <Field label={label}>
      {(id) => (
        <input
          id={id}
          className="p-input"
          value={value}
          maxLength={maxLength}
          placeholder={placeholder}
          autoFocus={autoFocus}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </Field>
  );
}

export function TextArea({
  label,
  value,
  onChange,
  placeholder,
  rows = 4,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  rows?: number;
}) {
  return (
    <Field label={label}>
      {(id) => (
        <textarea
          id={id}
          className="p-input"
          rows={rows}
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </Field>
  );
}

export function FactionSelect({
  value,
  onChange,
  label = 'Faction',
}: {
  value: string;
  onChange: (id: string) => void;
  label?: string;
}) {
  const factions = useProto((s) => s.factions);
  return (
    <Field label={label}>
      {(id) => (
        <select
          id={id}
          className="p-input"
          value={value}
          onChange={(e) => onChange(e.target.value)}
        >
          {factions.map((f) => (
            <option key={f.id} value={f.id}>
              {f.label}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

export function Stepper({
  label,
  value,
  onChange,
  min = 0,
  max = 99999,
  step = 1,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
  min?: number;
  max?: number;
  step?: number;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const parsed = parseInt(draft, 10);
    if (!Number.isNaN(parsed)) onChange(Math.min(max, Math.max(min, parsed)));
    setDraft(null);
  };
  return (
    <div className="p-stepper" role="group" aria-label={label}>
      <button
        type="button"
        aria-label={`${label}: less`}
        disabled={value <= min}
        onClick={() => onChange(Math.max(min, value - step))}
      >
        <Minus aria-hidden="true" />
      </button>
      <input
        aria-label={label}
        inputMode="numeric"
        value={draft ?? String(value)}
        style={{ width: `${Math.max(3, String(draft ?? value).length) + 1}ch` }}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && commit()}
      />
      <button
        type="button"
        aria-label={`${label}: more`}
        disabled={value >= max}
        onClick={() => onChange(Math.min(max, value + step))}
      >
        <Plus aria-hidden="true" />
      </button>
    </div>
  );
}

/** A list you add to with Enter, in place of typing everything into one comma-separated line. */
export function ListField({
  label,
  items,
  onChange,
  placeholder,
}: {
  label: string;
  items: string[];
  onChange: (items: string[]) => void;
  placeholder: string;
}) {
  const [draft, setDraft] = useState('');
  const add = () => {
    const next = draft
      .split(',')
      .map((t) => t.trim())
      .filter((t) => t && !items.includes(t));
    if (next.length) onChange([...items, ...next]);
    setDraft('');
  };
  return (
    <Field label={label}>
      {(id) => (
        <div className="p-list">
          {items.map((item) => (
            <span key={item} className="p-chip">
              {item}
              <button
                type="button"
                aria-label={`Remove ${item}`}
                onClick={() => onChange(items.filter((t) => t !== item))}
              >
                <X aria-hidden="true" />
              </button>
            </span>
          ))}
          <input
            id={id}
            value={draft}
            placeholder={items.length ? 'Add another' : placeholder}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={add}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                add();
              }
              if (e.key === 'Backspace' && !draft && items.length) onChange(items.slice(0, -1));
            }}
          />
        </div>
      )}
    </Field>
  );
}

export function MarkerSizeField({
  value,
  onChange,
}: {
  value: number;
  onChange: (n: number) => void;
}) {
  return (
    <Field label="Marker size">
      {(id) => (
        <div className="p-range">
          <input
            id={id}
            type="range"
            min={0.5}
            max={6}
            step={0.1}
            value={value}
            onChange={(e) => onChange(parseFloat(e.target.value))}
          />
          <output htmlFor={id}>{value.toFixed(1)}</output>
        </div>
      )}
    </Field>
  );
}

/* ── Who controls a planet ───────────────────────────────── */

const controlOf = (planet: Planet) =>
  Object.entries(planet.factionControl ?? { [planet.faction]: 100 })
    .filter((e): e is [string, number] => (e[1] ?? 0) > 0)
    .sort((a, b) => b[1] - a[1]);

export function ControlBars({ planet }: { planet: Planet }) {
  const factions = useProto((s) => s.factions);
  const rows = controlOf(planet);
  return (
    <div className="p-control">
      <div className="p-control-strip" aria-hidden="true">
        {rows.map(([id, pct]) => (
          <span
            key={id}
            style={{ flexGrow: pct, background: factions.find((f) => f.id === id)?.barColor }}
          />
        ))}
      </div>
      <ul>
        {rows.map(([id, pct]) => {
          const faction = factions.find((f) => f.id === id);
          return (
            <li key={id}>
              <Dot color={faction?.barColor ?? '#808080'} />
              <span>{faction?.label ?? 'Unknown'}</span>
              <b>{pct}%</b>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function ControlEditor({ planet }: { planet: Planet }) {
  const factions = useProto((s) => s.factions);
  const control = Object.fromEntries(controlOf(planet));
  // Keep the row order fixed while dragging, otherwise sliders swap places under the hand.
  const present = factions.filter((f) => (control[f.id] ?? 0) > 0);
  const absent = factions.filter((f) => !((control[f.id] ?? 0) > 0));
  return (
    <div className="p-control">
      {present.map((f) => (
        <div key={f.id} className="p-control-row" style={{ ['--tone' as string]: f.barColor }}>
          <label htmlFor={`${planet.id}-${f.id}`}>
            <Dot color={f.barColor} />
            <span>{f.label}</span>
          </label>
          <output>{control[f.id]}%</output>
          <input
            id={`${planet.id}-${f.id}`}
            type="range"
            min={0}
            max={100}
            value={control[f.id]}
            disabled={present.length === 1}
            onChange={(e) => setControl(planet, f.id, parseInt(e.target.value, 10))}
          />
        </div>
      ))}
      {absent.length > 0 && (
        <select
          className="p-input"
          aria-label="Add a faction to this planet"
          value=""
          onChange={(e) => {
            const share = present.length === 1 ? 20 : 10;
            if (e.target.value) setControl(planet, e.target.value, share);
          }}
        >
          <option value="">Add a faction…</option>
          {absent.map((f) => (
            <option key={f.id} value={f.id}>
              {f.label}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}

/* ── How a planet looks ──────────────────────────────────── */

const swatch = (preset: (typeof PLANET_PRESETS)[number]) => {
  const { colorLow, colorMid, colorHigh } = preset.appearance;
  return `radial-gradient(circle at 34% 30%, ${colorHigh}, ${colorMid} 45%, ${colorLow} 95%)`;
};

export function PresetPicker({
  activeId,
  onPick,
}: {
  activeId: string | null;
  onPick: (preset: (typeof PLANET_PRESETS)[number]) => void;
}) {
  return (
    <div className="p-presets" role="group" aria-label="Kind of world">
      {PLANET_PRESETS.map((preset) => (
        <button
          key={preset.id}
          type="button"
          aria-pressed={activeId === preset.id}
          title={preset.description}
          onClick={() => onPick(preset)}
        >
          <span style={{ background: swatch(preset) }} aria-hidden="true" />
          {preset.label}
        </button>
      ))}
    </div>
  );
}

export function LookEditor({ planet }: { planet: Planet }) {
  const patch = (p: Partial<Planet>) => patchPlanet(planet.systemId, planet.id, p);
  const colorId = useId();
  const active = planet.appearance
    ? (PLANET_PRESETS.find(
        (p) =>
          p.appearance.surface === planet.appearance?.surface &&
          p.appearance.colorMid === planet.appearance.colorMid &&
          p.appearance.renderStyle === planet.appearance.renderStyle,
      )?.id ?? null)
    : planetPresetId(planet);
  return (
    <div className="p-look">
      {hasPlanetModel(planet.id) ? (
        <p className="p-hint">
          This planet uses its own 3D model, so its surface cannot be restyled.
        </p>
      ) : (
        <>
          <PresetPicker
            activeId={active}
            onPick={(preset) =>
              patch({
                appearance: {
                  ...preset.appearance,
                  seed: planet.appearance?.seed ?? preset.appearance.seed,
                },
              })
            }
          />
          <div className="p-inline">
            {planet.appearance && (
              <button
                type="button"
                className="p-link"
                onClick={() =>
                  patch({
                    appearance: {
                      ...planet.appearance!,
                      seed: Math.floor(Math.random() * 100000),
                    },
                  })
                }
              >
                Shuffle the land
              </button>
            )}
            {planet.appearance && (
              <button
                type="button"
                className="p-link"
                onClick={() => patch({ appearance: undefined })}
              >
                Reset surface
              </button>
            )}
            <button
              type="button"
              className="p-link"
              onClick={() => notify('The full planet builder comes in a later round.')}
            >
              Open full builder
            </button>
          </div>
        </>
      )}
      <div className="p-inline">
        <label htmlFor={colorId}>Marker colour</label>
        <input
          id={colorId}
          type="color"
          value={planetColor(planet)}
          onChange={(e) => patch({ customColor: e.target.value })}
        />
        {planet.customColor && (
          <button
            type="button"
            className="p-link"
            onClick={() => patch({ customColor: undefined })}
          >
            Reset colour
          </button>
        )}
      </div>
    </div>
  );
}

/* ── What a fleet is made of ─────────────────────────────── */

export function ShipList({ fleet }: { fleet: Fleet }) {
  if (!fleet.composition?.length) {
    return <p className="p-empty">No ship list yet.</p>;
  }
  return (
    <ul className="p-ships">
      {fleet.composition.map((entry) => (
        <li key={entry.catalogId}>
          <span>
            {entry.name}
            <small>{entry.shipClass}</small>
          </span>
          <b>{entry.quantity.toLocaleString('en-US')}</b>
        </li>
      ))}
    </ul>
  );
}

export function ShipsEditor({
  entries,
  onChange,
}: {
  entries: FleetShipEntry[];
  onChange: (entries: FleetShipEntry[]) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [shipClass, setShipClass] = useState<string>(CUSTOM_SHIP_CLASSES[0]);
  const [quantity, setQuantity] = useState(1);

  const addCatalog = (id: string) => {
    const model = shipCatalog.find((s) => s.id === id);
    if (!model) return;
    onChange(
      entries.some((e) => e.catalogId === id)
        ? entries.map((e) => (e.catalogId === id ? { ...e, quantity: e.quantity + 1 } : e))
        : [
            ...entries,
            {
              catalogId: model.id,
              name: model.name,
              shipClass: model.shipClass,
              modelType: model.modelType,
              quantity: 1,
            },
          ],
    );
  };

  return (
    <div className="p-ships-edit">
      {entries.length > 0 && (
        <ul className="p-ships">
          {entries.map((entry) => (
            <li key={entry.catalogId}>
              <span>
                {entry.name}
                <small>{entry.shipClass}</small>
              </span>
              <Stepper
                label={`${entry.name} count`}
                value={entry.quantity}
                min={1}
                onChange={(n) =>
                  onChange(
                    entries.map((e) =>
                      e.catalogId === entry.catalogId ? { ...e, quantity: n } : e,
                    ),
                  )
                }
              />
              <IconButton
                label={`Remove ${entry.name}`}
                onClick={() => onChange(entries.filter((e) => e.catalogId !== entry.catalogId))}
              >
                <X aria-hidden="true" />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
      <div className="p-add-ships" role="group" aria-label="Add ships">
        {shipCatalog
          .filter((s) => !entries.some((e) => e.catalogId === s.id))
          .map((s) => (
            <button key={s.id} type="button" className="p-pill" onClick={() => addCatalog(s.id)}>
              <Plus aria-hidden="true" />
              {s.name}
            </button>
          ))}
        <button
          type="button"
          className="p-pill"
          aria-expanded={adding}
          onClick={() => setAdding(!adding)}
        >
          <Plus aria-hidden="true" />
          Your own ship
        </button>
      </div>
      {adding && (
        <form
          className="p-own-ship"
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) return;
            onChange(
              addOrIncrementCustomShipEntry(entries, { name, shipClass, quantityToAdd: quantity }),
            );
            setName('');
            setQuantity(1);
            setAdding(false);
          }}
        >
          <TextField label="Ship name" value={name} onChange={setName} maxLength={30} autoFocus />
          <Field label="Class">
            {(id) => (
              <select
                id={id}
                className="p-input"
                value={shipClass}
                onChange={(e) => setShipClass(e.target.value)}
              >
                {CUSTOM_SHIP_CLASSES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            )}
          </Field>
          <Stepper
            label="How many"
            value={quantity}
            min={1}
            max={CUSTOM_SHIP_QUANTITY_MAX}
            onChange={(n) => setQuantity(clampCustomShipQuantity(n))}
          />
          <button type="submit" className="p-button" disabled={!name.trim()}>
            Add ship
          </button>
        </form>
      )}
    </div>
  );
}

/* ── Deleting ────────────────────────────────────────────── */

/** Asks once, in place, instead of deleting on the first click as today. */
export function DeleteButton({ what, onDelete }: { what: string; onDelete: () => void }) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <button type="button" className="p-button p-danger" onClick={() => setAsking(true)}>
        <Trash2 aria-hidden="true" />
        Delete {what}
      </button>
    );
  }
  return (
    <div className="p-confirm" role="group" aria-label={`Delete this ${what}?`}>
      <span>Delete this {what}?</span>
      <button type="button" className="p-button p-danger" autoFocus onClick={onDelete}>
        Delete
      </button>
      <button type="button" className="p-button" onClick={() => setAsking(false)}>
        Keep
      </button>
    </div>
  );
}

/* ── Factions ────────────────────────────────────────────── */

export function FactionManager() {
  const stats = useFactionStats();
  const [open, setOpen] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [color, setColor] = useState('#4DD0E1');
  const newId = useId();
  return (
    <div className="p-factions">
      <ul>
        {stats.map((f) => (
          <li key={f.id}>
            <div className="p-faction-head">
              <Dot color={f.color} />
              <span style={{ color: readableOnDark(f.color) }}>{f.label}</span>
              <IconButton
                label={open === f.id ? `Finish editing ${f.label}` : `Edit ${f.label}`}
                aria-expanded={open === f.id}
                onClick={() => setOpen(open === f.id ? null : f.id)}
              >
                {open === f.id ? <Check aria-hidden="true" /> : <Pencil aria-hidden="true" />}
              </IconButton>
            </div>
            {open === f.id && (
              <div className="p-faction-form">
                <TextField
                  label="Name"
                  value={f.label}
                  maxLength={30}
                  onChange={(label) => patchFaction(f.id, { label })}
                />
                <div className="p-inline">
                  <label htmlFor={`${f.id}-mark`}>Map marker</label>
                  <input
                    id={`${f.id}-mark`}
                    type="color"
                    value={f.markerColor}
                    onChange={(e) => patchFaction(f.id, { markerColor: e.target.value })}
                  />
                  <label htmlFor={`${f.id}-bar`}>Bars and text</label>
                  <input
                    id={`${f.id}-bar`}
                    type="color"
                    value={f.color}
                    onChange={(e) => patchFaction(f.id, { barColor: e.target.value })}
                  />
                </div>
                {f.builtin ? (
                  <p className="p-hint">Built-in factions cannot be deleted.</p>
                ) : (
                  <>
                    {f.planets + f.fleets > 0 && (
                      <p className="p-hint">
                        Deleting it hands {count(f.planets, 'planet')} and{' '}
                        {count(f.fleets, 'fleet')} to Neutral.
                      </p>
                    )}
                    <DeleteButton
                      what="faction"
                      onDelete={() => {
                        removeFaction(f.id);
                        setOpen(null);
                      }}
                    />
                  </>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
      <form
        className="p-new-faction"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          addFaction(name, color, color);
          setName('');
        }}
      >
        <label htmlFor={newId}>New faction</label>
        <div>
          <input
            type="color"
            value={color}
            aria-label="New faction colour"
            onChange={(e) => setColor(e.target.value)}
          />
          <input
            id={newId}
            className="p-input"
            value={name}
            maxLength={30}
            placeholder="Name"
            onChange={(e) => setName(e.target.value)}
          />
          <button type="submit" className="p-button" disabled={!name.trim()}>
            Add
          </button>
        </div>
      </form>
    </div>
  );
}

/* ── Messages ────────────────────────────────────────────── */

export function ToastHost() {
  const toast = useProto((s) => s.toast);
  const [paused, setPaused] = useState(false);
  const [last, setLast] = useState(toast);
  if (toast && toast !== last) setLast(toast);
  useEffect(() => {
    if (!toast || paused) return;
    const timer = window.setTimeout(dismissToast, toast.undo ? 7000 : 4200);
    return () => window.clearTimeout(timer);
  }, [toast, paused]);
  return (
    <div
      className="p-toast"
      role="status"
      data-open={toast ? '' : undefined}
      inert={!toast}
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
    >
      <span>{last?.message}</span>
      {last?.undo && (
        <button type="button" className="p-link" onClick={undo}>
          Undo
        </button>
      )}
      <IconButton label="Dismiss" onClick={dismissToast}>
        <X aria-hidden="true" />
      </IconButton>
    </div>
  );
}

/** Moves focus to a panel's heading when what it shows changes, so keyboard users follow along. */
export function PanelHeading({ children, focusKey }: { children: ReactNode; focusKey: string }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const active = document.activeElement;
    // Leave focus alone on the map, and in a form field that has just asked for it.
    if (active?.closest('.map-surface') || active?.matches('.p-input')) return;
    ref.current?.focus({ preventScroll: true });
  }, [focusKey]);
  return (
    <h2 ref={ref} tabIndex={-1} className="p-heading">
      {children}
    </h2>
  );
}
