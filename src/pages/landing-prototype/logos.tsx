/**
 * PROTOTYPE — throwaway. Four app-icon sets for the landing page dock.
 * TNIO always reuses the existing artwork, loaded as a mask so it can take an
 * accent colour the way an <img> can't.
 */

import { Newspaper, Orbit } from 'lucide-react';

const CENTER = { transformBox: 'view-box', transformOrigin: '32px 32px' } as const;

/* ── set 1 · Lucide ──────────────────────────────────────────────────────── */

export function LucideOrbitIcon() {
  return (
    <span className="lp-logo lp-logo--lucide lp-logo--lucide-spin">
      <Orbit size="100%" strokeWidth={1.6} />
    </span>
  );
}

export function LucideNewsIcon() {
  return (
    <span className="lp-logo lp-logo--lucide lp-logo--lucide-pop">
      <Newspaper size="100%" strokeWidth={1.6} />
      <i className="lp-lucide__badge" aria-hidden="true" />
    </span>
  );
}

/* ── set 2 · Custom line ─────────────────────────────────────────────────── */

export function GalaxyOrbits() {
  return (
    <svg viewBox="0 0 64 64" className="lp-logo lp-logo--orbits" aria-hidden="true">
      <g className="lp-boost" style={CENTER}>
        <circle className="lp-orbits__scan" cx="32" cy="32" r="28" />
        <circle className="lp-orbits__ring" cx="32" cy="32" r="21" />
        <circle className="lp-orbits__ring" cx="32" cy="32" r="12.5" />
        <circle className="lp-orbits__halo" cx="32" cy="32" r="8.5" />
        <circle className="lp-orbits__core" cx="32" cy="32" r="4.6" />
        <g className="lp-orbits__spin lp-orbits__spin--a" style={CENTER}>
          <circle cx="32" cy="11" r="3.4" />
        </g>
        <g className="lp-orbits__spin lp-orbits__spin--b" style={CENTER}>
          <circle cx="44.5" cy="32" r="2.4" />
        </g>
        <g className="lp-orbits__spin lp-orbits__spin--c" style={CENTER}>
          <circle cx="32" cy="4" r="2" />
        </g>
      </g>
    </svg>
  );
}

export function NewsPanel() {
  return (
    <svg viewBox="0 0 64 64" className="lp-logo lp-logo--panel" aria-hidden="true">
      <rect className="lp-panel__frame" x="9" y="11" width="46" height="42" rx="4" />
      <g className="lp-panel__lines">
        <rect x="17" y="21" width="19" height="4.6" rx="1" style={{ animationDelay: '0s' }} />
        <rect x="17" y="31.5" width="30" height="3.2" rx="1" style={{ animationDelay: '.5s' }} />
        <rect x="17" y="39.5" width="23" height="3.2" rx="1" style={{ animationDelay: '1s' }} />
      </g>
      <circle className="lp-panel__pulse" cx="45.5" cy="22" r="6.5" />
      <circle className="lp-panel__live" cx="45.5" cy="22" r="2.8" />
    </svg>
  );
}

/* ── set 3 · Bold solid ──────────────────────────────────────────────────── */

export function GalaxySolid() {
  return (
    <svg viewBox="0 0 64 64" className="lp-logo lp-logo--solid" aria-hidden="true">
      <g className="lp-solid__ring" style={CENTER}>
        <ellipse cx="32" cy="32" rx="27" ry="9.5" transform="rotate(-22 32 32)" />
      </g>
      <circle className="lp-solid__planet" cx="32" cy="32" r="13.5" />
      <path className="lp-solid__shade" d="M32 18.5a13.5 13.5 0 0 1 0 27Z" />
      <g className="lp-solid__moonpath" style={CENTER}>
        <circle className="lp-solid__moon" cx="32" cy="6" r="3.4" />
      </g>
    </svg>
  );
}

