/** A galaxy seen at an angle, for going back to all of it. Drawn like the other icons. */
export function GalaxyIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      aria-hidden="true"
    >
      <ellipse cx="12" cy="12" rx="10" ry="4.4" transform="rotate(-28 12 12)" />
      <circle cx="12" cy="12" r="2" fill="currentColor" />
      <path d="M4 5h.01M20 19h.01M18 3h.01M5 20h.01" />
    </svg>
  );
}
