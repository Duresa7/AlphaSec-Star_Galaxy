/**
 * PROTOTYPE — throwaway. Three footer layouts for the landing page.
 * All three clear the bottom-right corner that the social icons occupy today,
 * which is the actual collision in the live design.
 *
 *   1 — Bar     one hairline bar: links · copyright · socials, all on one line
 *   2 — Center  two quiet centred lines, corners left empty
 *   3 — Corner  stacked in the bottom-left, mirroring the socials on the right
 */

import { Link } from 'react-router';
import { SocialRow, type ChromeKey, type PrototypeSocial } from './variants';

export type FooterKey = '1' | '2' | '3';

export const FOOTER_LABELS: Record<FooterKey, string> = {
  '1': 'Bar',
  '2': 'Center',
  '3': 'Corner',
};

const LINKS = [
  { to: '/privacy', label: 'Privacy Policy' },
  { to: '/terms', label: 'Terms of Service' },
  { to: '/credits', label: 'Credits' },
];

function FooterLinks({ stacked }: { stacked?: boolean }) {
  return (
    <nav className={stacked ? 'lp-footer__links lp-footer__links--stacked' : 'lp-footer__links'}>
      {LINKS.map(({ to, label }, i) => (
        <span className="lp-footer__linkwrap" key={to}>
          {i > 0 && !stacked && (
            <span className="lp-footer__dot" aria-hidden="true">
              ·
            </span>
          )}
          <Link to={to} className="lp-footer__link">
            {label}
          </Link>
        </span>
      ))}
    </nav>
  );
}

export function PrototypeFooter({
  layout,
  chrome,
  socials,
}: {
  layout: FooterKey;
  chrome: ChromeKey;
  socials: PrototypeSocial[];
}) {
  const year = new Date().getFullYear();

  if (layout === '2') {
    return (
      <footer className="lp-proto lp-footer lp-footer--center">
        <FooterLinks />
        <p className="lp-footer__copy">
          © {year} AlphaSec United
          <span className="lp-footer__dot" aria-hidden="true">
            ·
          </span>
          All rights reserved
          <span className="lp-footer__dot" aria-hidden="true">
            ·
          </span>
          Made by Duresa Kadi
        </p>
      </footer>
    );
  }

  if (layout === '3') {
    return (
      <footer className="lp-proto lp-footer lp-footer--corner">
        <FooterLinks stacked />
        <p className="lp-footer__copy">© {year} AlphaSec United</p>
        <p className="lp-footer__copy lp-footer__copy--faint">Made by Duresa Kadi</p>
      </footer>
    );
  }

  return (
    <footer className="lp-proto lp-footer lp-footer--bar">
      <div className="lp-footer__inner">
        <FooterLinks />
        <p className="lp-footer__copy">
          © {year} AlphaSec United
          <span className="lp-footer__dot" aria-hidden="true">
            ·
          </span>
          Made by Duresa Kadi
        </p>
        <SocialRow chrome={chrome} links={socials} />
      </div>
    </footer>
  );
}
