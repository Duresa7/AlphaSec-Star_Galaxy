/**
 * PROTOTYPE — throwaway. Landing page dock + social rail, mounted on the real
 * page behind three independent URL axes so treatments can be mixed:
 *
 *   ?chrome=original|sharp   tile container
 *   ?icons=1|2|3|4           glyph set (see logos.tsx)
 *   ?footer=1|2|3            footer layout (see FooterVariants.tsx)
 *
 * Base sizes target a 1920x1080 desktop; breakpoints step down from there.
 */

import type { ComponentType, CSSProperties, ReactNode } from 'react';
import { Link } from 'react-router';
import { ICON_SETS, TnioMark, type IconSetKey } from './logos';

export type ChromeKey = 'original' | 'sharp';

export type PrototypeApp = {
  key: 'galaxy' | 'news' | 'tnio';
  label: string;
  hint?: string;
  accent: string;
  mode: 'link' | 'button' | 'disabled';
  to?: string;
  onClick?: () => void;
};

export type PrototypeSocial = {
  href: string;
  ariaLabel: string;
  Icon: ComponentType;
  hoverLabel?: string;
};

const SOCIAL_META: Record<string, { name: string; accent: string }> = {
  'Donate via PayPal': { name: 'Donate', accent: '#00a1e0' },
  'GitHub profile': { name: 'GitHub', accent: '#a371f7' },
  'X profile': { name: 'X', accent: '#1d9bf0' },
  'Instagram profile': { name: 'Instagram', accent: '#e1306c' },
  'LinkedIn profile': { name: 'LinkedIn', accent: '#0a8ff0' },
};

export function socialMeta(ariaLabel: string) {
  return SOCIAL_META[ariaLabel] ?? { name: ariaLabel, accent: '#ffffff' };
}

function appLogo(app: PrototypeApp, icons: IconSetKey) {
  if (app.key === 'tnio') return <TnioMark />;
  const Logo = ICON_SETS[icons][app.key === 'galaxy' ? 'galaxy' : 'news'];
  return <Logo />;
}

function Tile({
  app,
  className,
  children,
}: {
  app: PrototypeApp;
  className: string;
  children: ReactNode;
}) {
  const style = { '--lp-accent': app.accent } as CSSProperties;
  const label = app.hint ? `${app.label} — ${app.hint}` : app.label;

  if (app.mode === 'link') {
    return (
      <Link to={app.to ?? '/'} className={className} style={style} aria-label={label}>
        {children}
      </Link>
    );
  }
  if (app.mode === 'button') {
    return (
      <button
        type="button"
        onClick={app.onClick}
        className={className}
        style={style}
        aria-label={label}
      >
        {children}
      </button>
    );
  }
  return (
    <span className={`${className} lp-tile--locked`} style={style} aria-label={label} role="img">
      {children}
    </span>
  );
}

/* ── dock ────────────────────────────────────────────────────────────────── */

export function AppDock({
  chrome,
  icons,
  apps,
}: {
  chrome: ChromeKey;
  icons: IconSetKey;
  apps: PrototypeApp[];
}) {
  if (chrome === 'sharp') {
    return (
      <div className="lp-proto lp-dock lp-dock--sharp">
        {apps.map((app) => (
          <Tile app={app} key={app.key} className="lp-tile lp-tile--sharp">
            <span className="lp-tile__scan" aria-hidden="true" />
            <span className="lp-tile__art">{appLogo(app, icons)}</span>
            <span className="lp-tile__foot">
              <span className="lp-tile__name">{app.label}</span>
              {app.hint && <span className="lp-tile__hint">{app.hint}</span>}
            </span>
          </Tile>
        ))}
      </div>
    );
  }

  return (
    <div className="lp-proto lp-dock lp-dock--original">
      {apps.map((app) => (
        <Tile app={app} key={app.key} className="lp-tile lp-tile--original">
          <span className="lp-tile__art">{appLogo(app, icons)}</span>
          <span className="lp-tile__pill">
            {app.label}
            {app.hint && <em>{app.hint}</em>}
          </span>
        </Tile>
      ))}
    </div>
  );
}

/* ── social rail ─────────────────────────────────────────────────────────── */

export function SocialRow({ chrome, links }: { chrome: ChromeKey; links: PrototypeSocial[] }) {
  const shape = chrome === 'sharp' ? 'lp-social--square' : 'lp-social--round';
  return (
    <div className={`lp-proto lp-socials lp-socials--${chrome}`}>
      {links.map(({ href, ariaLabel, Icon }) => {
        const meta = socialMeta(ariaLabel);
        return (
          <a
            key={href}
            className={`lp-social ${shape}`}
            style={{ '--lp-accent': meta.accent } as CSSProperties}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={ariaLabel}
            data-social={meta.name}
          >
            <Icon />
            <span className="lp-social__tip">{meta.name}</span>
          </a>
        );
      })}
    </div>
  );
}

export function InstagramGradientDef() {
  return (
    <svg className="lp-defs" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="lp-ig-grad" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0%" stopColor="#f9ce34" />
          <stop offset="45%" stopColor="#ee2a7b" />
          <stop offset="100%" stopColor="#6228d7" />
        </linearGradient>
      </defs>
    </svg>
  );
}
