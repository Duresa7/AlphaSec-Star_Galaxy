import { useEffect, useRef } from 'react';
import { Pencil } from 'lucide-react';
import type { FactionDraft, FactionEdits, FactionRequest } from '@/types';
import { iconOf, isKnownIcon, suggestIcon } from '@/data/factionIcons';
import { useFactionStore } from '@/store/factionStore';
import { useGalaxyDataStore } from '@/store/galaxyDataStore';
import { useGalaxyUIStore } from '@/store/galaxyUIStore';
import { whyLocked } from '@/store/mapLocks';
import { NEW_FACTION_ID } from './actions';
import { FactionIcon } from './FactionIcon';
import { ColorField, IconButton, TextField } from './fields';
import { useFactionStats } from './hooks';
import { IconPicker } from './IconPicker';
import { count } from './text';

const FACTION_PARTS = ['label', 'icon', 'markerColor', 'barColor'] as const;
const PART_WORDS = {
  label: 'the name',
  icon: 'the icon',
  markerColor: 'the map marker colour',
  barColor: 'the colour of bars and text',
};

const NEW_FACTION: FactionDraft = {
  label: '',
  icon: null,
  markerColor: '#4dd0e1',
  barColor: '#4dd0e1',
};

const UNTOUCHED: FactionEdits = { edits: {}, seen: {} };

/** Nothing is kept of a form without changes. */
function keepEdits(key: string, form: FactionEdits = UNTOUCHED) {
  const { factionForms, setFactionForms } = useGalaxyUIStore.getState();
  const { [key]: _, ...others } = factionForms.edited;
  setFactionForms({
    edited: Object.keys(form.edits).length ? { ...others, [key]: form } : others,
  });
}

function setRequest(key: string, request?: FactionRequest) {
  const { factionForms, setFactionForms } = useGalaxyUIStore.getState();
  const { [key]: _, ...others } = factionForms.requests;
  setFactionForms({ requests: request ? { ...others, [key]: request } : others });
}

const requestOf = (key: string) => useGalaxyUIStore.getState().factionForms.requests[key];

/** The new faction keeps its ID through every attempt, because a failed one may have arrived. */
function idOfNew(name: string) {
  const { factionForms, setFactionForms } = useGalaxyUIStore.getState();
  const newId = factionForms.newId ?? factionId(name);
  setFactionForms({ newId });
  return newId;
}

