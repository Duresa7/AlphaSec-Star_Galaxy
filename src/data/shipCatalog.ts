import type { ShipModelType } from '@/types';

export interface ShipCatalogEntry {
  id: string;
  name: string;
  shipClass: 'Frigate' | 'Cruiser' | 'Dreadnought' | 'Destroyer';
  modelType: ShipModelType;
  description: string;
  /** Files under /public. Light is for lists and previews, full for anything seen up close. */
  model: { light: string; full: string };
}

const oneModel = (file: string) => {
  const path = `/models/ships/${file}`;
  return { light: path, full: path };
};

export const shipCatalog: ShipCatalogEntry[] = [
  {
    id: 'republic-frigate',
    name: 'Republic Frigate',
    shipClass: 'Frigate',
    modelType: 'republic',
    model: oneModel('republic_frigate.glb'),
    description: 'Versatile Hammerhead-class cruiser, the backbone of the Republic Navy.',
  },
  {
    id: 'republic-valor',
    name: 'Valor-class Cruiser',
    shipClass: 'Cruiser',
    modelType: 'valor',
    model: oneModel('valor_class_cruiser.glb'),
    description:
      'Republic Valor-class cruiser adapted for frontline fleet actions and rapid-response command roles.',
  },
  {
    id: 'sith-dreadnought',
    name: 'Sith Dreadnought',
    shipClass: 'Dreadnought',
    modelType: 'sith',
    model: oneModel('sith_dreadnought.glb'),
    description: 'Harrower-class dreadnought, a fearsome capital ship of the Sith Empire.',
  },
  {
    id: 'sith-terminus',
    name: 'Terminus-class Destroyer',
    shipClass: 'Destroyer',
    modelType: 'terminus',
    model: oneModel('terminus_destroyer.glb'),
    description:
      'Sith Empire Terminus-class destroyer serving as the backbone of the Imperial fleet for frontline engagements.',
  },
];

/** What a lead model is called. A newer or older kind than this list has is not passed off as one. */
export const shipName = (modelType: ShipModelType) =>
  shipCatalog.find((ship) => ship.modelType === modelType)?.name ?? `Unknown ship (${modelType})`;

/** The catalogue entry a fleet's lead model is drawn with. */
export const shipOfModel = (modelType: ShipModelType): ShipCatalogEntry =>
  shipCatalog.find((ship) => ship.modelType === modelType) ?? shipCatalog[0];