export function NewsSolid() {
  return (
    <svg viewBox="0 0 64 64" className="lp-logo lp-logo--solid" aria-hidden="true">
      <defs>
        <mask id="lp-news-solid-mask">
          <rect x="6" y="16" width="44" height="36" rx="3" fill="#fff" />
          <g className="lp-solid__bars">
            <rect x="13" y="24" width="18" height="5" rx="1" style={{ animationDelay: '0s' }} />
            <rect x="13" y="33" width="24" height="4" rx="1" style={{ animationDelay: '.5s' }} />
            <rect x="13" y="41" width="19" height="4" rx="1" style={{ animationDelay: '1s' }} />
          </g>
        </mask>
      </defs>
      <rect
        x="0"
        y="0"
        width="64"
        height="64"
        fill="currentColor"
        mask="url(#lp-news-solid-mask)"
      />
      <circle className="lp-solid__pulse" cx="52" cy="14" r="8" />
      <circle className="lp-solid__live" cx="52" cy="14" r="4.5" />
    </svg>
  );
}

/* ── set 4 · Technical ───────────────────────────────────────────────────── */

const CHART_NODES = [
  { x: 32, y: 13, r: 3.2 },
  { x: 50, y: 24, r: 2.3 },
  { x: 47, y: 45, r: 2.8 },
  { x: 26, y: 51, r: 2.1 },
  { x: 13, y: 33, r: 2.6 },
  { x: 30, y: 31, r: 4 },
];
const CHART_EDGES = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 4],
  [4, 0],
  [5, 0],
  [5, 2],
  [5, 4],
];

export function GalaxyStarChart() {
  return (
    <svg viewBox="0 0 64 64" className="lp-logo lp-logo--chart" aria-hidden="true">
      <g className="lp-boost" style={CENTER}>
        <circle className="lp-chart__bound" cx="32" cy="32" r="29" />
        <g className="lp-chart__edges">
          {CHART_EDGES.map(([a, b]) => (
            <line
              key={`${a}-${b}`}
              x1={CHART_NODES[a].x}
              y1={CHART_NODES[a].y}
              x2={CHART_NODES[b].x}
              y2={CHART_NODES[b].y}
            />
          ))}
        </g>
        <g className="lp-chart__sweep" style={CENTER}>
          <path d="M32 32 L32 3 A29 29 0 0 1 55.8 15.4 Z" />
        </g>
        {CHART_NODES.map((node, i) => (
          <circle
            key={i}
            className={i === 5 ? 'lp-chart__node lp-chart__node--hub' : 'lp-chart__node'}
            cx={node.x}
            cy={node.y}
            r={node.r}
            style={{ animationDelay: `${i * 0.42}s` }}
          />
        ))}
      </g>
    </svg>
  );
}

export function NewsBroadcast() {
  return (
    <svg viewBox="0 0 64 64" className="lp-logo lp-logo--cast" aria-hidden="true">
      <path className="lp-cast__mast" d="M32 23 V33" />
      <path className="lp-cast__legs" d="M23 53 L32 33 L41 53" />
      <path className="lp-cast__brace" d="M26.6 45 H37.4" />
      <path className="lp-cast__base" d="M21 53 H43" />
      <g className="lp-cast__waves">
        <g style={{ animationDelay: '0s' }}>
          <path d="M22.5 10.5 A15 15 0 0 0 22.5 27.5" />
          <path d="M41.5 10.5 A15 15 0 0 1 41.5 27.5" />
        </g>
        <g style={{ animationDelay: '.9s' }}>
          <path d="M26.5 13.5 A9 9 0 0 0 26.5 24.5" />
          <path d="M37.5 13.5 A9 9 0 0 1 37.5 24.5" />
        </g>
      </g>
      <circle className="lp-cast__dot" cx="32" cy="19" r="3.4" />
    </svg>
  );
}

/* ── TNIO ────────────────────────────────────────────────────────────────── */

export function TnioMark() {
  return (
    <span
      className="lp-logo lp-logo--tnio"
      style={{
        ['--lp-tnio-src' as string]: `url(${import.meta.env.BASE_URL}icons/codex-icon.png)`,
      }}
      aria-hidden="true"
    />
  );
}

export type IconSetKey = '1' | '2' | '3' | '4';

export const ICON_SETS = {
  '1': { galaxy: LucideOrbitIcon, news: LucideNewsIcon },
  '2': { galaxy: GalaxyOrbits, news: NewsPanel },
  '3': { galaxy: GalaxySolid, news: NewsSolid },
  '4': { galaxy: GalaxyStarChart, news: NewsBroadcast },
} as const;

export const ICON_SET_LABELS: Record<IconSetKey, string> = {
  '1': 'Lucide',
  '2': 'Line',
  '3': 'Solid',
  '4': 'Technical',
};
