import { useNavigate } from 'react-router';
import type { Session } from '@supabase/supabase-js';
import { useAuth } from '@/hooks/useAuth';
import { useRole } from '@/hooks/useRole';
import { useGalaxySelectionStore } from '@/store/galaxySelectionStore';
import { useGalaxyUIStore } from '@/store/galaxyUIStore';
import { getUserIdentity } from '@/utils/getUserIdentity';
import { downloadMap } from '../scene/downloadMap';
import { askToSignOut } from './actions';
import { useResolved } from './selection';

export const TITLE = 'TNIO x AlphaSec';

/** What the current view is called, in the words of the glossary. */
export function useViewName() {
  const viewMode = useGalaxySelectionStore((s) => s.viewMode);
  const isSystemItself = useResolved()?.kind === 'system';
  return {
    topdown: 'Galaxy Map',
    system: isSystemItself ? 'System View' : 'Planet View',
    fleet: 'Fleet View',
  }[viewMode];
}

/** Signing in with Google brings a picture along, under either of two names. */
function pictureOf(session: Session | null) {
  const { avatar_url, picture } = session?.user?.user_metadata ?? {};
  const url: unknown = avatar_url || picture;
  return typeof url === 'string' && url.startsWith('https://') ? url : null;
}

/** The person using the map, and the ways out of it. */
export function useAccount() {
  const { session, profile, signOut } = useAuth();
  const { isAdmin } = useRole();
  const navigate = useNavigate();
  const view = useViewName();
  return {
    isAdmin,
    name: getUserIdentity(session, profile, 'Signed in').displayName,
    picture: pictureOf(session),
    download: () => {
      downloadMap(TITLE, view);
      useGalaxyUIStore.getState().notify('Map saved as a picture');
    },
    openFeedback: () => void navigate('/feedback'),
    openAdmin: () => void navigate('/admin'),
    openSettings: () => void navigate('/settings'),
    goHome: () => void navigate('/'),
    signOut: () => askToSignOut(signOut),
  };
}
