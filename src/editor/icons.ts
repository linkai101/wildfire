/**
 * The scene editor's icons: small line drawings on a 16-unit grid, in the
 * text color (currentColor). Original, drawn here.
 */
const PATHS = {
  eye: '<path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="2"/>',
  play: '<path d="M5 3.2v9.6L12.6 8z" fill="currentColor" stroke="none"/>',
  trash: '<path d="M3 4.5h10M6.5 4.5V2.8h3v1.7M4.4 4.5l.6 8.7h6l.6-8.7"/>',
  plus: '<path d="M8 3.5v9M3.5 8h9"/>',
  minus: '<path d="M3.5 8h9"/>',
  undo: '<path d="M5.5 3.5 2.5 6.5l3 3"/><path d="M2.5 6.5h7a3.5 3.5 0 0 1 0 7H7"/>',
  redo: '<path d="M10.5 3.5l3 3-3 3"/><path d="M13.5 6.5h-7a3.5 3.5 0 0 0 0 7H9"/>',
  fit: '<path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10"/>',
  map: '<path d="M1.5 4 5.5 2.5l5 1.5 4-1.5V12l-4 1.5-5-1.5-4 1.5z"/><path d="M5.5 2.5V12M10.5 4v9.5"/>',
  aim: '<circle cx="8" cy="8" r="4.5"/><path d="M8 1.5v3M8 11.5v3M1.5 8h3M11.5 8h3"/>',
  reset: '<path d="M3 8a5 5 0 1 0 1.6-3.7"/><path d="M4.3 1.8v2.8h2.8"/>',
  talk: '<path d="M2.5 3.5h11v7h-6l-3 2.6v-2.6h-2z"/>',
  wait: '<path d="M4.5 2.5h7M4.5 13.5h7M5.5 2.5c0 3.2 5 3.3 5 5.5s-5 2.3-5 5.5M10.5 2.5c0 3.2-5 3.3-5 5.5s5 2.3 5 5.5"/>',
  queue: '<path d="M2.5 4.5h7M2.5 8h7M2.5 11.5h4"/><path d="M11 9.5l2.5 2-2.5 2"/>',
  walk: '<path d="M2.5 8h10M9 4.5 12.5 8 9 11.5"/>',
  free: '<circle cx="8" cy="3.6" r="1.5"/><path d="M8 5.8v4.2M4.8 7.6h6.4M8 10l-2.6 3.6M8 10l2.6 3.6"/>',
  cut: '<circle cx="4.5" cy="11.5" r="2"/><circle cx="11.5" cy="11.5" r="2"/><path d="M5.9 10 12 2.5M10.1 10 4 2.5"/>',
  end: '<path d="M4 14V2.5M4 3h8l-2 3 2 3H4"/>',
  edit: '<path d="M10.5 2.5l3 3-8 8H2.5v-3z"/>',
  down: '<path d="M4 6l4 4 4-4"/>',
  right: '<path d="M6 4l4 4-4 4"/>',
  left: '<path d="M10 4 6 8l4 4"/>',
  up: '<path d="M8 13V3M4.5 6.5 8 3l3.5 3.5"/>',
  check: '<path d="M3 8.5 6.5 12 13 4.5"/>',
  warn: '<path d="M8 2.5 14 13H2z"/><path d="M8 6.5v3M8 11.2v.4"/>',
  bounds: '<path d="M3 3.5 12.5 2.5l1 9-9.5 2z" stroke-dasharray="2 1.6"/>',
  hint: '<path d="M8 1.8l1.6 4.2 4.4.3-3.4 2.8 1.1 4.3L8 11 4.3 13.4l1.1-4.3L2 6.3l4.4-.3z"/>',
  ear: '<path d="M3 10V7a5 5 0 0 1 10 0v3"/><path d="M3 9.5h2v4H3zM11 9.5h2v4h-2z"/>',
} as const;

export type IconName = keyof typeof PATHS;

/** An icon, as an element (class se-ico). */
export function icon(name: IconName, cls = ''): HTMLSpanElement {
  const s = document.createElement('span');
  s.className = `se-ico ${cls}`;
  s.innerHTML = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name]}</svg>`;
  return s;
}
