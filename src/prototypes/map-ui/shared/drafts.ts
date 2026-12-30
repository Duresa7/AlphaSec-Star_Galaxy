import { PLANET_PRESETS } from '@/config/planetPresets';
import { shipCatalog } from '@/data/shipCatalog';
import type { FleetDraft, PlanetDraft } from '../core/store';

export const newPlanetDraft = (): PlanetDraft => ({
  name: '',
  faction: 'neutral',
  type: PLANET_PRESETS[0].planetType,
  color: null,
  appearance: {
    ...PLANET_PRESETS[0].appearance,
    seed: Math.floor(Math.random() * 100000),
  },
});

export const newFleetDraft = (): FleetDraft => ({
  name: '',
  faction: 'galactic_republic',
  commander: '',
  modelType: shipCatalog[0].modelType,
  composition: [
    {
      catalogId: shipCatalog[0].id,
      name: shipCatalog[0].name,
      shipClass: shipCatalog[0].shipClass,
      modelType: shipCatalog[0].modelType,
      quantity: 10,
    },
  ],
});
