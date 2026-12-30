import { useEffect, useState, type RefObject } from 'react';
import { useReducedMotion } from 'framer-motion';

/** True while the element is on screen and the tab is in front. */
export function useOnScreen(target: RefObject<HTMLElement | null>) {
  const [seen, setSeen] = useState(true);
  const [front, setFront] = useState(() => !document.hidden);
  useEffect(() => {
    const element = target.current;
    if (!element) return;
    const watcher = new IntersectionObserver(([entry]) => setSeen(entry.isIntersecting));
    watcher.observe(element);
    const onChange = () => setFront(!document.hidden);
    document.addEventListener('visibilitychange', onChange);
    return () => {
      watcher.disconnect();
      document.removeEventListener('visibilitychange', onChange);
    };
  }, [target]);
  return seen && front;
}

export function useStillLights() {
  return useReducedMotion() ?? false;
}
