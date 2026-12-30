import interdictor from './models/interdictor_cruiser.glb?url';
import hutt from './models/hutt_cartel_cruiser.glb?url';
import republicFrigate from './models/republic_frigate.glb?url';
import sithDreadnought from './models/sith_dreadnought.glb?url';
import terminus from './models/terminus_destroyer.glb?url';
import thranta from './models/thranta_corvette.glb?url';
import valor from './models/valor_cruiser.glb?url';
import stats from './models/stats.json';

export interface ReviewShip {
  id: string;
  name: string;
  shipClass: string;
  side: string;
  note: string;
  model: string;
  /** The file the site uses today. Only the four rebuilt ships have one. */
  currentModel?: string;
  triangles: number;
  megabytes: number;
}

const size = (file: keyof typeof stats) => ({
  triangles: stats[file].triangles,
  megabytes: stats[file].bytes / 1048576,
});

export const REVIEW_SHIPS: ReviewShip[] = [
  {
    id: 'republic-frigate',
    name: 'Republic Frigate',
    shipClass: 'Hammerhead-class frigate',
    side: 'Galactic Republic',
    note: 'Tall hammer bow, segmented spine and three large engine pods.',
    model: republicFrigate,
    currentModel: '/models/ships/republic_frigate.glb',
    ...size('republic_frigate'),
  },
  {
    id: 'thranta-corvette',
    name: 'Thranta-class Corvette',
    shipClass: 'Corvette',
    side: 'Galactic Republic',
    note: 'New ship. Swept bow with disc hubs and ten engines in an X.',
    model: thranta,
    ...size('thranta_corvette'),
  },
  {
    id: 'valor-cruiser',
    name: 'Valor-class Cruiser',
    shipClass: 'Cruiser',
    side: 'Galactic Republic',
    note: 'Two armour shells over open decks, with the engines slung below.',
    model: valor,
    currentModel: '/models/ships/valor_class_cruiser.glb',
    ...size('valor_cruiser'),
  },
  {
    id: 'sith-dreadnought',
    name: 'Sith Dreadnought',
    shipClass: 'Harrower-class dreadnought',
    side: 'Sith Empire',
    note: 'Forked bow with twin hangars, gun batteries and swept command arms.',
    model: sithDreadnought,
    currentModel: '/models/ships/sith_dreadnought.glb',
    ...size('sith_dreadnought'),
  },
  {
    id: 'terminus-destroyer',
    name: 'Terminus-class Destroyer',
    shipClass: 'Destroyer',
    side: 'Sith Empire',
    note: 'Long narrow blade with two raked command towers and a swept tail.',
    model: terminus,
    currentModel: '/models/ships/terminus_destroyer.glb',
    ...size('terminus_destroyer'),
  },
  {
    id: 'interdictor-cruiser',
    name: 'Interdictor-class Cruiser',
    shipClass: 'Cruiser',
    side: 'Sith Empire',
    note: 'New ship. Curved beak hull with parted jaws and a tall command fin.',
    model: interdictor,
    ...size('interdictor_cruiser'),
  },
  {
    id: 'hutt-cartel-cruiser',
    name: 'Hutt Cartel Cruiser',
    shipClass: 'Cruiser, original design',
    side: 'Hutt Cartel',
    note: 'New ship. Armoured grub hull, tusks round a lit cargo bay, palace towers on top.',
    model: hutt,
    ...size('hutt_cartel_cruiser'),
  },
];
