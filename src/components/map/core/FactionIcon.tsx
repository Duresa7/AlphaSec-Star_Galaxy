import type { FactionConfig } from '@/types';
import { iconOf, type FactionIconShape } from '@/data/factionIcons';
import { useFaction } from './hooks';
import './factionIcons.css';

/** The sign of a faction in its own colour. The name beside it says the same, so it is not read out. */
export function FactionIcon({
  faction: { id, icon, barColor },
  large,
  className = '',
}: {
  faction: Pick<FactionConfig, 'barColor' | 'icon'> & { id?: string };
  large?: boolean;
  className?: string;
}) {
  return (
    <IconShape shape={iconOf({ id, icon })} color={barColor} large={large} className={className} />
  );
}

/** The same for a faction known only by its ID. */
export const FactionSign = ({ id }: { id: string }) => <FactionIcon faction={useFaction(id)} />;

export function IconShape({
  shape: { fill, small, line, width = 2 },
  color,
  large = false,
  className = '',
}: {
  shape: FactionIconShape;
  color?: string;
  /** From about 24 pixels on, there is room for every detail. */
  large?: boolean;
  className?: string;
}) {
  const solid = large ? fill : (small ?? fill);
  return (
    <svg
      viewBox="0 0 24 24"
      className={`p-faction-icon ${className}`}
      style={{ ['--tone' as string]: color }}
      aria-hidden="true"
    >
      {line && <path d={line} fill="none" stroke="currentColor" strokeWidth={width} />}
      {solid && <path d={solid} fill="currentColor" fillRule="evenodd" />}
    </svg>
  );
}
