import { useEffect } from 'react';
import type { RealtimePostgresChangesPayload } from '@supabase/supabase-js';
import { dbToFleet, dbToSystem, type DbFleet, type DbSystem } from '@/data/supabaseStorage';
import { supabase, supabaseConfigured } from '@/lib/supabase';
import { useFactionStore } from '@/store/factionStore';
import { LOAD_ERROR, useGalaxyDataStore } from '@/store/galaxyDataStore';
import { useGalaxySelectionStore } from '@/store/galaxySelectionStore';
import { useGalaxyUIStore } from '@/store/galaxyUIStore';
import { logger } from '@/utils/logger';

const FACTION_REFRESH_MS = 300;

// The changed row is applied straight from the realtime payload rather than refetched. A full
// reload costs ~247kB per save per connected client, the pattern most likely to burn through the
// free tier.
function onSystemChange(payload: RealtimePostgresChangesPayload<DbSystem>) {
  const store = useGalaxyDataStore.getState();
  if (payload.eventType === 'DELETE') {
    const { id } = payload.old;
    if (id) mentionDeletion('system', id);
    if (id) store.applyRemoteSystemDelete(id);
  } else store.applyRemoteSystemUpsert(dbToSystem(payload.new));
}

function onFleetChange(payload: RealtimePostgresChangesPayload<DbFleet>) {
  const store = useGalaxyDataStore.getState();
  if (payload.eventType === 'DELETE') {
    const { id } = payload.old;
    if (id) mentionDeletion('fleet', id);
    if (id) store.applyRemoteFleetDelete(id);
  } else store.applyRemoteFleetUpsert(dbToFleet(payload.new));
}

function onSettingChange(payload: RealtimePostgresChangesPayload<{ key: string; value: unknown }>) {
  if (payload.eventType === 'DELETE') return;
  const { key, value } = payload.new;
  if (key === 'current_year' && typeof value === 'number') {
    useGalaxyDataStore.getState().applyRemoteYear(value);
  }
}

// Without the current factions the map cannot be trusted, so this fails like the rest of it.
async function refreshFactions() {
  try {
    await useFactionStore.getState().initializeFactions();
  } catch (error) {
    logger.error('Failed to refresh factions:', error);
    useGalaxyDataStore.setState({ loadError: LOAD_ERROR });
  }
}

/** Says why something this person was working on disappeared. */
function mentionDeletion(kind: 'system' | 'fleet', id: string) {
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
    const table = (name: string) => ({ event: '*', schema: 'public', table: name }) as const;
    const channel = supabase
      .channel('shared-map-sync')
      .on('postgres_changes', table('custom_systems'), onSystemChange)
      .on('postgres_changes', table('custom_fleets'), onFleetChange)
      .on('postgres_changes', table('app_settings'), onSettingChange)
      .on('postgres_changes', table('custom_factions'), () => {
        window.clearTimeout(refresh);
        refresh = window.setTimeout(() => void refreshFactions(), FACTION_REFRESH_MS);
      })
      .subscribe();
    return () => {
      window.clearTimeout(refresh);
      void supabase.removeChannel(channel);
    };
  }, []);
}
