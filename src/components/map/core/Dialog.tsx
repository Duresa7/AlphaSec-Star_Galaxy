import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { motion, useReducedMotion, type HTMLMotionProps } from 'framer-motion';

const EASE = [0.23, 1, 0.32, 1] as const;

/** What had the focus before the first of the open dialogs. One can ask something over another. */
let opener: Element | null = null;
let openDialogs = 0;

const canTakeFocus = (element: Element | null): element is HTMLElement =>
  element instanceof HTMLElement &&
  element !== document.body &&
  element.isConnected &&
  !element.matches(':disabled') &&
  !element.closest('[inert]') &&
  (element.checkVisibility?.() ?? true);

/**
 * Hands the focus back once everything has been drawn again. Often what opened the dialog is gone
 * by then, so the next best is what the interface wants pressed next, its heading, or the map.
 */
function returnFocus(to: Element | null) {
  queueMicrotask(() => {
    if (openDialogs || canTakeFocus(document.activeElement)) return;
    const look = '.map-look:not([inert])';
    const places = [
      to,
      ...[`${look} [data-autofocus]`, `${look} h2[tabindex="-1"]`, '.map-surface'].map((selector) =>
        document.querySelector(selector),
      ),
    ];
    places.find(canTakeFocus)?.focus({ preventScroll: true });
  });
}

/**
 * A panel that has to be dealt with before the map can be used again. The browser's own dialog
 * keeps the keyboard inside it and blocks what is behind. Focus goes back to what opened it.
 */
export function Dialog({
  label,
  className,
  onClose,
  closeBeside = false,
  children,
  ...rest
}: {
  label: string;
  className: string;
  onClose: () => void;
  /** Whether a click beside the panel closes it, as Escape always does. */
  closeBeside?: boolean;
  children: ReactNode;
} & Pick<HTMLMotionProps<'dialog'>, 'style'>) {
  const ref = useRef<HTMLDialogElement>(null);
  const reduce = useReducedMotion();
  // In the layout phase, because a dialog that has left the page cannot be closed properly.
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!openDialogs++) opener = document.activeElement;
    dialog?.showModal();
    // Left alone, the browser would pick the first button it finds.
    const start =
      dialog?.querySelector<HTMLElement>('[data-autofocus]') ?? dialog?.querySelector('h2');
    start?.focus();
    return () => {
      dialog?.close();
      if (!--openDialogs) returnFocus(opener);
    };
  }, []);
  return (
    <motion.dialog
      ref={ref}
      className={`map-dialog ${className}`}
      aria-label={label}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onPointerDown={(e) => {
        if (closeBeside && e.target === e.currentTarget) onClose();
      }}
      initial={{ opacity: 0, transform: reduce ? 'none' : 'translateY(14px) scale(0.985)' }}
      animate={{ opacity: 1, transform: reduce ? 'none' : 'translateY(0px) scale(1)' }}
      exit={{ opacity: 0, transition: { duration: 0.14, ease: EASE } }}
      transition={{ duration: 0.26, ease: EASE }}
      {...rest}
    >
      {children}
    </motion.dialog>
  );
}
