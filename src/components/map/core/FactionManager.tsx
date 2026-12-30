import { useState } from 'react';
import { Pencil } from 'lucide-react';
import { useFactionStore } from '@/store/factionStore';
import { useGalaxyDataStore } from '@/store/galaxyDataStore';
import { useGalaxyUIStore } from '@/store/galaxyUIStore';
import { readableOnDark } from '@/utils/color';
import { ColorField, Dot, IconButton, TextField } from './fields';
import { useFactionStats } from './hooks';
import { count } from './text';

interface FactionDraft {
  label: string;
  markerColor: string;
  barColor: string;
}

const NEW_FACTION: FactionDraft = { label: '', markerColor: '#4dd0e1', barColor: '#4dd0e1' };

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
  onDone,
}: {
  /** Missing for a new faction. */
  id?: string;
  initial: FactionDraft;
  builtin?: boolean;
  onDone: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [asking, setAsking] = useState<'share' | 'delete' | null>(null);
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
  const removalError = useFactionStore((s) => s.removalError);
  const affected = useAffected(id ?? '');
  const edit = (patch: Partial<FactionDraft>) => {
    setDraft({ ...draft, ...patch });
    setAsking(null);
    setState('idle');
  };
  const label = draft.label.trim();
  const changed =
    label !== initial.label ||
    draft.markerColor !== initial.markerColor ||
    draft.barColor !== initial.barColor;

  const run = async () => {
    const { createFaction, updateFaction, removeFaction, getFactionIds } =
      useFactionStore.getState();
    const { notify, syncFactionFilters } = useGalaxyUIStore.getState();
    setState('busy');
    const values = { ...draft, label };
    const done =
      asking === 'delete' && id
        ? await removeFaction(id)
        : id
          ? await updateFaction(id, values)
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
        onChange={(value) => edit({ label: value })}
      />
      <div className="p-inline">
        <ColorField
          label="Map marker"
          value={draft.markerColor}
          onChange={(markerColor) => edit({ markerColor })}
        />
        <ColorField
          label="Bars and text"
          value={draft.barColor}
          onChange={(barColor) => edit({ barColor })}
        />
      </div>
      {state === 'failed' && (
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
              : state === 'failed'
                ? 'Try again'
                : asking === 'delete'
                  ? 'Delete for everyone'
                  : 'Share it'}
          </button>
          <button
            type="button"
            className="p-button"
            disabled={busy}
            onClick={() => {
              setAsking(null);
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
            disabled={!label || !changed}
            onClick={() => setAsking('share')}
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
                setAsking('delete');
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
  const [open, setOpen] = useState<string | null>(null);
  const close = () => setOpen(null);
  return (
    <div className="p-factions">
      <ul>
        {stats.map((f) => (
          <li key={f.id}>
            <div className="p-faction-head">
              <Dot color={f.barColor} />
              <span style={{ color: readableOnDark(f.barColor) }}>{f.label}</span>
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
                onDone={close}
              />
            )}
          </li>
        ))}
      </ul>
      {open === 'new' ? (
        <FactionForm initial={NEW_FACTION} onDone={close} />
      ) : (
        <button type="button" className="p-button" onClick={() => setOpen('new')}>
          New faction
        </button>
      )}
    </div>
  );
}
