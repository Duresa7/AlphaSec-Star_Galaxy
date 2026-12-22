/** PROTOTYPE — throwaway. Floating panel for mixing the `?chrome/icons/footer=` axes. */

import { useEffect } from 'react';
import { useSearchParams } from 'react-router';

export type Axis = {
  key: string;
  label: string;
  options: { value: string; label: string }[];
};

export function PrototypeSwitcher({
  axes,
  current,
}: {
  axes: Axis[];
  current: Record<string, string>;
}) {
  const [searchParams, setSearchParams] = useSearchParams();

  const set = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams);
    next.set(key, value);
    setSearchParams(next, { replace: true });
  };

  useEffect(() => {
    const cycle = (axis: Axis, delta: number) => {
      const values = axis.options.map((o) => o.value);
      const index = values.indexOf(current[axis.key]);
      const nextValue = values[(index + delta + values.length) % values.length];
      const next = new URLSearchParams(window.location.search);
      next.set(axis.key, nextValue);
      setSearchParams(next, { replace: true });
    };

    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, [contenteditable]')) return;
      // ← / → cycle the icon set, ↑ / ↓ cycle the footer.
      if (event.key === 'ArrowLeft') cycle(axes[1], -1);
      if (event.key === 'ArrowRight') cycle(axes[1], 1);
      if (event.key === 'ArrowUp') cycle(axes[2], -1);
      if (event.key === 'ArrowDown') cycle(axes[2], 1);
    };

    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [axes, current, setSearchParams]);

  return (
    <div className="lp-switcher">
      {axes.map((axis) => (
        <div className="lp-switcher__row" key={axis.key}>
          <span className="lp-switcher__label">{axis.label}</span>
          <div className="lp-switcher__opts">
            {axis.options.map((option) => (
              <button
                type="button"
                key={option.value}
                onClick={() => set(axis.key, option.value)}
                className={current[axis.key] === option.value ? 'is-on' : undefined}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
