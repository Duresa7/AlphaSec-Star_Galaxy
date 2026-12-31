import { useEffect } from 'react';
import type { RealtimePostgresChangesPayload } from '@supabase/supabase-js';
import {
  dbToFleet,
  dbToSystem,
  isWholeFleet,
  isWholeSystem,
  loadSetting,
  type DbFleet,
  type DbSystem,
} from '@/data/supabaseStorage';
import { supabaseConfigured } from '@/lib/supabase';
import { useFactionStore } from '@/store/factionStore';
import { loadProblem, useGalaxyDataStore } from '@/store/galaxyDataStore';
import { useGalaxySelectionStore } from '@/store/galaxySelectionStore';
import { useGalaxyUIStore } from '@/store/galaxyUIStore';
import { logger } from '@/utils/logger';
import { NoAnswerError } from '@/utils/withTimeout';
import { catchUpWith } from './catchUp';
import { stayInTouch } from './connection';
import { refetch, stopFetching, type MarkerKind } from './refetch';

const FACTION_REFRESH_MS = 300;
/** Live messages that come faster than this are shown together. */
const TOGETHER_MS = 100;
/** How often to ask what became of a save that got no answer. Not at once: it can still arrive. */
const SETTLE_MS = 5000;

// The changed row is applied straight from the realtime payload rather than refetched. A full
// reload costs ~247kB per save per connected client, the pattern most likely to burn through the
// free tier. Only a message that does not hold the whole row fetches it, and that row alone.
function onSystemChange(payload: RealtimePostgresChangesPayload<DbSystem>) {
  if (payload.eventType === 'DELETE') return onDelete('system', payload.old.id, true);
  const row = payload.new;
  if (isComplete(payload) && isWholeSystem(row)) {
    // It is newer than whatever is still being read.
    stopFetching('system', row.id);
    useGalaxyDataStore.getState().applyRemoteSystemUpsert(dbToSystem(row));
  } else fetchRow('system', row);
}

function onFleetChange(payload: RealtimePostgresChangesPayload<DbFleet>) {
  if (payload.eventType === 'DELETE') return onDelete('fleet', payload.old.id, true);
  const row = payload.new;
  if (isComplete(payload) && isWholeFleet(row)) {
    stopFetching('fleet', row.id);
    useGalaxyDataStore.getState().applyRemoteFleetUpsert(dbToFleet(row));
  } else fetchRow('fleet', row);
}

const isComplete = ({ errors }: { errors?: string[] | null }) => !errors?.length;

/**
 * Handles live messages in the order they came. The first is shown at once. Many can follow, as when
 * a faction is deleted that held a lot of planets, and drawing the map for each takes too long.
 */
function inOrder() {
  let waiting: Array<() => void> = [];
  let timer = 0;
  const handle = () => {
    const messages = waiting;
    waiting = [];
    timer = messages.length ? window.setTimeout(handle, TOGETHER_MS) : 0;
    if (!messages.length) return;
    useGalaxyDataStore.getState().applyTogether(() => messages.forEach((message) => message()));
  };
  return {
    take:
      <T>(onMessage: (payload: T) => void) =>
      (payload: T) => {
        waiting.push(() => {
          try {
            onMessage(payload);
          } catch (error) {
            lostTouch(error);
          }
        });
        if (!timer) handle();
      },
    stop: () => {
      window.clearTimeout(timer);
      waiting = [];
    },
  };
}

/** What live messages said was deleted since catching up began. */
const deletions = new Set<string>();

function onDelete(kind: MarkerKind, id: string | undefined, told = false) {
  if (!id) return;
  deletions.add(`${kind}:${id}`);
  // A read that is still under way may have seen the row just before it went.
  stopFetching(kind, id);
  applyDelete(kind, id, told);
}

function applyDelete(kind: MarkerKind, id: string, told = false) {
  const store = useGalaxyDataStore.getState();
  mentionDeletion(kind, id);
  if (kind === 'system') store.applyRemoteSystemDelete(id, told);
  else store.applyRemoteFleetDelete(id, told);
}

function fetchRow(kind: MarkerKind, { id, updated_at }: { id?: string; updated_at?: string }) {
  if (!id) return logger.error(`A live ${kind} message does not say which row it is about.`);
  // Mostly the echo of this person's own save, whose answer already brought the whole row.
  if (useGalaxyDataStore.getState().holdsVersion(kind, id, updated_at)) return;
  void refetch(kind, id, {
    // Versions decide, so a newer message that came first is not replaced by an older read.
    onRow: (item) => {
      const store = useGalaxyDataStore.getState();
      if (!item) applyDelete(kind, id);
      else if ('planets' in item) store.applyRemoteSystemUpsert(item);
      else store.applyRemoteFleetUpsert(item);
    },
    onFailure: lostTouch,
  });
}