/** Done with a form, whichever one is open by now. */
function close(key: string) {
  const { setFactionForms } = useGalaxyUIStore.getState();
  keepEdits(key);
  setRequest(key);
  if (key === NEW_FACTION_ID) setFactionForms({ newId: null });
  if (useGalaxyUIStore.getState().factionForms.open === key) setFactionForms({ open: null });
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
 * reaches everyone at once, and it stays open with its draft when sharing fails. All of that is
 * kept in the interface store, so the other look goes on where this one was.
 */
function FactionForm({
  id,
  initial,
  builtin,
}: {
  /** Missing for a new faction. */
  id?: string;
  initial: FactionDraft;
  builtin?: boolean;
}) {
  // Only what was changed, kept until it is shared or cancelled. Everything else follows the shared
  // faction.
  const key = id ?? NEW_FACTION_ID;
  const { edits, seen } = useGalaxyUIStore((s) => s.factionForms.edited[key]) ?? UNTOUCHED;
  const request = useGalaxyUIStore((s) => s.factionForms.requests[key]) as
    FactionRequest | undefined;
  const busy = request?.state === 'busy';
  const failure = useFactionStore((s) => s.failure);
  const newId = useGalaxyUIStore((s) => s.factionForms.newId);
  const checking = useFactionStore((s) => s.checking.includes(id ?? newId ?? ''));
  const iconsStored = useFactionStore((s) => s.iconsStored);
  const affected = useAffected(id ?? '');

  const draft = { ...initial, ...edits };
  const label = draft.label.trim();
  const values = { ...draft, label };
  const changed = FACTION_PARTS.filter((part) => part in edits && values[part] !== initial[part]);
  const clash = changed
    .filter((part) => seen[part] !== initial[part])
    .map((part) => {
      const now = part === 'icon' ? iconOf({ id, icon: initial.icon }).name : initial[part];
      return `Someone else changed ${PART_WORDS[part]} to ${now}.`;
    })
    .join(' ');
  // A yes was given to what was shown then. If someone else changed the same thing since, ask anew.
  const asking = request && (busy || request.clash === clash) ? request.to : null;
  const failed = request?.state === 'failed' && asking !== null;
  const ask = (to: 'share' | 'delete') => setRequest(key, { to, clash, state: 'asked' });

  // Someone who does not choose gets what suits the name, until there is a faction to have its own.
  const suggested = id ? null : suggestIcon(label);
  const icon = iconOf({ id, icon: draft.icon ?? suggested });
  const iconRefused = failed && asking === 'share' && !iconsStored && changed.includes('icon');

  const edit = (part: keyof FactionDraft, value: string | null) => {
    if (busy) return;
    const from = part in edits ? seen[part] : initial[part];
    const { [part]: _, ...rest } = edits;
    keepEdits(key, {
      edits: value === from ? rest : { ...rest, [part]: value },
      seen: { ...seen, [part]: from },
    });
    setRequest(key);
  };

  /** Picking the icon it comes with is the same as picking none. */
  const pickIcon = (next: string) =>
    edit('icon', id && !initial.icon && next === iconOf({ id }).id ? null : next);

  const create = async () => {
    const { createFaction } = useFactionStore.getState();
    const faction = { id: idOfNew(label), ...values };
    if (values.icon || !iconsStored) return createFaction(faction);
    if (await createFaction({ ...faction, icon: suggested })) return true;
    // Nobody asked for the suggestion, so a database without room for it does not stop the rest.
    return !useFactionStore.getState().iconsStored && createFaction(faction);
  };

  const run = async (to: 'share' | 'delete') => {
    // Asked of the store, because the other look may have begun already.
    if (requestOf(key)?.state === 'busy') return;
    const { updateFaction, removeFaction, getFactionIds } = useFactionStore.getState();
    const { notify, syncFactionFilters } = useGalaxyUIStore.getState();
    const running: FactionRequest = { to, clash, state: 'busy' };
    setRequest(key, running);
    const done =
      to === 'delete' && id
        ? await removeFaction(id)
        : id
          ? await updateFaction(id, Object.fromEntries(changed.map((part) => [part, values[part]])))
          : await create();
    // Whoever asked for this has left, and it is nobody else's business.
    if (requestOf(key) !== running) return;
    if (!done) return setRequest(key, { ...running, state: 'failed' });
    syncFactionFilters(getFactionIds());
    notify(
      to === 'delete'
        ? `${initial.label} deleted for everyone`
        : id
          ? `${label} updated for everyone`
          : `${label} added for everyone`,
    );
    close(key);
  };

  return (
    <div className="p-faction-form">
      <fieldset disabled={busy}>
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
        <IconPicker
          icon={icon}
          color={draft.barColor}
          name={label}
          note={
            draft.icon && !isKnownIcon(draft.icon)
              ? 'for now. It has a newer icon, which shows after a reload.'
              : draft.icon || id
                ? undefined
                : 'suggested for this name'
          }
          warning={
            iconsStored
              ? undefined
              : 'Icons can be saved once the map’s database has been updated. You can look around now.'
          }
          disabled={busy}
          onPick={pickIcon}
        />
      </fieldset>
      {clash && !busy && (
        <p className="p-error" role="alert">
          {clash}
        </p>
      )}
      {busy && checking && (
        <p className="p-hint">{whyLocked({ name: label || initial.label, lock: 'checking' })}</p>
      )}
      {failed && (
        <p className="p-error" role="alert">
          {failure ??
            (iconRefused
              ? 'The icon cannot be saved yet, because the map’s database still needs an update. Nothing was shared, and everything you entered is still here.'
              : `Could not ${asking === 'delete' ? 'delete' : 'share'} this. Check your connection and try again.`)}
        </p>
      )}
      {iconRefused && (
        <button type="button" className="p-link" onClick={() => edit('icon', initial.icon)}>
          Leave the icon out
        </button>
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
            onClick={() => void run(asking)}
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
            onClick={() => setRequest(key)}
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
          <button type="button" className="p-button" onClick={() => close(key)}>
            Cancel
          </button>
          {id && !builtin && (
            <button
              type="button"
              className="p-button p-danger"
              onClick={() => {
                useFactionStore.setState({ failure: null });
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
  // The form goes when its faction does, so say why unless it was deleted here.
  const last = useRef<{ id: string; label: string } | null>(null);
  useEffect(() => {
    const now = stats.find((f) => f.id === open);
    if (now) last.current = now;
    else if (open && open !== NEW_FACTION_ID) {
      const { notify, setFactionForms } = useGalaxyUIStore.getState();
      const request = requestOf(open);
      // It can have gone while the form was out of sight, and its name with it.
      const label = last.current?.id === open ? last.current.label : 'the faction you were editing';
      if (request?.to === 'delete' && request.state !== 'asked') {
        keepEdits(open);
        setFactionForms({ open: null });
        // While it is busy, whoever asked for it says so. After a failure it did arrive after all.
        if (request.state === 'busy') return;
        notify(`${label} deleted for everyone`);
      } else notify(`Someone else deleted ${label}`);
      close(open);
    }
  }, [stats, open]);
  return (
    <div className="p-factions">
      <ul>
        {stats.map((f) => (
          <li key={f.id}>
            <div className="p-faction-head">
              <FactionIcon faction={f} />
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
                  icon: f.icon ?? null,
                  markerColor: f.markerColor.toLowerCase(),
                  barColor: f.barColor.toLowerCase(),
                }}
                builtin={f.isBuiltin}
              />
            )}
          </li>
        ))}
      </ul>
      {open === NEW_FACTION_ID ? (
        <FactionForm initial={NEW_FACTION} />
      ) : (
        <button type="button" className="p-button" onClick={() => setOpen(NEW_FACTION_ID)}>
          New faction
        </button>
      )}
    </div>
  );
}
