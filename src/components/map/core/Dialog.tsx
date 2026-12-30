import { useEffect, useRef, type ReactNode } from 'react';
import { motion, useReducedMotion } from 'framer-motion';

const EASE = [0.23, 1, 0.32, 1] as const;

/**
 * A panel that has to be dealt with before the map can be used again. The browser's own dialog
 * keeps the keyboard inside it, blocks what is behind, and hands focus back afterwards.
 */
export function Dialog({
  label,
  className,
  onClose,
  closeBeside = false,
  children,
}: {
  label: string;
  className: string;
  onClose: () => void;
  /** Whether a click beside the panel closes it, as Escape always does. */
  closeBeside?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const reduce = useReducedMotion();
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    // Left alone, the browser would pick the first button it finds.
    const start =
      dialog?.querySelector<HTMLElement>('[data-autofocus]') ?? dialog?.querySelector('h2');
    start?.focus();
    return () => dialog?.close();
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
    >
      {children}
    </motion.dialog>
  );
}
