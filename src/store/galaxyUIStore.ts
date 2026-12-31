import { create } from 'zustand';
import type { GalaxyUIStore, MapLook } from '@/types';

const LOOK_STORAGE_KEY = 'map_look';

/** Classic for everyone, except for who picked another look. */
function rememberedLook(): MapLook {
  try {
    const look = window.localStorage.getItem(LOOK_STORAGE_KEY);
    return look === 'modern' || look === 'console' ? look : 'classic';
  } catch {
    return 'classic';
  }
}

const DESK_STORAGE_KEY = 'map_desk';

function rememberedDesk(): boolean | null {
  try {
    const desk = window.localStorage.getItem(DESK_STORAGE_KEY);
    return desk === 'folded' ? true : desk === 'open' ? false : null;
  } catch {
    return null;
  }
}

export const useGalaxyUIStore = create<GalaxyUIStore>((set, get) => ({
  showFleets: true,
  showLabels: true,
  showLanes: true,
  showCivilianTraffic: true,
  toggleFleets: () => set((state) => ({ showFleets: !state.showFleets })),
  toggleLabels: () => set((state) => ({ showLabels: !state.showLabels })),
  toggleLanes: () => set((state) => ({ showLanes: !state.showLanes })),
  toggleCivilianTraffic: () =>
    set((state) => ({ showCivilianTraffic: !state.showCivilianTraffic })),

  searchQuery: '',
  setSearchQuery: (query) => set({ searchQuery: query }),

  factionFilters: {},
  toggleFactionFilter: (faction) =>
    set((state) => ({
      factionFilters: {
        ...state.factionFilters,
        [faction]: !(state.factionFilters[faction] ?? true),
      },
    })),
  showOnlyFaction: (faction) =>
    set((state) => ({
      factionFilters: Object.fromEntries(
        Object.keys(state.factionFilters).map((id) => [id, id === faction]),
      ),
    })),
  showAllFactions: () =>
    set((state) => ({
      factionFilters: Object.fromEntries(Object.keys(state.factionFilters).map((id) => [id, true])),
    })),
  syncFactionFilters: (factionIds) =>
    set((state) => {
      const next: Record<string, boolean> = {};
      for (const id of factionIds) {
        next[id] = state.factionFilters[id] ?? true;
      }
      return { factionFilters: next };
    }),

  look: rememberedLook(),
  setLook: (look) => {
    try {
      window.localStorage.setItem(LOOK_STORAGE_KEY, look);
    } catch {
      // Private windows can refuse storage. The look still changes for this visit.
    }
    set({ look });
  },

  deskFolded: rememberedDesk(),
  setDeskFolded: (deskFolded) => {
    try {
      window.localStorage.setItem(DESK_STORAGE_KEY, deskFolded ? 'folded' : 'open');
    } catch {
      // The desk still folds for this visit.
    }
    set({ deskFolded });
  },

  uiHidden: false,
  setUiHidden: (uiHidden) => set({ uiHidden }),

  hoveredId: null,
  setHovered: (hoveredId) => {
    if (get().hoveredId !== hoveredId) set({ hoveredId });
  },
  carrying: false,
  setCarrying: (carrying) => {
    if (get().carrying !== carrying) set({ carrying });
  },

  placement: null,
  setPlacement: (placement) => set({ placement }),
  builder: null,
  setBuilder: (builder) => set({ builder }),
  question: null,
  setQuestion: (question) => set({ question }),

  drafts: { kind: 'planet', planet: null, fleet: null },
  setDrafts: (drafts) => set((state) => ({ drafts: { ...state.drafts, ...drafts } })),
  factionForms: { open: null, edited: {}, requests: {}, newId: null },
  setFactionForms: (forms) =>
    set((state) => ({ factionForms: { ...state.factionForms, ...forms } })),

  toast: null,
  notify: (message, undo) =>
    set((state) => ({
      toast: { id: (state.toast?.id ?? 0) + 1, message, undo: undo ?? null },
    })),
  dismissToast: () => set({ toast: null }),
}));
