import { useEffect, useRef, useState } from 'react';
import { Pencil } from 'lucide-react';
import type { FactionDraft, FactionEdits } from '@/types';
import { useFactionStore } from '@/store/factionStore';
import { useGalaxyDataStore } from '@/store/galaxyDataStore';
import { useGalaxyUIStore } from '@/store/galaxyUIStore';
import { NEW_FACTION_ID } from './actions';
import { ColorField, Dot, IconButton, TextField } from './fields';
import { useFactionStats } from './hooks';
import { count } from './text';

const FACTION_PARTS = ['label', 'markerColor', 'barColor'] as const;
const PART_WORDS = {
  label: 'the name',
  markerColor: 'the map marker colour',
  barColor: 'the colour of bars and text',
};

const NEW_FACTION: FactionDraft = { label: '', markerColor: '#4dd0e1', barColor: '#4dd0e1' };

const UNTOUCHED: FactionEdits = { edits: {}, seen: {} };

/** Nothing is kept of a form without changes. */
function keepEdits(key: string, form: FactionEdits = UNTOUCHED) {
  const { factionForms, setFactionForms } = useGalaxyUIStore.getState();
  const { [key]: _, ...others } = factionForms.edited;
  setFactionForms({
    edited: Object.keys(form.edits).length ? { ...others, [key]: form } : others,
  });
}

function factionId(name: string) {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
  return `${slug}_${Math.random().toString(36).slice(2, 6)}`;
}

/** Planets a faction holds any share of, plus its fleets: what deleting it would hand over. */
function useAffected(id: string) {
  const planets = useGalaxyDataStore((s) =>
    s.systems.reduce(
      (sum, system) =>
        sum +
        system.planets.filter((p) => p.faction === id || p.factionControl?.[id] !== undefined)
          .length,
      0,
    ),
  );
  const fleets = useGalaxyDataStore((s) => s.fleets.filter((f) => f.faction === id).length);
  return { planets, fleets };
}

/**
 * One faction change from draft to shared. It asks first, because unlike the rest of the map it
 * reaches everyone at once, and it stays open with its draft when sharing fails.
 */
function FactionForm({
  id,
  initial,
  builtin,
  onDelete,
  onDone,
}: {
  /** Missing for a new faction. */
  id?: string;
  initial: FactionDraft;
  builtin?: boolean;
  /** Called as deleting it here begins. */
  onDelete?: () => void;
  onDone: () => void;
}) {
  // Only what was changed, kept until it is shared or cancelled. Everything else follows the shared
  // faction.
  const key = id ?? NEW_FACTION_ID;
  const { edits, seen } = useGalaxyUIStore((s) => s.factionForms.edited[key]) ?? UNTOUCHED;
  const [asked, setAsked] = useState<{ to: 'share' | 'delete'; clash: string } | null>(null);
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
  const removalError = useFactionStore((s) => s.removalError);
  const affected = useAffected(id ?? '');

  const draft = { ...initial, ...edits };
  const label = draft.label.trim();
  const values = { ...draft, label };
  const changed = FACTION_PARTS.filter((part) => part in edits && values[part] !== initial[part]);
  const clash = changed
    .filter((part) => seen[part] !== initial[part])
    .map((part) => `Someone else changed ${PART_WORDS[part]} to ${initial[part]}.`)
    .join(' ');
  // A yes was given to what was shown then. If someone else changed the same thing since, ask anew.
  const asking = asked && (state === 'busy' || asked.clash === clash) ? asked.to : null;
  const failed = state === 'failed' && asking !== null;
  const ask = (to: 'share' | 'delete') => {
    setAsked({ to, clash });
    setState('idle');
  };

  const edit = (part: keyof FactionDraft, value: string) => {
    const from = part in edits ? seen[part] : initial[part];
    const { [part]: _, ...rest } = edits;
    keepEdits(key, {
      edits: value === from ? rest : { ...rest, [part]: value },
      seen: { ...seen, [part]: from },
    });
    setAsked(null);
    setState('idle');
  };

  const run = async () => {
    const { createFaction, updateFaction, removeFaction, getFactionIds } =
      useFactionStore.getState();
    const { notify, syncFactionFilters } = useGalaxyUIStore.getState();
    setState('busy');
    if (asking === 'delete') onDelete?.();
    const done =
      asking === 'delete' && id
        ? await removeFaction(id)
        : id
          ? await updateFaction(id, Object.fromEntries(changed.map((part) => [part, values[part]])))
          : await createFaction({ id: factionId(label), ...values });
    setState(done ? 'idle' : 'failed');
    if (!done) return;
    syncFactionFilters(getFactionIds());
    notify(
      asking === 'delete'
        ? `${initial.label} deleted for everyone`
        : id
          ? `${label} updated for everyone`
          : `${label} added for everyone`,
    );
    onDone();
  };

  const busy = state === 'busy';
  return (
    <div className="p-faction-form">
      <TextField
        label="Name"
        live
        value={draft.label}
        maxLength={30}
        autoFocus
        onChange={(value) => edit('label', value)}
      />
      <div className="p-inline">
        <ColorField
          label="Map marker"
          value={draft.markerColor}
          onChange={(value) => edit('markerColor', value)}
        />
        <ColorField
          label="Bars and text"
          value={draft.barColor}
          onChange={(value) => edit('barColor', value)}
        />
      </div>
      {clash && state !== 'busy' && (
        <p className="p-error" role="alert">
          {clash}
        </p>
      )}
      {failed && (
        <p className="p-error" role="alert">
          {(asking === 'delete' && removalError) ||
            'Could not share this. Check your connection and try again.'}
        </p>
      )}
      {asking ? (
        <div className="p-confirm" role="group" aria-label="Confirm">
          <span>
            {asking === 'delete'
              ? `Delete ${initial.label} for everyone, right away?${
                  affected.planets + affected.fleets
                    ? ` ${count(affected.planets, 'planet')} and ${count(affected.fleets, 'fleet')} pass to Neutral.`
                    : ''
                }`
              : 'Everyone sees this right away, without waiting for Save.'}
          </span>
          <button
            type="button"
            className={`p-button ${asking === 'delete' ? 'p-danger' : 'p-primary'}`}
            autoFocus
            disabled={busy}
            onClick={() => void run()}
          >
            {busy
              ? 'Sharing…'
              : failed
                ? 'Try again'
                : asking === 'delete'
                  ? 'Delete for everyone'
                  : clash
                    ? 'Replace theirs'
                    : 'Share it'}
          </button>
          <button
            type="button"
            className="p-button"
            disabled={busy}
            onClick={() => {
              setAsked(null);
              setState('idle');
            }}
          >
            Not yet
          </button>
        </div>
      ) : (
        <div className="p-inline">
          <button
            type="button"
            className="p-button p-primary"
            disabled={!label || !changed.length}
            onClick={() => ask('share')}
          >
            {id ? 'Update faction' : 'Add faction'}
          </button>
          <button type="button" className="p-button" onClick={onDone}>
            Cancel
          </button>
          {id && !builtin && (
            <button
              type="button"
              className="p-button p-danger"
              onClick={() => {
                useFactionStore.setState({ removalError: null });
                ask('delete');
              }}
            >
              Delete
            </button>
          )}
        </div>
      )}
      {builtin && <p className="p-hint">Built-in factions cannot be deleted.</p>}
    </div>
  );
}

