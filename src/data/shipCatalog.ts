import type { ShipModelType } from '@/types';

export interface ShipCatalogEntry {
  id: string;
  name: string;
  shipClass:
    'Corvette' | 'Frigate' | 'Cruiser' | 'Destroyer' | 'Dreadnought' | 'Fighter Wing' | 'Transport';
  modelType: ShipModelType;
  /** How large it is drawn beside a capital ship, for one that is much smaller. */
  small?: number;
  description: string;
  /** Files under /public. Light is for lists and previews, full for anything seen up close. */
  model: { light: string; full: string };
  /** The light version, photographed for lists. */
  still: string;
}

/**
 * Changed ships need a new folder: v2, and so on, because browsers hold on to files by their
 * address. Leave the old one until nobody has a tab open that still asks for it. A release that was
 * undone needs a new folder too: the older site answers with a page for a file it does not have,
 * and tells browsers to keep it for a year.
 */
const FILES = '/models/fleet/v1';
const files = (name: string): Pick<ShipCatalogEntry, 'model' | 'still'> => ({
  model: { light: `${FILES}/light/${name}.glb`, full: `${FILES}/full/${name}.glb` },
  still: `${FILES}/stills/${name}.webp`,
});

export const shipCatalog: ShipCatalogEntry[] = [
  {
    id: 'republic-frigate',
    name: 'Republic Frigate',
    shipClass: 'Frigate',
    modelType: 'republic',
    ...files('republic_frigate'),
    description: 'Versatile Hammerhead-class cruiser, the backbone of the Republic Navy.',
  },
  {
    id: 'republic-thranta',
    name: 'Thranta-class Corvette',
    shipClass: 'Corvette',
    modelType: 'thranta',
    ...files('thranta_corvette'),
    description:
      'Republic Thranta-class corvette, a fast escort for screening larger ships and running blockades.',
  },
  {
    id: 'republic-valor',
    name: 'Valor-class Cruiser',
    shipClass: 'Cruiser',
    modelType: 'valor',
    ...files('valor_cruiser'),
    description:
      'Republic Valor-class cruiser adapted for frontline fleet actions and rapid-response command roles.',
  },
  {
    id: 'republic-star-guard',
    name: 'Star Guard Fighter',
    shipClass: 'Fighter Wing',
    modelType: 'star_guard',
    small: 0.5,
    ...files('star_guard_fighter'),
    description: 'FT-8 Star Guard, the two-seat strike fighter of the Republic.',
  },
  {
    id: 'sith-dreadnought',
    name: 'Sith Dreadnought',
    shipClass: 'Dreadnought',
    modelType: 'sith',
    ...files('sith_dreadnought'),
    description: 'Harrower-class dreadnought, a fearsome capital ship of the Sith Empire.',
  },
  {
    id: 'sith-terminus',
    name: 'Terminus-class Destroyer',
    shipClass: 'Destroyer',
    modelType: 'terminus',
    ...files('terminus_destroyer'),
    description:
      'Sith Empire Terminus-class destroyer serving as the backbone of the Imperial fleet for frontline engagements.',
  },
  {
    id: 'sith-interdictor',
    name: 'Interdictor-class Cruiser',
    shipClass: 'Cruiser',
    modelType: 'interdictor',
    ...files('interdictor_cruiser'),
    description:
      'Interdictor-class cruiser of the Sith Empire, built to keep enemy ships from escaping into hyperspace.',
  },
  {
    id: 'sith-supremacy',
    name: 'Supremacy-class Fighter',
    shipClass: 'Fighter Wing',
    modelType: 'supremacy',
    small: 0.46,
    ...files('supremacy_fighter'),
    description: 'Supremacy-class starfighter, flown by most fighter wings of the Sith Empire.',
  },
  {
    id: 'sith-extinction',
    name: 'Extinction-class Bomber',
    shipClass: 'Fighter Wing',
    modelType: 'extinction',
    small: 0.56,
    ...files('extinction_bomber'),
    description: 'B-28 Extinction-class bomber of the Sith Empire.',
  },
  {
    id: 'sith-shuttle',
    name: 'Imperial Shuttle',
    shipClass: 'Transport',
    modelType: 'imperial_shuttle',
    small: 0.66,
    ...files('imperial_shuttle'),
    description: 'Armed troop shuttle of the Sith Empire.',
  },
  {
    id: 'hutt-cruiser',
    name: 'Hutt Cartel Cruiser',
    shipClass: 'Cruiser',
    modelType: 'hutt',
    ...files('hutt_cartel_cruiser'),
    description:
      'Heavy cruiser of the Hutt Cartel, guarding its trade lanes and collecting its debts.',
  },
];

/** What a lead model is called. A newer or older kind than this list has is not passed off as one. */
export const shipName = (modelType: ShipModelType) =>
  shipCatalog.find((ship) => ship.modelType === modelType)?.name ?? `Unknown ship (${modelType})`;

/** The catalogue entry a fleet's lead model is drawn with. */
export const shipOfModel = (modelType: ShipModelType): ShipCatalogEntry =>
  shipCatalog.find((ship) => ship.modelType === modelType) ?? shipCatalog[0];

/** The files that must be there before any of these ships can be seen. */
export const firstFiles = (models: ShipModelType[]) => [
  ...new Set(models.map((modelType) => shipOfModel(modelType).model.light)),
];
