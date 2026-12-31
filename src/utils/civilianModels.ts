// Traffic models are centred, nose along +Z. Scale is the longest dimension in map units.
export const SHIP_VARIANTS = [
  { path: '/models/traffic/v1/freighter.glb', scale: 3 },
  { path: '/models/traffic/v1/courier.glb', scale: 1.85 },
  { path: '/models/traffic/v1/corvette.glb', scale: 2.25 },
  { path: '/models/traffic/v1/hauler.glb', scale: 3.3 },
  { path: '/models/traffic/v1/transport.glb', scale: 1.35 },
  { path: '/models/traffic/v1/patrol.glb', scale: 1.55 },
];
export const CIVILIAN_MODEL_PATHS = SHIP_VARIANTS.map(({ path }) => path);
