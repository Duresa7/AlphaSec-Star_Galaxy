import { useEffect, useRef } from 'react';

const DELAY_MS = 250;
/** For this long after one tooltip, the next one comes at once. */
const WARM_MS = 500;
const GAP = 8;
const EDGE = 8;

/** A control without words, which is one that needs explaining. */
function wordless(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  const control = target.closest<HTMLElement>('button[aria-label], a[aria-label]');
  return control && !control.textContent?.trim() ? control : null;
}

/**
 * Names every control that is only an icon, on hover and on keyboard focus. There is one tooltip
 * for the whole map, and it uses the name the control already has, so none can be forgotten.
 */
export function Tooltips() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const tip = ref.current;
    const root = tip?.parentElement;
    if (!tip || !root) return;
    let timer = 0;
    let shownFor: HTMLElement | null = null;
    let lastHidden = -Infinity;

    const hide = () => {
      window.clearTimeout(timer);
      if (!shownFor) return;
      shownFor = null;
      lastHidden = performance.now();
      delete tip.dataset.open;
      tip.hidePopover?.();
    };
    const show = (control: HTMLElement, instant: boolean) => {
      const label = control.getAttribute('aria-label');
      if (!label || !control.isConnected) return;
      shownFor = control;
      tip.textContent = label;
      tip.toggleAttribute('data-instant', instant);
      // The browser's top layer, so that it is also in front of a dialog.
      tip.showPopover?.();
      const box = control.getBoundingClientRect();
      const [w, h] = [tip.offsetWidth, tip.offsetHeight];
      const beside = control.closest('[data-tips="right"]') !== null;
      const above = box.top - GAP - h;
      const x = beside ? box.right + GAP : box.left + (box.width - w) / 2;
      const y = beside ? box.top + (box.height - h) / 2 : above < EDGE ? box.bottom + GAP : above;
      tip.style.left = `${Math.min(window.innerWidth - w - EDGE, Math.max(EDGE, x))}px`;
      tip.style.top = `${y}px`;
      tip.dataset.open = '';
    };

    const onOver = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const control = wordless(e.target);
      if (control === shownFor) return;
      hide();
      if (!control) return;
      const warm = performance.now() - lastHidden < WARM_MS;
      if (warm) show(control, true);
      else timer = window.setTimeout(() => show(control, false), DELAY_MS);
    };
    const onFocus = (e: FocusEvent) => {
      const control = wordless(e.target);
      hide();
      if (control?.matches(':focus-visible')) show(control, true);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') hide();
    };
    root.addEventListener('pointerover', onOver);
    root.addEventListener('pointerleave', hide);
    root.addEventListener('focusin', onFocus);
    root.addEventListener('focusout', hide);
    root.addEventListener('pointerdown', hide, true);
    root.addEventListener('scroll', hide, true);
    root.addEventListener('keydown', onKey, true);
    return () => {
      hide();
      root.removeEventListener('pointerover', onOver);
      root.removeEventListener('pointerleave', hide);
      root.removeEventListener('focusin', onFocus);
      root.removeEventListener('focusout', hide);
      root.removeEventListener('pointerdown', hide, true);
      root.removeEventListener('scroll', hide, true);
      root.removeEventListener('keydown', onKey, true);
    };
  }, []);
  // The control already carries the same words for anyone who listens instead of looks.
  return <div ref={ref} className="p-tip" popover="manual" aria-hidden="true" />;
}
