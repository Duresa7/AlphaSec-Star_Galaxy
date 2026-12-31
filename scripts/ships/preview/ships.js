// The build can photograph new ships before the map catalogue adds their entries.
import { shipCatalog } from '/src/data/shipCatalog.ts';

const craft = ['star_guard_fighter', 'supremacy_fighter', 'extinction_bomber', 'imperial_shuttle'];
const folder = '/models/fleet/v1';
export const ships = [...shipCatalog];
for (const id of craft) {
  const still = `${folder}/stills/${id}.webp`;
  if (ships.some((ship) => ship.still === still)) continue;
  ships.push({
    id,
    still,
    model: { light: `${folder}/light/${id}.glb`, full: `${folder}/full/${id}.glb` },
  });
}
