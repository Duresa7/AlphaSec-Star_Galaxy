/**
 * For a control that goes away when it is used: hands the keyboard on to whatever takes its place.
 * It waits until everything has been drawn again, and leaves alone a focus that went elsewhere.
 */
export function passFocus(find: () => HTMLElement | null | undefined) {
  window.setTimeout(() => {
    const at = document.activeElement;
    if (at && at !== document.body && !(at instanceof HTMLDialogElement)) return;
    find()?.focus({ preventScroll: true });
  });
}
