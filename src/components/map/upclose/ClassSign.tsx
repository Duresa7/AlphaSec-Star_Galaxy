import { classPath, CLASS_SHEET } from './classPaths';

/**
 * The sign of a class of ship, for ships people made up themselves, which have no picture. The
 * class is always written beside it.
 */
export function ClassSign({ shipClass }: { shipClass: string }) {
  const { width, height } = CLASS_SHEET;
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="up-class" aria-hidden="true">
      <path d={classPath(shipClass)} fillRule="evenodd" />
    </svg>
  );
}
