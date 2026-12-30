import harrowerFull from './models/full/sith_dreadnought.glb?url';
import harrowerLight from './models/light/sith_dreadnought.glb?url';
import harrowerStill from './models/stills/sith_dreadnought.webp';
import huttFull from './models/full/hutt_cartel_cruiser.glb?url';
import huttLight from './models/light/hutt_cartel_cruiser.glb?url';
import huttStill from './models/stills/hutt_cartel_cruiser.webp';
import interdictorFull from './models/full/interdictor_cruiser.glb?url';
import interdictorLight from './models/light/interdictor_cruiser.glb?url';
import interdictorStill from './models/stills/interdictor_cruiser.webp';
import hammerheadFull from './models/full/republic_frigate.glb?url';
import hammerheadLight from './models/light/republic_frigate.glb?url';
import hammerheadStill from './models/stills/republic_frigate.webp';
import terminus from './models/shape/terminus_destroyer.glb?url';
import terminusStill from './models/stills/terminus_destroyer.webp';
import thrantaFull from './models/full/thranta_corvette.glb?url';
import thrantaLight from './models/light/thranta_corvette.glb?url';
import thrantaStill from './models/stills/thranta_corvette.webp';
import valorFull from './models/full/valor_cruiser.glb?url';
import valorLight from './models/light/valor_cruiser.glb?url';
import valorStill from './models/stills/valor_cruiser.webp';
import stats from './models/stats.json';

export type Version = 'full' | 'light';
/** finished: detail, paint and effects. shape: plain grey form. earlier: first round. */
export type Stage = 'finished' | 'shape' | 'earlier';

interface ShipFile {
  url: string;
  triangles: number;
  megabytes: number;
}

export interface ReviewShip {
  id: string;
  name: string;
  shipClass: string;
  side: string;
  note: string;
  stage: Stage;
  /** Unfinished ships have one file, used for both versions. */
  files: Record<Version, ShipFile>;
  /** Picture for the fleet card, from the same camera as the live preview. */
  still: string;
  /** The file the site uses today. Only the four rebuilt ships have one. */
  currentModel?: string;
}

const file = (url: string, key: keyof typeof stats): ShipFile => ({
  url,
  triangles: stats[key].triangles,
  megabytes: stats[key].bytes / 1048576,
});
const single = (url: string, key: keyof typeof stats) => {
  const one = file(url, key);
  return { full: one, light: one };
};

export const STAGE_NOTE: Record<Stage, string | null> = {
  finished: null,
  shape: 'Shape only. Detail and paint are still to come.',
  earlier: 'Earlier version, before the extra detail.',
};

export const REVIEW_SHIPS: ReviewShip[] = [
  {
    id: 'sith-dreadnought',
    name: 'Sith Dreadnought',
    shipClass: 'Harrower-class dreadnought',
    side: 'Sith Empire',
    note: 'Broad forked hull, twin hangars at the end of the slot, triangular drives.',
    stage: 'finished',
    files: {
      full: file(harrowerFull, 'full/sith_dreadnought'),
      light: file(harrowerLight, 'light/sith_dreadnought'),
    },
    still: harrowerStill,
    currentModel: '/models/ships/sith_dreadnought.glb',
  },
  {
    id: 'republic-frigate',
    name: 'Republic Frigate',
    shipClass: 'Hammerhead-class frigate',
    side: 'Galactic Republic',
    note: 'Tall hammer bow, long low body and flattened engine pods on swept arms.',
    stage: 'finished',
    files: {
      full: file(hammerheadFull, 'full/republic_frigate'),
      light: file(hammerheadLight, 'light/republic_frigate'),
    },
    still: hammerheadStill,
    currentModel: '/models/ships/republic_frigate.glb',
  },
  {
    id: 'thranta-corvette',
    name: 'Thranta-class Corvette',
    shipClass: 'Corvette',
    side: 'Galactic Republic',
    note: 'New ship. Rounded striped bow, slim neck, upright tower and ten engines.',
    stage: 'finished',
    files: {
      full: file(thrantaFull, 'full/thranta_corvette'),
      light: file(thrantaLight, 'light/thranta_corvette'),
    },
    still: thrantaStill,
  },
  {
    id: 'valor-cruiser',
    name: 'Valor-class Cruiser',
    shipClass: 'Cruiser',
    side: 'Galactic Republic',
    note: 'Two armour shells over open decks, with the engines slung below.',
    stage: 'finished',
    files: {
      full: file(valorFull, 'full/valor_cruiser'),
      light: file(valorLight, 'light/valor_cruiser'),
    },
    still: valorStill,
    currentModel: '/models/ships/valor_class_cruiser.glb',
  },
  {
    id: 'terminus-destroyer',
    name: 'Terminus-class Destroyer',
    shipClass: 'Destroyer',
    side: 'Sith Empire',
    note: 'Squared split bow, raked stalks, deep keel and swept tail.',
    stage: 'shape',
    files: single(terminus, 'shape/terminus_destroyer'),
    still: terminusStill,
    currentModel: '/models/ships/terminus_destroyer.glb',
  },
  {
    id: 'interdictor-cruiser',
    name: 'Interdictor-class Cruiser',
    shipClass: 'Cruiser',
    side: 'Sith Empire',
    note: 'New ship. Long curved upper hull over a thin lower jaw, with a raked tower.',
    stage: 'finished',
    files: {
      full: file(interdictorFull, 'full/interdictor_cruiser'),
      light: file(interdictorLight, 'light/interdictor_cruiser'),
    },
    still: interdictorStill,
  },
  {
    id: 'hutt-cartel-cruiser',
    name: 'Hutt Cartel Cruiser',
    shipClass: 'Cruiser, original design',
    side: 'Hutt Cartel',
    note: 'New ship. Copper scales in bronze hoops, a pillared gallery, tusks and a palace on top.',
    stage: 'finished',
    files: {
      full: file(huttFull, 'full/hutt_cartel_cruiser'),
      light: file(huttLight, 'light/hutt_cartel_cruiser'),
    },
    still: huttStill,
  },
];
