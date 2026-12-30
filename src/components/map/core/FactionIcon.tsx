import type { FactionConfig } from '@/types';
import { iconOf, type FactionIconShape } from '@/data/factionIcons';
import { useFaction } from './hooks';
import './factionIcons.css';

/** The sign of a faction in its own colour. The name beside it says the same, so it is not read out. */
export function FactionIcon({
  faction: { id, icon, barColor },
  className = '',
}: {
  faction: Pick<FactionConfig, 'barColor' | 'icon'> & { id?: string };
  className?: string;
}) {
  return <IconShape shape={iconOf({ id, icon })} color={barColor} className={className} />;
}

/** The same for a faction known only by its ID. */
export const FactionSign = ({ id }: { id: string }) => <FactionIcon faction={useFaction(id)} />;

export function IconShape({
  shape: { fill, line, width = 2 },
  color,
  className = '',
}: {
  shape: FactionIconShape;
  color?: string;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={`p-faction-icon ${className}`}
      style={{ ['--tone' as string]: color }}
      aria-hidden="true"
    >
      {line && <path d={line} fill="none" stroke="currentColor" strokeWidth={width} />}
      {fill && <path d={fill} fill="currentColor" fillRule="evenodd" />}
    </svg>
  );
}
