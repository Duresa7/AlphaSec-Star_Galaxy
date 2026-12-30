import { useId, useLayoutEffect, useRef, useState } from 'react';
import { findIcons, type FactionIconShape } from '@/data/factionIcons';
import { IconShape } from './FactionIcon';

/** Which key goes how far. Up and down go a whole row. */
const STEPS: Record<string, (row: number, last: number, at: number) => number> = {
  ArrowRight: (_, __, at) => at + 1,
  ArrowLeft: (_, __, at) => at - 1,
  ArrowDown: (row, _, at) => at + row,
  ArrowUp: (row, _, at) => at - row,
  Home: () => 0,
  End: (_, last) => last,
};

/** The icon a faction has and, once asked for, all the others to choose from. */
export function IconPicker({
  icon,
  color,
  name,
  note,
  warning,
  disabled,
  onPick,
}: {
  icon: FactionIconShape;
  color: string;
  /** The faction's name, to show the two together. */
  name: string;
  /** Where this icon comes from, when nobody picked it. */
  note?: string;
  warning?: string;
  disabled?: boolean;
  onPick: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const close = () => {
    setOpen(false);
    button.current?.focus();
  };
  return (
    <div
      className="p-icons"
      role="group"
      aria-label="Icon"
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !open) return;
        // Only this folds away. The panel around it stays.
        e.preventDefault();
        close();
      }}
    >
      <div className="p-icons-now">
        <IconShape shape={icon} color={color} className="p-icons-big" />
        <div>
          <span className="p-icons-sample">
            <IconShape shape={icon} color={color} />
            <span>{name || 'New faction'}</span>
          </span>
          <small>{note ? `${icon.name}, ${note}` : icon.name}</small>
        </div>
        <button
          ref={button}
          type="button"
          className="p-button"
          aria-expanded={open}
          disabled={disabled}
          onClick={() => setOpen(!open)}
        >
          {open ? 'Close' : 'Change icon'}
        </button>
      </div>
      {open && !disabled && (
        <Choices icon={icon} color={color} warning={warning} onPick={onPick} onDone={close} />
      )}
    </div>
  );
}

function Choices({
  icon,
  color,
  warning,
  onPick,
  onDone,
}: {
  icon: FactionIconShape;
  color: string;
  warning?: string;
  onPick: (id: string) => void;
  onDone: () => void;
}) {
  const [query, setQuery] = useState('');
  const found = findIcons(query);
  const chosen = found.findIndex((i) => i.id === icon.id);
  const grid = useRef<HTMLDivElement>(null);
  const hint = useId();

  // The one it has is in sight from the start. Where there is a real keyboard, typing searches at
  // once. Elsewhere that would bring one up over the icons.
  const search = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    const box = grid.current;
    const own = box?.querySelector<HTMLElement>('[aria-checked="true"]');
    if (box && own) box.scrollTop = own.offsetTop - (box.clientHeight - own.offsetHeight) / 2;
    if (window.matchMedia('(pointer: fine)').matches) search.current?.focus();
  }, []);

  const tiles = () => [...(grid.current?.querySelectorAll<HTMLElement>('[role="radio"]') ?? [])];
  const go = (at: number) => {
    const tile = tiles()[at];
    if (!tile) return;
    tile.focus();
    onPick(found[at].id);
  };

  return (
    <div className="p-icons-choose">
      {warning && <p className="p-hint">{warning}</p>}
      <input
        ref={search}
        className="p-input"
        type="search"
        aria-label="Search icons"
        aria-describedby={hint}
        placeholder="Search, such as pirates or moon"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowDown' && e.key !== 'Enter') return;
          e.preventDefault();
          if (e.key === 'ArrowDown') tiles()[Math.max(0, chosen)]?.focus();
          else if (query.trim() && found.length) {
            onPick(found[0].id);
            onDone();
          }
        }}
      />
      <p id={hint} className="sr-only" role="status">
        {found.length === 1 ? '1 icon' : `${found.length} icons`}
      </p>
      {found.length ? (
        <div
          ref={grid}
          className="p-icons-grid"
          role="radiogroup"
          aria-label="All icons"
          onKeyDown={(e) => {
            const all = tiles();
            const at = all.indexOf(e.target as HTMLElement);
            if (at < 0) return;
            if (e.key === 'Enter') {
              e.preventDefault();
              onPick(found[at].id);
              return onDone();
            }
            const step = STEPS[e.key];
            if (!step) return;
            e.preventDefault();
            const next = all.findIndex((tile) => tile.offsetTop > all[0].offsetTop);
            go(step(next < 0 ? all.length : next, all.length - 1, at));
          }}
        >
          {found.map((shape, i) => (
            <button
              key={shape.id}
              type="button"
              role="radio"
              aria-checked={i === chosen}
              tabIndex={i === Math.max(0, chosen) ? 0 : -1}
              onClick={() => onPick(shape.id)}
            >
              <IconShape shape={shape} color={color} />
              {shape.name}
            </button>
          ))}
        </div>
      ) : (
        <p className="p-empty">No icon for “{query.trim()}”. Try another word.</p>
      )}
    </div>
  );
}
