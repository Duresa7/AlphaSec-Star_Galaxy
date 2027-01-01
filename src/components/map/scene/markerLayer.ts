import * as THREE from 'three';
import { markerMatches } from '../core/search';
import { strongOf } from '../upclose/light';
import { asideOf } from './berths';
import { closeUpBefore, forgetMarker, noteMarker } from './continuity';
import { createPictureHolder } from './heldPicture';
import { createDrawing, PART, type Drawn } from './markerDrawing';
import { drawnRadius, insideBand, showsReal, sizeAt, soonReal } from './markerPictures';
import { mapView, middlePixel, paintedRadius } from './mapView';
import { screenSpots, type Marker } from './markers';
import { PICTURE_SIDES } from './pictureStore';
import { LOOKS_AGAIN, watchView } from './stillness';

/** Pictures are asked for a little before they come into sight. */
const NEARBY = 120;
const inSight = (id: string) => {
  const spot = screenSpots.get(id);
  const edge = NEARBY + (spot?.r ?? 0);
  return (
    spot !== undefined &&
    spot.x > -edge &&
    spot.y > -edge &&
    spot.x < mapView.width + edge &&
    spot.y < mapView.height + edge
  );
};

/** The largest and most central ones are what someone looks at first. */
const patienceOf = (id: string) => {
  const spot = screenSpots.get(id);
  const middle = middlePixel();
  return spot ? Math.hypot(spot.x - middle.x, spot.y - middle.y) / spot.r : Infinity;
};

/** A ship is narrow, so it may be longer than the arrow it takes the place of. */
const SHIP = 1.12;
/** How dark it is behind the thing itself. A ship leaves some of its sign to be seen. */
const WELL = { system: 1, fleet: 0.72 };
/** Leaves a dark edge between a planet and its band. */
const APART = 0.93;
const HOVER = 1.18;
const FADE_PER_SECOND = 11;
const SETTLE_PER_SECOND = 7;
/** Closer than this to where it is going, something has arrived. Nobody can see the rest. */
const ARRIVED = 1e-6;
const reached = (now: number, goal: number) => (Math.abs(goal - now) < ARRIVED ? goal : now);

/** What all markers go by in a frame. */
export interface Scene {
  markers: Marker[];
  plain: boolean;
  searchQuery: string;
  hoveredId: string | null;
  /** Of the screen. */
  ratio: number;
}

/** One marker as it is drawn just now, which follows what it should be. */
interface Follower extends Drawn {
  marker: Marker;
  color: THREE.Color;
  /** Its colour as strong as it gets, for the band. */
  strong: THREE.Color;
  matched: boolean;
  target: number;
  grown: number;
  near: boolean;
  /** How much of the real thing is showing. */
  share: number;
  /** How much larger it still is than a marker, just after coming back from it. */
  extra: number | null;
  aside: { x: number; z: number };
  note: ReturnType<typeof noteMarker> | null;
  held: ReturnType<typeof createPictureHolder>;
  /** Whether it is still on its way, and would come out differently in the next frame. */
  busy: boolean;
}

const follow = (marker: Marker, slot: number): Follower => ({
  marker,
  slot,
  parts: 0,
  picture: null,
  color: new THREE.Color(marker.color),
  strong: strongOf(marker.color),
  matched: true,
  target: 1,
  grown: 1,
  near: false,
  share: 0,
  extra: null,
  aside: { x: 0, z: 0 },
  note: null,
  held: createPictureHolder(),
  busy: true,
});

/** Nothing of a marker reaches further than this, for a sign with a radius of one. */
const REACHES = 3;

/** Which parts there are to see of a marker, by how much of the real thing is showing. */
const partsOf = ({ kind, contested, custom }: Marker, share: number) => {
  const planet = kind === 'system';
  return (
    PART.face |
    (share < 1 ? PART.back | (planet && custom ? PART.halo : 0) : 0) |
    (share > 0
      ? PART.backing | PART.band | PART.well | PART.real | (planet && contested ? PART.gaps : 0)
      : 0)
  );
};

/**
 * Moves and draws all markers. What cannot have changed since the last frame is left as it is,
 * which on a map that nobody touches is everything.
 */
