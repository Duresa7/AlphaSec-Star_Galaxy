import type { Vector3 } from 'three';

const digits = (n: number) => Number(n.toPrecision(15));

/**
 * A place on the map as the server gives it back, which is with 15 digits. One with more would come
 * back as another place, as if someone else had moved it. So every place is one of these from the
 * moment it is chosen or read, and two of them can be compared as they are.
 */
export const asStored = (position: Vector3) =>
  position.clone().set(digits(position.x), digits(position.y), digits(position.z));
