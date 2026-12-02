/**
 * The scanner glyph: a viewfinder with a scan line across it.
 *
 * One drawing for every Scan control — the header shortcut and the products
 * page's action — so the same job keeps the same mark wherever it appears. It
 * is decorative: the control beside it already says "Scan".
 */
export function ScanIcon() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M4 8.5V6a2 2 0 0 1 2-2h2.5M15.5 4H18a2 2 0 0 1 2 2v2.5M20 15.5V18a2 2 0 0 1-2 2h-2.5M8.5 20H6a2 2 0 0 1-2-2v-2.5" />
      <path d="M4 12h16" />
    </svg>
  );
}