/** What is on screen may be out of date, so saving stops until the map has been loaded again. */
function lostTouch(error: unknown) {
  logger.error('Failed to keep the shared map up to date:', error);
  useGalaxyDataStore.setState({ loadError: loadProblem(error) });
}

let yearMessages = 0;

function onSettingChange(
  payload: RealtimePostgresChangesPayload<{ key: string; value?: unknown }>,
) {
  if (payload.eventType === 'DELETE' || payload.new.key !== 'current_year') return;
  const apply = newerYear();
  if (isComplete(payload) && payload.new.value !== undefined) apply(payload.new.value);
  else loadSetting('current_year').then(apply, lostTouch);
}

/** Takes the year it is given, unless there has been a later one by then. */
function newerYear() {
  const message = ++yearMessages;
  return (year: unknown) => {
    if (typeof year === 'number' && message === yearMessages) {
      useGalaxyDataStore.getState().applyRemoteYear(year);
    }
  };
}

/**
 * Finds out what happened while no live messages came. When a read fails, the others still finish,
 * so that what they bring is kept and the next try never runs beside this one.
 */
async function catchUp(signal: AbortSignal, limitMs: number) {
  deletions.clear();
  // What is still being read began before this, which asks for the same rows again.
  stopFetching();
  const both = (['system', 'fleet'] as const).map((kind) =>
    catchUpWith(kind, {
      signal,
      limitMs,
      deleted: (id) => deletions.has(`${kind}:${id}`),
      onDelete: (id) => onDelete(kind, id),
    }),
  );
  const reads = await Promise.allSettled([
    ...both,
    loadSetting('current_year', signal, limitMs).then(newerYear()),
    useFactionStore.getState().initializeFactions(signal, limitMs),
  ]);
  const errors = reads.flatMap((read) => (read.status === 'rejected' ? [read.reason] : []));
  // That time ran out matters most, because then the next try gets longer.
  if (errors.length) throw errors.find((error) => error instanceof NoAnswerError) ?? errors[0];
}

// Without the current factions the map cannot be trusted, so this fails like the rest of it.
async function refreshFactions() {
  try {
    await useFactionStore.getState().initializeFactions();
  } catch (error) {
    lostTouch(error);
  }
}

/** Says why something this person was working on disappeared. */
function mentionDeletion(kind: MarkerKind, id: string) {
  const { pendingChanges, systems, fleets } = useGalaxyDataStore.getState();
  // With unsaved changes on it, the save bar says so instead.
  if (pendingChanges.some((c) => c.kind === kind && c.id === id)) return;
  const { selectedSystemId, selectedFleetId } = useGalaxySelectionStore.getState();
  const { placement, setPlacement, notify } = useGalaxyUIStore.getState();
  const moving = placement?.kind === 'move' && placement.target === kind && placement.id === id;
  if (moving) setPlacement(null);
  if (!moving && (kind === 'system' ? selectedSystemId : selectedFleetId) !== id) return;
  const item = (kind === 'system' ? systems : fleets).find((i) => i.id === id);
  if (item) notify(`Someone else deleted ${item.name}`);
}

/** Loads the shared map and keeps it up to date while the map is open. */
export function useSharedMap() {
  useEffect(() => {
    void useGalaxyDataStore.getState().initializeData();
    if (!supabaseConfigured) return;

    let refresh: number | undefined;
    const messages = inOrder();
    const table = (name: string) => ({ event: '*', schema: 'public', table: name }) as const;
    const stop = stayInTouch(
      (channel) =>
        channel
          .on('postgres_changes', table('custom_systems'), messages.take(onSystemChange))
          .on('postgres_changes', table('custom_fleets'), messages.take(onFleetChange))
          .on('postgres_changes', table('app_settings'), onSettingChange)
          .on('postgres_changes', table('custom_factions'), () => {
            window.clearTimeout(refresh);
            refresh = window.setTimeout(() => void refreshFactions(), FACTION_REFRESH_MS);
          }),
      catchUp,
    );
    const settling = window.setInterval(
      () => void useGalaxyDataStore.getState().settleSaves(),
      SETTLE_MS,
    );
    return () => {
      window.clearTimeout(refresh);
      window.clearInterval(settling);
      stopFetching();
      yearMessages++;
      stop();
      messages.stop();
    };
  }, []);
}
