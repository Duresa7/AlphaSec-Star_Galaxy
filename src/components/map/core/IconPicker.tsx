import { Fragment, useId, useLayoutEffect, useRef, useState } from 'react';
import { findIcons, ICON_GROUPS, type FactionIconShape } from '@/data/factionIcons';
import { IconShape } from './FactionIcon';

/** Which key goes where. Up and down go to what is nearest in the next row. */
const STEPS: Record<string, (tiles: HTMLElement[], at: number) => number> = {
  ArrowRight: (_, at) => at + 1,
  ArrowLeft: (_, at) => at - 1,
  ArrowDown: (tiles, at) => nextRow(tiles, at, 1),
  ArrowUp: (tiles, at) => nextRow(tiles, at, -1),
  Home: () => 0,
  End: (tiles) => tiles.length - 1,
};
function nextRow(tiles: HTMLElement[], at: number, way: 1 | -1) {
  const { offsetTop, offsetLeft } = tiles[at];
  const beyond = tiles.filter((tile) => (tile.offsetTop - offsetTop) * way > 0);
  const row = beyond[way > 0 ? 0 : beyond.length - 1]?.offsetTop;
  const off = (tile: HTMLElement) => Math.abs(tile.offsetLeft - offsetLeft);
  const [nearest] = beyond.filter((tile) => tile.offsetTop === row).sort((a, b) => off(a) - off(b));
  return nearest ? tiles.indexOf(nearest) : at;
}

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
        <IconShape shape={icon} color={color} className="p-icons-big" large />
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
        placeholder="Search, such as Hutt or pirates"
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
            go(step(all, at));
          }}
        >
          {ICON_GROUPS.map((group) => {
            const shown = found.filter((shape) => group.icons.includes(shape));
            return (
              shown.length > 0 && (
                <Fragment key={group.name}>
                  <p aria-hidden="true">{group.name}</p>
                  {shown.map((shape) => (
                    <button
                      key={shape.id}
                      type="button"
                      role="radio"
                      aria-checked={shape.id === icon.id}
                      tabIndex={shape === found[Math.max(0, chosen)] ? 0 : -1}
                      onClick={() => onPick(shape.id)}
                    >
                      <IconShape shape={shape} color={color} large />
                      {shape.name}
                    </button>
                  ))}
                </Fragment>
              )
            );
          })}
        </div>
      ) : (
        <p className="p-empty">No icon for “{query.trim()}”. Try another word.</p>
      )}
    </div>
  );
}
