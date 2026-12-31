import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { Pencil } from 'lucide-react';
import { useDraft, type Commit } from '../core/useDraft';
import './inline.css';

/* Pieces of a panel that is read first and edited where it stands. */

function useAutoGrow(ref: RefObject<HTMLTextAreaElement | null>, value: string, on: boolean) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !on) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [ref, value, on]);
}

/**
 * Text that turns into its own editor where it stands. Enter or clicking away keeps the change,
 * Escape puts the old words back.
 */
export function Inline({ editable, ...rest }: InlineProps & { editable: boolean }) {
  const { value, placeholder, className = '' } = rest;
  if (editable) return <InlineEdit {...rest} />;
  return (
    <div className={`in-text ${className}`} data-empty={value ? undefined : ''}>
      {value || placeholder}
    </div>
  );
}

interface InlineProps {
  label: string;
  value: string;
  onChange: Commit<string>;
  placeholder: string;
  className?: string;
  long?: boolean;
  maxLength?: number;
}

function InlineEdit({
  label,
  value,
  onChange,
  placeholder,
  className = '',
  long,
  maxLength,
}: InlineProps) {
  const [editing, setEditing] = useState(false);
  const draft = useDraft(value, onChange);
  const area = useRef<HTMLTextAreaElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const returning = useRef(false);
  useAutoGrow(area, draft.value, editing);
  useEffect(() => {
    if (!editing) {
      if (returning.current) button.current?.focus();
      returning.current = false;
      return;
    }
    area.current?.focus();
    area.current?.select();
  }, [editing]);

  const finish = (keep: boolean) => {
    if (keep) draft.onBlur();
    else draft.drop();
    setEditing(false);
  };
  if (!editing) {
    return (
      <button
        ref={button}
        type="button"
        className={`in-text in-inline ${className}`}
        data-empty={draft.value ? undefined : ''}
        aria-label={`${label}: ${draft.value || 'empty'}. Edit`}
        onClick={() => setEditing(true)}
      >
        {draft.value || placeholder}
        <Pencil className="in-pencil" aria-hidden="true" />
      </button>
    );
  }
  return (
    <textarea
      ref={area}
      className={`in-text in-editing ${className}`}
      aria-label={label}
      rows={1}
      value={draft.value}
      maxLength={maxLength}
      placeholder={placeholder}
      onChange={(e) => draft.onChange(long ? e.target.value : e.target.value.replace(/\n/g, ' '))}
      onBlur={() => finish(true)}
      onKeyDown={(e) => {
        if (e.key === 'Escape' || (e.key === 'Enter' && !(long && e.shiftKey))) {
          e.preventDefault();
          e.stopPropagation();
          returning.current = true;
          finish(e.key === 'Enter');
        }
      }}
    />
  );
}

export function LongText(props: {
  label: string;
  value: string;
  onChange: Commit<string>;
  placeholder: string;
  editable: boolean;
}) {
  const [open, setOpen] = useState(false);
  const tall = props.value.length > 420;
  return (
    <div className="in-stack in-long">
      <Inline {...props} long className={`in-record${tall && !open ? ' in-clamp' : ''}`} />
      {tall && (
        <button type="button" className="p-link" onClick={() => setOpen(!open)}>
          {open ? 'Show less' : 'Read all of it'}
        </button>
      )}
    </div>
  );
}

/** A block that shows a tidy summary and opens its controls in the same spot. */
export function Fold({
  title,
  editable,
  summary,
  children,
}: {
  title: string;
  editable: boolean;
  summary: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <section className="in-block">
      <header>
        <h3>{title}</h3>
        {editable && (
          <button
            type="button"
            className="p-link"
            aria-label={open ? `Finish editing ${title}` : `Edit ${title}`}
            onClick={() => setOpen(!open)}
          >
            {open ? 'Done' : 'Edit'}
          </button>
        )}
      </header>
      {open && editable ? children : summary}
    </section>
  );
}

export function Chips({ items }: { items: string[] }) {
  const [open, setOpen] = useState(false);
  if (!items.length) return <p className="p-empty">None recorded.</p>;
  const shown = open ? items : items.slice(0, 8);
  return (
    <div className="in-chips">
      {shown.map((t, i) => (
        <span key={`${i}-${t}`} className="p-chip">
          {t}
        </span>
      ))}
      {items.length > 8 && (
        <button type="button" className="p-link" onClick={() => setOpen(!open)}>
          {open ? 'Show fewer' : `${items.length - 8} more`}
        </button>
      )}
    </div>
  );
}
