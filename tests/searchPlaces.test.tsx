import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { SearchBar } from '../src/components/panels/SearchBar';
import { fleets as bundledFleets, starSystems } from '../src/data/galaxyData';
import { useGalaxyDataStore } from '../src/store/galaxyDataStore';
import { useGalaxySelectionStore } from '../src/store/galaxySelectionStore';
import { useGalaxyUIStore } from '../src/store/galaxyUIStore';
import type { Fleet, StarSystem } from '../src/types';
import { getOpenPlanet } from '../src/utils/places';
import { searchPlaces } from '../src/utils/searchPlaces';

const system = (id: string, name: string, planets: string[]) =>
  ({
    id,
    name,
    planets: planets.map((planet, i) => ({ id: `${id}-${i}`, name: planet, systemId: id })),
  }) as StarSystem;

const HOTH = system('hoth', 'Hoth', ['Hoth']);
const KESSEL = system('kessel', 'Kessel', ['Kessel', 'Kessel Minor']);
const NAR = system('nar', 'Nar Sector', ['Nar Shaddaa']);
const FLEET = { id: 'f', name: 'Hoth Patrol' } as Fleet;

const summary = (query: string, systems: StarSystem[], fleets: Fleet[] = []) =>
  searchPlaces(query, systems, fleets).map(({ type, name, parentName }) =>
    [type, name, parentName].filter(Boolean).join(' | '),
  );

describe('searchPlaces', () => {
  it('lists a system and its planet of the same name once, as a planet', () => {
    expect(summary('hoth', [HOTH])).toEqual(['planet | Hoth']);
    expect(summary('hoth', [system('h', 'hoth ', ['Hoth'])])).toEqual(['planet | Hoth']);
  });

  it('tells a system and its planets apart when there are several', () => {
    expect(summary('kessel', [KESSEL])).toEqual([
      'system | Kessel',
      'planet | Kessel | Kessel',
      'planet | Kessel Minor | Kessel',
    ]);
  });

  it('tells them apart when the names differ', () => {
    expect(summary('nar', [NAR])).toEqual([
      'system | Nar Sector',
      'planet | Nar Shaddaa | Nar Sector',
    ]);
    expect(summary('sector', [NAR])).toEqual(['system | Nar Sector']);
  });

  it('finds fleets and systems without planets', () => {
    expect(summary('hoth', [system('h', 'Hoth', [])], [FLEET])).toEqual([
      'system | Hoth',
      'fleet | Hoth Patrol',
    ]);
  });

  it('needs two letters and stops at ten results', () => {
    const many = Array.from({ length: 15 }, (_, i) => system(`s${i}`, `Rim ${i}`, [`Rim ${i}`]));
    expect(summary('r', many)).toEqual([]);
    expect(summary(' RIM ', many)).toHaveLength(10);
  });

  it('still finds every bundled name, each place once', () => {
    const names = [
      ...starSystems.flatMap((s) => [s.name, ...s.planets.map((p) => p.name)]),
      ...bundledFleets.map((f) => f.name),
    ];
    for (const name of names) {
      const results = searchPlaces(name, starSystems, bundledFleets);
      expect(results.filter((r) => r.name === name)).toHaveLength(1);
    }
  });
});

describe('getOpenPlanet', () => {
  it('shows the system itself only when it differs from its planets', () => {
    expect(getOpenPlanet(HOTH, null)?.name).toBe('Hoth');
    expect(getOpenPlanet(KESSEL, null)).toBeNull();
    expect(getOpenPlanet(KESSEL, 'kessel-1')?.name).toBe('Kessel Minor');
    expect(getOpenPlanet(NAR, null)).toBeNull();
  });
});

describe('SearchBar', () => {
  beforeEach(() => {
    useGalaxyDataStore.setState({ systems: [HOTH, KESSEL], fleets: [FLEET] });
    useGalaxySelectionStore.getState().setSelectedSystem(null);
    useGalaxyUIStore.setState({ activeModule: 'search', searchQuery: '' });
  });

  it('labels results in full words and opens the planet', () => {
    render(<SearchBar />);
    const input = screen.getByRole('textbox');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'hoth' } });

    const results = screen.getAllByRole('button');
    expect(results.map((r) => r.textContent)).toEqual(['PlanetHoth', 'FleetHoth Patrol']);

    fireEvent.click(results[0]);
    expect(useGalaxySelectionStore.getState()).toMatchObject({
      viewMode: 'system',
      selectedSystemId: 'hoth',
      selectedPlanetId: 'hoth-0',
    });
  });
});
