import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Minus, Plus, X } from 'lucide-react';
import { useFactionStore } from '@/store/factionStore';
import { TOPDOWN_MARKER_MAX_SIZE, TOPDOWN_MARKER_MIN_SIZE } from '@/config/topDownMarkerConfig';
import { FactionIcon } from './FactionIcon';
import { useFaction } from './hooks';
import { splitList, unknownFaction } from './text';
import { useDraft, useHandOver, type Commit } from './useDraft';

/* Small controls all looks and both builders use. They carry no layout of their own. */

export function IconButton({
  label,
  children,
  className = '',
  ...rest
}: { label: string } & React.ComponentProps<'button'>) {
  return (
    <button type="button" className={`p-icon ${className}`} aria-label={label} {...rest}>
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
  label: ReactNode;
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

interface TextProps {
  label: string;
  value: string;
  onChange: Commit<string>;
  placeholder?: string;
  /** Every keystroke counts, for forms that keep their own draft. */
  live?: boolean;
}

function useText({ value, onChange, live }: Pick<TextProps, 'value' | 'onChange' | 'live'>) {
  const draft = useDraft(value, onChange);
  return live ? { ...draft, value, onChange: (text: string) => onChange(text) } : draft;
}

export function TextField({
  label,
  placeholder,
  maxLength = 60,
  autoFocus,
  live = false,
  ...rest
}: TextProps & { maxLength?: number; autoFocus?: boolean }) {
  const draft = useText({ ...rest, live });
  return (
    <Field label={label}>
      {(id) => (
        <input
          id={id}
          className="p-input"
          value={draft.value}
          maxLength={maxLength}
          placeholder={placeholder}
          autoFocus={autoFocus}
          data-autofocus={autoFocus || undefined}
          onChange={(e) => draft.onChange(e.target.value)}
          onBlur={draft.onBlur}
          onKeyDown={(e) => {
            draft.onEscape(e);
            if (e.key === 'Enter' && !live) e.currentTarget.blur();
          }}
        />
      )}
    </Field>
  );
}

export function TextArea({
  label,
  placeholder,
  rows = 4,
  live = false,
  ...rest
}: TextProps & { rows?: number }) {
  const draft = useText({ ...rest, live });
  return (
    <Field label={label}>
      {(id) => (
        <textarea
          id={id}
          className="p-input"
          rows={rows}
          value={draft.value}
          placeholder={placeholder}
          onChange={(e) => draft.onChange(e.target.value)}
          onBlur={draft.onBlur}
          onKeyDown={draft.onEscape}
        />
      )}
    </Field>
  );
}

/** A list of factions with the icon of the chosen one in the field. */
export function Marked({ faction, children }: { faction: string; children: ReactNode }) {
  return (
    <div className="p-marked">
      <FactionIcon faction={useFaction(faction)} />
      {children}
    </div>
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
  const factions = useFactionStore((s) => s.factions);
  return (
    <Field label={label}>
      {(id) => (
        <Marked faction={value}>
          <select
            id={id}
            className="p-input"
            value={value}
            onChange={(e) => onChange(e.target.value)}
          >
            {/* Without this the browser would show the first faction, which is not the one it has. */}
            {!factions.some((f) => f.id === value) && (
              <option value={value}>{unknownFaction(value)}</option>
            )}
            {factions.map((f) => (
              <option key={f.id} value={f.id}>
                {f.label}
              </option>
            ))}
          </select>
        </Marked>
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
  /** Older rows can lack a number, which shows as an empty field. */
  value: number | undefined;
  onChange: Commit<number>;
  min?: number;
  max?: number;
  step?: number;
}) {
  const known = value !== undefined && Number.isFinite(value);
  // A stored number can be beyond the limit. It can only go down, but not all the way at once.
  const limit = known ? Math.max(max, value) : max;
  const bounded = (n: number) => Math.min(limit, Math.max(min, n));
  const draft = useDraft(
    known ? String(value) : '',
    (text, contested) => {
      const parsed = parseInt(text, 10);
      if (!Number.isNaN(parsed)) return onChange(bounded(parsed), contested);
    },
    (a, b) => parseInt(a, 10) === parseInt(b, 10),
  );
  return (
    <div className="p-stepper" role="group" aria-label={label}>
      <button
        type="button"
        aria-label={`${label}: less`}
        disabled={!known || value <= min}
        onClick={() => known && onChange(bounded(value - step))}
      >
        <Minus aria-hidden="true" />
      </button>
      <input
        aria-label={label}
        inputMode="numeric"
        value={draft.value}
        placeholder="?"
        style={{ width: `${Math.max(3, draft.value.length) + 1}ch` }}
        onChange={(e) => draft.onChange(e.target.value)}
        onBlur={draft.onBlur}
        onKeyDown={(e) => {
          draft.onEscape(e);
          if (e.key === 'Enter') draft.onBlur();
        }}
      />
      <button
        type="button"
        aria-label={`${label}: more`}
        disabled={known && value >= max}
        onClick={() => onChange(known ? bounded(value + step) : Math.max(min, 1))}
      >
        <Plus aria-hidden="true" />
      </button>
    </div>
  );
}

/** Something done to a list, whatever is in it by then. */
export type ListChange = (items: string[]) => string[];

/** Takes out one item, which is mostly still where it was. */
const without =
  (item: string, at: number): ListChange =>
  (items) => {
    const spot = items[at] === item ? at : items.indexOf(item);
    return items.filter((_, i) => i !== spot);
  };

/** A list you add to with Enter, in place of typing everything into one comma-separated line. */
export function ListField({
  label,
  items,
  onChange,
  placeholder,
}: {
  label: string;
  items: string[];
  onChange: Commit<ListChange>;
  placeholder: string;
}) {
  const [draft, setDraft] = useState('');
  const { now: add, wait } = useHandOver((changed) => {
    const typed = splitList(draft);
    const missing = (list: string[]) => typed.filter((t) => !list.includes(t));
    const refused =
      missing(items).length > 0 && onChange((list) => [...list, ...missing(list)], changed);
    if (refused) return refused;
    setDraft('');
  });
  return (
    <Field label={label}>
      {(id) => (
        <div className="p-list">
          {items.map((item, at) => (
            <span key={`${at}-${item}`} className="p-chip">
              {item}
              <button
                type="button"
                aria-label={`Remove ${item}`}
                onClick={() => onChange(without(item, at))}
              >
                <X aria-hidden="true" />
              </button>
            </span>
          ))}
          <input
            id={id}
            value={draft}
            placeholder={items.length ? 'Add another' : placeholder}
            onChange={(e) => {
              wait();
              setDraft(e.target.value);
            }}
            onBlur={add}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && draft.trim()) {
                e.preventDefault();
                add();
              }
              if (e.key !== 'Backspace' || draft || !items.length) return;
              onChange(without(items[items.length - 1], items.length - 1));
            }}
          />
        </div>
      )}
    </Field>
  );
}

export function Slider({
  label,
  value,
  min = 0,
  max = 1,
  step = 0.01,
  format,
  disabled,
  onChange,
}: {
  label: ReactNode;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  format: (value: number) => string;
  disabled?: boolean;
  onChange: (n: number) => void;
}) {
  return (
    <Field label={label}>
      {(id) => (
        <div className="p-range">
          <input
            id={id}
            type="range"
            min={min}
            max={max}
            step={step}
            value={value}
            disabled={disabled}
            aria-valuetext={format(value)}
            onChange={(e) => onChange(Number(e.target.value))}
          />
          <output htmlFor={id}>{format(value)}</output>
        </div>
      )}
    </Field>
  );
}

export const MarkerSizeField = ({
  label = 'Marker size',
  ...props
}: {
  value: number;
  onChange: (n: number) => void;
  label?: string;
}) => (
  <Slider
    label={label}
    min={TOPDOWN_MARKER_MIN_SIZE}
    max={TOPDOWN_MARKER_MAX_SIZE}
    step={0.1}
    format={(n) => n.toFixed(1)}
    {...props}
  />
);

export function ColorField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (color: string) => void;
}) {
  const id = useId();
  return (
    <div className="p-color">
      <label htmlFor={id}>{label}</label>
      <input id={id} type="color" value={value} onChange={(e) => onChange(e.target.value)} />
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
    if (ref.current?.closest('[inert]')) return;
    ref.current?.focus({ preventScroll: true });
  }, [focusKey]);
  return (
    <h2 ref={ref} tabIndex={-1} className="p-heading">
      {children}
    </h2>
  );
}