export function createMarkerLayer(root: THREE.Object3D) {
  const drawing = createDrawing(root);
  const viewChanged = watchView();
  let inOrder: Follower[] = [];
  let last: Scene | null = null;
  let since = 0;
  const at = new THREE.Vector3();

  const leave = ({ held, marker }: Follower) => {
    held.letGo();
    forgetMarker(marker.id);
  };

  const take = (markers: Marker[]) => {
    const before = new Map(inOrder.map((follower) => [follower.marker.id, follower]));
    const old = inOrder;
    const gone = new Set(old);
    const slots = drawing.slotsFor(markers.map(({ kind }) => kind));
    inOrder = markers.map((marker, i) => {
      const slot = slots[i];
      // Two that share an ID by mistake are told apart by their place.
      const known = old[i]?.marker.id === marker.id ? old[i] : before.get(marker.id);
      if (!known || !gone.delete(known)) return follow(marker, slot);
      if (known.marker.color !== marker.color) {
        known.color.set(marker.color);
        known.strong = strongOf(marker.color);
      }
      known.marker = marker;
      known.slot = slot;
      return known;
    });
    for (const follower of gone) leave(follower);
  };

  const step = (
    follower: Follower,
    camera: THREE.Camera,
    dt: number,
    { plain, ratio }: Scene,
    aside: Follower['aside'],
  ) => {
    const { marker, matched, target } = follower;
    const { picture } = marker;
    const fleet = marker.kind === 'fleet';
    const shareBefore = follower.share;
    follower.grown = reached(
      follower.grown + (target - follower.grown) * Math.min(1, dt * 16),
      target,
    );

    const { y: height } = camera.position;
    const own = plain ? marker.size : sizeAt(marker.kind, marker.size, height);
    follower.aside = aside;
    at.set(marker.x + aside.x, 0, marker.z + aside.z);
    const depth = camera.position.distanceTo(at);
    const painted = paintedRadius(own, depth, mapView.height);
    const drawn = drawnRadius(painted, own, mapView.height);
    follower.near =
      matched &&
      (plain ? marker.designed : showsReal(marker.kind, marker.size, height, follower.near));
    const soon =
      follower.near ||
      follower.share > 0 ||
      (!plain && matched && soonReal(marker.kind, marker.size, height));
    const pixels = 2 * (picture?.reach ?? 1) * drawn * ratio;
    const sharp = pixels > PICTURE_SIDES.small ? 'large' : 'small';
    const texture = follower.held.ask(picture, soon && inSight(marker.id) ? sharp : null, () =>
      patienceOf(marker.id),
    );

    // A planet lies inside the band around it. A ship reaches beyond its own.
    const room = fleet || plain ? 1 : insideBand(drawn, mapView.height);
    const inner = fleet || plain ? 1 : room * APART;
    const scale = own * (plain ? 1 : drawn / painted);
    if (follower.extra === null) {
      const before = closeUpBefore(marker.id);
      follower.extra = before && texture ? before / (scale * inner) : 1;
      if (before && texture) follower.share = 1;
    }
    follower.extra = reached(1 + (follower.extra - 1) * Math.exp(-dt * SETTLE_PER_SECOND), 1);
    const size = scale * follower.grown * follower.extra;
    // What is opened from here grows out of what is seen, which is the whole sign from afar.
    follower.note = noteMarker(marker.id, size * (follower.share > 0.5 ? inner : 1), aside);

    const goal = texture && follower.near ? 1 : 0;
    follower.share += (goal - follower.share) * (1 - Math.exp(-dt * FADE_PER_SECOND));
    if (Math.abs(goal - follower.share) < 0.004) follower.share = goal;
    const alpha = matched ? 1 : 0.14;
    follower.busy =
      follower.grown !== target ||
      follower.extra !== 1 ||
      follower.share !== goal ||
      follower.share !== shareBefore ||
      !follower.held.settled;

    const share = texture ? follower.share : 0;
    const view = camera.matrixWorldInverse.elements;
    const x = view[0] * at.x + view[8] * at.z + view[12];
    const y = view[1] * at.x + view[9] * at.z + view[13];
    const z = view[2] * at.x + view[10] * at.z + view[14];
    drawing.set(follower.slot, {
      x,
      y,
      z,
      size,
      color: follower.color,
      strong: follower.strong,
      room,
      reach: inner * (picture?.reach ?? 1) * (fleet ? SHIP : 1),
      alpha,
      share,
      well: WELL[marker.kind],
    });
    const lens = camera.projectionMatrix.elements;
    const edge = size * REACHES;
    const inView =
      Math.abs(lens[0] * x + lens[8] * z) <= -z + lens[0] * edge &&
      Math.abs(lens[5] * y + lens[9] * z) <= -z + lens[5] * edge;
    follower.parts = inView ? partsOf(marker, share) : 0;
    follower.picture = texture;
  };

  return {
    step(camera: THREE.Camera, dt: number, scene: Scene) {
      camera.updateMatrixWorld();
      const { markers, plain, searchQuery, hoveredId, ratio } = scene;
      const taken = last?.markers !== markers;
      if (taken) take(markers);
      const searched = taken || last?.searchQuery !== searchQuery;
      since += dt;
      const all =
        viewChanged(camera) ||
        searched ||
        last?.plain !== plain ||
        last.ratio !== ratio ||
        since > LOOKS_AGAIN;
      if (all) since = 0;
      last = scene;
      const now = performance.now();
      let changed = all;
      for (const follower of inOrder) {
        const { marker } = follower;
        if (searched) follower.matched = markerMatches(marker, searchQuery);
        const target = hoveredId === marker.id ? HOVER : 1;
        const { aside: was } = follower;
        const aside = marker.kind === 'fleet' ? asideOf(marker.id) : was;
        if (
          all ||
          follower.busy ||
          target !== follower.target ||
          aside.x !== was.x ||
          aside.z !== was.z
        ) {
          follower.target = target;
          step(follower, camera, dt, scene, aside);
          changed = true;
        } else if (follower.note) follower.note.at = now;
      }
      if (changed) drawing.show(inOrder);
    },
    dispose() {
      for (const follower of inOrder) leave(follower);
      drawing.dispose();
    },
  };
}
