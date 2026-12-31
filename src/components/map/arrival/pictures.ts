import sithSky from './pictures/sith-sky.webp';
import sithFar from './pictures/sith-far.webp';
import sithLead from './pictures/sith-lead.webp';
import sithGlow from './pictures/sith-glow.webp';
import sithNear from './pictures/sith-near.webp';
import interdictorSky from './pictures/interdictor-sky.webp';
import interdictorFar from './pictures/interdictor-far.webp';
import interdictorLead from './pictures/interdictor-lead.webp';
import interdictorGlow from './pictures/interdictor-glow.webp';
import interdictorNear from './pictures/interdictor-near.webp';
import republicSky from './pictures/republic-sky.webp';
import republicFar from './pictures/republic-far.webp';
import republicLead from './pictures/republic-lead.webp';
import republicGlow from './pictures/republic-glow.webp';
import republicNear from './pictures/republic-near.webp';
import hammerheadSky from './pictures/hammerhead-sky.webp';
import hammerheadFar from './pictures/hammerhead-far.webp';
import hammerheadLead from './pictures/hammerhead-lead.webp';
import hammerheadGlow from './pictures/hammerhead-glow.webp';
import hammerheadNear from './pictures/hammerhead-near.webp';
import huttSky from './pictures/hutt-sky.webp';
import huttFar from './pictures/hutt-far.webp';
import huttLead from './pictures/hutt-lead.webp';
import huttGlow from './pictures/hutt-glow.webp';
import cartelSky from './pictures/cartel-sky.webp';
import cartelFar from './pictures/cartel-far.webp';
import cartelLead from './pictures/cartel-lead.webp';
import cartelGlow from './pictures/cartel-glow.webp';

/**
 * Ships of the map over a planet, in layers that move on their own. `scripts/loading/pictures.mjs`
 * takes them, and says which way the ships fly.
 */
export interface Picture {
  name: string;
  layers: {
    sky: string;
    far: string;
    lead: string;
    /** The flames and lamps of the leading ship. */
    glow: string;
    /** Fighters. The Hutts have none. */
    near?: string;
  };
  /** The point the ships fly towards, in picture heights from the middle. */
  towards: [x: number, y: number];
  direction: [x: number, y: number, z: number];
}

export const PICTURES: Picture[] = [
  {
    name: 'sith',
    layers: { sky: sithSky, far: sithFar, lead: sithLead, glow: sithGlow, near: sithNear },
    towards: [2.186, -0.577],
    direction: [0.746, 0.197, -0.637],
  },
  {
    name: 'interdictor',
    layers: {
      sky: interdictorSky,
      far: interdictorFar,
      lead: interdictorLead,
      glow: interdictorGlow,
      near: interdictorNear,
    },
    towards: [2.314, 0.093],
    direction: [0.778, -0.031, -0.627],
  },
  {
    name: 'republic',
    layers: {
      sky: republicSky,
      far: republicFar,
      lead: republicLead,
      glow: republicGlow,
      near: republicNear,
    },
    towards: [2.15, -0.457],
    direction: [0.746, 0.158, -0.647],
  },
  {
    name: 'hammerhead',
    layers: {
      sky: hammerheadSky,
      far: hammerheadFar,
      lead: hammerheadLead,
      glow: hammerheadGlow,
      near: hammerheadNear,
    },
    towards: [2.582, -0.225],
    direction: [0.808, 0.07, -0.584],
  },
  {
    name: 'hutt',
    layers: { sky: huttSky, far: huttFar, lead: huttLead, glow: huttGlow },
    towards: [1.955, -0.496],
    direction: [0.711, 0.181, -0.679],
  },
  {
    name: 'cartel',
    layers: { sky: cartelSky, far: cartelFar, lead: cartelLead, glow: cartelGlow },
    towards: [2.572, 0.15],
    direction: [0.808, -0.047, -0.587],
  },
];
