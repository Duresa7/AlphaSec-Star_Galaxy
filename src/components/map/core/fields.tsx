import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Minus, Plus, X } from 'lucide-react';
import { useFactionStore } from '@/store/factionStore';
import { TOPDOWN_MARKER_MAX_SIZE, TOPDOWN_MARKER_MIN_SIZE } from '@/config/topDownMarkerConfig';

/* Small controls both looks and both builders use. They carry no layout of their own. */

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

/**
 * Text that is handed over when its field is left, so one edit is one step to undo. With `live`
 * every keystroke counts, for forms that keep their own draft.
 */
function useDraft(value: string, onChange: (v: string) => void, live: boolean) {
  const [draft, setDraft] = useState<string | null>(null);
  return {
    value: live ? value : (draft ?? value),
    onChange: (next: string) => (live ? onChange(next) : setDraft(next)),
    /** Escape puts the old words back, and only then means anything else. */
    onEscape: (e: KeyboardEvent<HTMLElement>) => {
      if (e.key !== 'Escape' || draft === null) return;
      e.preventDefault();
      setDraft(null);
    },
    onBlur: () => {
      if (draft !== null && draft.trim() !== value) onChange(draft.trim());
      setDraft(null);
    },
  };
}

interface TextProps {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  live?: boolean;
}

export function TextField({
  label,
  placeholder,
  maxLength = 60,
  autoFocus,
  live = false,
  ...rest
}: TextProps & { maxLength?: number; autoFocus?: boolean }) {
  const draft = useDraft(rest.value, rest.onChange, live);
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
  const draft = useDraft(rest.value, rest.onChange, live);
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
              if (e.key === 'Enter' && draft.trim()) {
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
  label: string;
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

export const MarkerSizeField = (props: { value: number; onChange: (n: number) => void }) => (
  <Slider
    label="Marker size"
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
    ref.current?.focus({ preventScroll: true });
  }, [focusKey]);
  return (
    <h2 ref={ref} tabIndex={-1} className="p-heading">
      {children}
    </h2>
  );
}
