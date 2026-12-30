import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { shipCatalog } from '@/data/shipCatalog';
import { fitFleet, FLEET_SCALE, FLEET_TURN } from '@/components/map/scene/fleetFit';
import { framedView, MAP_FOV, mapView, radiusFilling } from '@/components/map/scene/mapView';
import type { ShipModelType } from '@/types';
import { formationCorners, TABLE } from '@/utils/formation';
import { MOST_ESCORTS } from '@/utils/fleetComposition';

const types = shipCatalog.map((ship) => ship.modelType);
/** The screen, and what each look covers of its top, bottom and right. */
const screens = {
  'Console, small phone': [320, 568, 60, 216, 0, 24],
  'Console, phone': [390, 844, 60, 229, 0, 24],
  'Console, phone on its side': [844, 390, 56, 180, 0, 24],
  'Console, desktop': [1440, 900, 56, 180, 0, 24],
  'Console, tablet': [834, 1112, 56, 187, 0, 24],
  'Console, large tablet': [1024, 1366, 56, 224, 0, 24],
  'Modern, small phone': [320, 568, 70, 295, 0, 0],
  'Modern, phone': [390, 844, 70, 439, 0, 0],
  'Modern, small phone on its side': [568, 320, 70, 166, 0, 0],
  'Modern, phone on its side': [844, 390, 64, 90, 432, 0],
  'Modern, tablet': [820, 1180, 64, 90, 432, 0],
  'Modern, desktop': [1440, 900, 64, 90, 432, 0],
} as const;

/** Where a fleet ends up on the screen, seen through a real camera at the end of its flight. */
function look(
  name: keyof typeof screens,
  lead: ShipModelType,
  escorts: ShipModelType[],
  table = false,
) {
  const [width, height, top, bottom, right, lip] = screens[name];
  Object.assign(mapView, { width, height, framed: { left: 0, right, top, bottom, lip } });
  const radius = radiusFilling(0.5, 14);
  const fit = fitFleet({ lead, escorts, radius, ...framedView(), table });
  const camera = new THREE.PerspectiveCamera(MAP_FOV, width / height, 0.1, 100);
  camera.position.set(6, 4, 12);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const group = new THREE.Object3D();
  group.position.copy(fit.position);
  group.scale.setScalar(fit.scale * FLEET_SCALE);
  group.rotation.y = FLEET_TURN;
  group.updateMatrixWorld();
  const onScreen = (corner: [number, number, number]) => {
    const point = new THREE.Vector3(...corner).applyMatrix4(group.matrixWorld).project(camera);
    // The picture is moved over so that the view is centred in what is free.
    return {
      x: (width - right) / 2 + (point.x * width) / 2,
      y: (top + height - bottom) / 2 - (point.y * height) / 2,
    };
  };
  const seen = formationCorners(lead, escorts).map(onScreen);
  const rim = Array.from({ length: 48 }, (_, i) => {
    const angle = (i / 48) * Math.PI * 2;
    return onScreen([Math.cos(angle) * TABLE.radius, TABLE.y, Math.sin(angle) * TABLE.radius]);
  });
  /** How much of the table, from near to far, lies behind what covers the bottom of the screen. */
  const [far, near] = [Math.min(...rim.map((p) => p.y)), Math.max(...rim.map((p) => p.y))];
  const hidden = Math.max(0, near - (height - bottom - lip)) / (near - far);
  const over = Math.max(
    ...seen.map(({ x, y }) => Math.max(-x, x - (width - right), -y, y - (height - bottom - lip))),
  );
  return { over, shrunk: fit.scale / radius, moved: fit.position.length(), hidden };
}

describe.each(Object.keys(screens) as Array<keyof typeof screens>)(
  'a fleet up close in %s',
  (at) => {
    it('is whole, whichever ship leads and however many follow', () => {
      for (const lead of types) {
        for (let count = 0; count <= MOST_ESCORTS; count++) {
          for (let from = 0; from < types.length; from++) {
            const escorts = Array.from(
              { length: count },
              (_, i) => types[(from + i) % types.length],
            );
            const { over, shrunk } = look(at, lead, escorts);
            expect(over, `${lead} with ${escorts}`).toBeLessThan(0);
            // It must stay something to look at.
            expect(shrunk).toBeGreaterThan(0.5);
          }
        }
      }
    });
  },
);

describe('the table under a fleet', () => {
  it.each(Object.keys(screens) as Array<keyof typeof screens>)(
    'comes into sight in %s without a ship leaving it',
    (at) => {
      for (const lead of types) {
        const plain = look(at, lead, types.slice(0, MOST_ESCORTS));
        const raised = look(at, lead, types.slice(0, MOST_ESCORTS), true);
        expect(raised.over, lead).toBeLessThan(0);
        expect(raised.shrunk).toBe(plain.shrunk);
        expect(raised.hidden).toBeLessThanOrEqual(plain.hidden + 1e-6);
        expect(raised.hidden, lead).toBeLessThan(at.endsWith('desktop') ? 0.01 : 0.5);
      }
    },
  );
});

it('shows a fleet with a ship nobody knows, whether it leads or follows', () => {
  // Older versions stored this one, and lists of ships can still hold it.
  const venator = 'venator' as ShipModelType;
  expect(look('Modern, desktop', 'valor', [venator]).over).toBeLessThan(0);
  expect(look('Modern, desktop', venator, ['valor']).over).toBeLessThan(0);
});

describe.each(['Console, desktop', 'Modern, desktop'] as const)('in %s', (at) => {
  it('a fleet stays exactly as it was, because there is room', () => {
    for (const lead of types) {
      for (const escorts of [
        [],
        ['thranta', 'valor', 'hutt', 'interdictor', 'republic'],
      ] as const) {
        const { shrunk, moved } = look(at, lead, [...escorts]);
        expect([lead, shrunk, moved]).toEqual([lead, 1, 0]);
      }
    }
  });

  it('a dreadnought in the lowest place only moves a little out from behind the interface', () => {
    const { shrunk, moved } = look(at, 'valor', ['republic', 'thranta', 'valor', 'sith']);
    expect(shrunk).toBe(1);
    expect(moved).toBeGreaterThan(0);
    expect(moved).toBeLessThan(1);
  });
});
