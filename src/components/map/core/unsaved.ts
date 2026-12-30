import { useGalaxyUIStore } from '@/store/galaxyUIStore';
import { registerUnsavedWork } from '@/store/unsavedWork';
import { forgetWork, unsaved } from './actions';

let watching = false;

/**
 * Asks before unsaved map work is lost to closing, reloading or signing out. Installed once and
 * kept for as long as the page lives, because the work also outlives a visit to another page.
 */
export function warnAboutUnsavedChanges() {
  if (watching) return;
  watching = true;
  registerUnsavedWork({ describe: unsaved, forget: forgetWork });
  window.addEventListener('beforeunload', (event) => {
    // Text still being typed is only handed over when its field is left.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    const { builder, placement } = useGalaxyUIStore.getState();
    if (builder || placement || unsaved()) {
      event.preventDefault();
    }
  });
}
