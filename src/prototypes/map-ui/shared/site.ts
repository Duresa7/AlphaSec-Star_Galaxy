import { notify, setSignedOut, useProto } from '../core/store';
import { downloadMap } from '../scene/mapApi';

export const TITLE = 'TNIO x AlphaSec';

export const useViewName = () => {
  const altitude = useProto((s) => s.altitude);
  const kind = useProto((s) => s.selection?.kind);
  if (altitude === 'map') return 'Galaxy Map';
  return kind === 'fleet' ? 'Fleet View' : 'Planet View';
};

// These two pages need an account and leaving would throw away the edits made here.
export const openFeedback = () =>
  notify('On the live map this opens the Feedback page. It is switched off here.');
export const openAdmin = () =>
  notify('On the live map this opens the Admin page. It is switched off here.');
export const signOut = () => setSignedOut(true);

export function download(view: string) {
  downloadMap(TITLE, view);
  notify('Map saved as a picture');
}
