import { useGalaxyDataStore } from '@/store/galaxyDataStore';
import { useGalaxyUIStore } from '@/store/galaxyUIStore';
import { unfinishedWork } from './actions';

let watching = false;

/**
 * Asks before the page is closed or reloaded with unsaved map changes. Installed once and kept
 * for as long as the page lives, because the changes also outlive a visit to another page.
 */
export function warnAboutUnsavedChanges() {
  if (watching) return;
  watching = true;
  window.addEventListener('beforeunload', (event) => {
    // Text still being typed is only handed over when its field is left.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    const { builder, placement } = useGalaxyUIStore.getState();
    const { hasPendingChanges } = useGalaxyDataStore.getState();
    if (hasPendingChanges || builder || placement || unfinishedWork().length) {
      event.preventDefault();
    }
  });
}
