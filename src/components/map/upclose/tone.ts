import type { CSSProperties } from 'react';
import { useFaction } from '../core/hooks';

/** Who made the thing in your hands. Factions people made themselves share one make in their colour. */
const MAKES: Partial<Record<string, string>> = {
  galactic_republic: 'republic',
  sith_empire: 'sith',
  hutt_cartel: 'hutt',
  neutral: 'neutral',
  contested: 'contested',
};

/** Dresses an element in the colour and the make of a faction. */
export function useDress(faction: string) {
  const { barColor } = useFaction(faction);
  return {
    'data-make': MAKES[faction] ?? 'own',
    style: { ['--tone' as string]: barColor } as CSSProperties,
  };
}
