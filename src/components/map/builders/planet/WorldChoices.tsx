import { useState, type ReactNode } from 'react';
import { ChevronRight, RotateCcw, Sparkles } from 'lucide-react';
import type { Detailed } from '@/components/three/worlds/bake';
import {
  mostOf,
  surprise,
  WORLD_PRESETS,
  WORLD_SETTINGS,
  WORLD_WORDS,
  type Adjustable,
  type WorldPreset,
  type WorldSetting,
} from '@/config/worlds';
import type { PlanetAppearance, PlanetDraft } from '@/types';
import { equalJSON } from '@/utils/equalJSON';
import { ColorField, Slider, Switch } from '../../core/fields';
import './worlds.css';

/** Planets with mountains, canyons and layers: which one to begin with, and what to change on it. */

const tileOf = ({ id }: WorldPreset) => `/models/planets/worlds/v1/${id}.webp`;

/** Marks the world whose colours it still has. The sliders may have moved since. */
const isStill = ({ appearance: a }: WorldPreset, look: PlanetAppearance) =>
  look.world?.kind === a.world.kind &&
  look.colorLow === a.colorLow &&
  look.colorMid === a.colorMid &&
  look.colorHigh === a.colorHigh;

export function WorldStart({
  draft,
  onChange,
}: {
  draft: PlanetDraft;
  onChange: (patch: Partial<PlanetDraft>) => void;
}) {
  const { type, appearance } = draft;
  /** What "Back to the start" goes back to: how it was opened, or the world picked last. */
  const [start, setStart] = useState({ type, appearance });
  const pick = ({ planetType, appearance: picked }: WorldPreset) => {
    const next = {
      type: planetType,
      appearance: { ...picked, world: { ...picked.world }, seed: appearance.seed },
    };
    setStart(next);
    onChange(next);
  };
  return (
    <section className="b-section">
      <h3>Detailed worlds</h3>
      <div className="w-tiles" role="group" aria-label="Detailed worlds">
        {WORLD_PRESETS.map((world) => (
          <button
            key={world.id}
            type="button"
            aria-pressed={isStill(world, appearance)}
            title={world.description}
            onClick={() => pick(world)}
          >
            <img src={tileOf(world)} alt="" width={96} height={96} draggable={false} />
            {world.label}
          </button>
        ))}
      </div>
      <div className="w-row">
        <button
          type="button"
          className="p-button"
          title="A new world nobody has seen before"
          onClick={() => {
            const { planetType, appearance: found } = surprise();
            onChange({ type: planetType, appearance: found });
          }}
        >
          <Sparkles aria-hidden="true" />
          Surprise me
        </button>
        <button
          type="button"
          className="p-button"
          title="Undoes everything since you picked a world or opened the builder"
          disabled={equalJSON(start.appearance, appearance)}
          onClick={() => onChange(start)}
        >
          <RotateCcw aria-hidden="true" />
          Back to the start
        </button>
      </div>
    </section>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="b-section">
      <h3>{title}</h3>
      {children}
    </section>
  );
}

function Folded({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="w-folded">
      <summary>
        <ChevronRight aria-hidden="true" />
        {title}
      </summary>
      <div className="b-section">{children}</div>
    </details>
  );
}

const isWorldSetting = (setting: Adjustable): setting is WorldSetting =>
  WORLD_SETTINGS.some((known) => known === setting);

const MOONS = ['None', 'One', 'Two', 'Three'];

export function WorldControls({
  look,
  onChange,
}: {
  look: Detailed;
  onChange: (patch: Partial<PlanetAppearance>) => void;
}) {
  const { world } = look;
  const words = WORLD_WORDS[world.kind];
  const change = (setting: Adjustable, value: number) =>
    onChange(
      isWorldSetting(setting) ? { world: { ...world, [setting]: value } } : { [setting]: value },
    );
  const slider = (setting: Adjustable, label: string) => {
    const most = mostOf(setting);
    return (
      <Slider
        key={setting}
        label={label}
        max={most}
        value={isWorldSetting(setting) ? world[setting] : look[setting]}
        format={(value) => `${Math.round((value / most) * 100)}%`}
        onChange={(value) => change(setting, value)}
      />
    );
  };
  const all = (names: object) =>
    Object.entries(names).map(([setting, label]) => slider(setting as Adjustable, label));

  const stormy = Boolean(words.storms) && world.storms > 0;
  const cloudy = look.clouds > 0 || stormy;
  const flashes = stormy && world.lightning > 0;
  const airy = look.atmosphere > 0;
  return (
    <>
      <Group title={world.kind === 'gas' ? 'Weather bands' : 'Land'}>{all(words.land)}</Group>
      <Group title="Sky">
        {slider('clouds', 'Clouds')}
        {cloudy && slider('cloudHeight', 'Cloud height')}
        {words.storms && slider('storms', 'Storms')}
        {stormy && slider('lightning', 'Lightning')}
        {slider('atmosphere', 'Air')}
        {airy && slider('haze', 'Haze')}
      </Group>
      <Group title="Around it">
        <div className="w-counts">
          <span id="w-moons">Moons</span>
          <div role="group" aria-labelledby="w-moons">
            {MOONS.map((label, count) => (
              <button
                key={label}
                type="button"
                aria-pressed={world.moons === count}
                onClick={() => change('moons', count)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        {slider('rings', 'Rings')}
        {slider('debris', 'Drifting rocks')}
        <Switch
          checked={world.station > 0}
          onChange={() => change('station', world.station > 0 ? 0 : 1)}
        >
          Space station
        </Switch>
      </Group>
      <Folded title="Colours">
        <div className="b-colors">
          {(['colorLow', 'colorMid', 'colorHigh'] as const).map((part, i) => (
            <ColorField
              key={part}
              label={words.colors[i]}
              value={look[part]}
              onChange={(color) => onChange({ [part]: color })}
            />
          ))}
          {airy && (
            <ColorField
              label="Air"
              value={look.atmosphereColor}
              onChange={(atmosphereColor) => onChange({ atmosphereColor })}
            />
          )}
          {cloudy && (
            <ColorField
              label="Clouds"
              value={look.cloudColor}
              onChange={(cloudColor) => onChange({ cloudColor })}
            />
          )}
          {(words.light || flashes) && (
            <ColorField
              label={words.light ?? 'Lightning'}
              value={look.nightLightColor}
              onChange={(nightLightColor) => onChange({ nightLightColor })}
            />
          )}
          {look.rings > 0 && (
            <ColorField
              label="Rings"
              value={look.ringColor}
              onChange={(ringColor) => onChange({ ringColor })}
            />
          )}
        </div>
      </Folded>
      {(words.shine || Object.keys(words.fine).length > 0) && (
        <Folded title="Fine tuning">
          {all(words.fine)}
          {words.shine && (
            <Slider
              label="Shine"
              value={1 - look.roughness}
              format={(value) => `${Math.round(value * 100)}%`}
              onChange={(shine) => onChange({ roughness: 1 - shine })}
            />
          )}
        </Folded>
      )}
    </>
  );
}
