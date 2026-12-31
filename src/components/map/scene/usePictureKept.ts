import { useEffect, useRef } from 'react';
import { usePlainMarkers } from '../core/hooks';
import type { MarkerPicture } from './markerPictures';
import { holdPicture, releasePicture, type Held } from './pictureStore';

/** Has the picture of an opened place at hand, so that going back ends at the thing itself. */
export function usePictureKept(picture: MarkerPicture | null) {
  const kept = useRef<Held>(null);
  const plain = usePlainMarkers();
  const wanted = useRef(picture);
  useEffect(() => void (wanted.current = picture));
  const key = plain ? undefined : picture?.key;
  useEffect(() => {
    if (key === undefined || !wanted.current) return;
    const held = holdPicture(wanted.current);
    kept.current = held;
    return () => {
      kept.current = null;
      releasePicture(held);
    };
  }, [key]);
  return kept;
}