export function FactionManager() {
  const stats = useFactionStats();
  const { open } = useGalaxyUIStore((s) => s.factionForms);
  const setOpen = (id: string | null) => useGalaxyUIStore.getState().setFactionForms({ open: id });
  const close = (id: string) => {
    keepEdits(id);
    // Sharing takes a moment, and another form can have been opened by then.
    if (useGalaxyUIStore.getState().factionForms.open === id) setOpen(null);
  };
  // The form goes when its faction does, so say why unless it was deleted here.
  const last = useRef<{ id: string; label: string } | null>(null);
  const deleting = useRef<string | null>(null);
  useEffect(() => {
    const now = stats.find((f) => f.id === open);
    if (now) last.current = now;
    else if (open && open !== NEW_FACTION_ID) {
      if (deleting.current !== open) {
        // It can have gone while the form was out of sight, and its name with it.
        const label =
          last.current?.id === open ? last.current.label : 'the faction you were editing';
        useGalaxyUIStore.getState().notify(`Someone else deleted ${label}`);
      }
      keepEdits(open);
      useGalaxyUIStore.getState().setFactionForms({ open: null });
    }
  }, [stats, open]);
  return (
    <div className="p-factions">
      <ul>
        {stats.map((f) => (
          <li key={f.id}>
            <div className="p-faction-head">
              <Dot color={f.barColor} />
              <span>{f.label}</span>
              {open !== f.id && (
                <IconButton label={`Edit ${f.label}`} onClick={() => setOpen(f.id)}>
                  <Pencil aria-hidden="true" />
                </IconButton>
              )}
            </div>
            {open === f.id && (
              <FactionForm
                id={f.id}
                initial={{
                  label: f.label,
                  markerColor: f.markerColor.toLowerCase(),
                  barColor: f.barColor.toLowerCase(),
                }}
                builtin={f.isBuiltin}
                onDelete={() => (deleting.current = f.id)}
                onDone={() => close(f.id)}
              />
            )}
          </li>
        ))}
      </ul>
      {open === NEW_FACTION_ID ? (
        <FactionForm initial={NEW_FACTION} onDone={() => close(NEW_FACTION_ID)} />
      ) : (
        <button type="button" className="p-button" onClick={() => setOpen(NEW_FACTION_ID)}>
          New faction
        </button>
      )}
    </div>
  );
}
