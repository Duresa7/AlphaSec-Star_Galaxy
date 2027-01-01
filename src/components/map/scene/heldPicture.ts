import type { Marker } from './markers';
import {
  holdPicture,
  releasePicture,
  sizeToStart,
  type Held,
  type PictureSize,
} from './pictureStore';

/** The picture of one marker. While a sharper one is on its way, the one before is still shown. */
export function createPictureHolder() {
  let now: Held | null = null;
  let next: Held | null = null;
  let of: string | undefined;
  let settled = true;
  const letGo = () => {
    if (now) releasePicture(now);
    if (next) releasePicture(next);
    now = next = null;
    settled = true;
  };
  return {
    letGo,
    /** Whether asking once more for the same would change nothing. */
    get settled() {
      return settled;
    },
    /** Asks for a picture of some size, or for none, and tells what there is to show. */
    ask(picture: Marker['picture'], size: PictureSize | null, patience: () => number) {
      if (picture?.key !== of) {
        letGo();
        of = picture?.key;
      }
      if (!picture || !size) {
        letGo();
        return null;
      }
      if (!now) now = holdPicture(picture, sizeToStart(picture, size));
      else if (size === 'large' && now.size === 'small') next ??= holdPicture(picture, size);
      if (next?.texture) {
        releasePicture(now);
        [now, next] = [next, null];
      }
      for (const entry of [now, next]) {
        if (entry && !entry.texture) entry.patience = patience();
      }
      settled = now.texture !== null && !next && (size === 'small' || now.size === 'large');
      return now.texture;
    },
  };
}

export type PictureHolder = ReturnType<typeof createPictureHolder>;
