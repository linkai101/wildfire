/**
 * At the fire finder: the bearing the sights are on, read off the ring
 * with its compass point ("325° NW"), high in the frame (in the sky, clear of
 * the radio's subtitles), and a reading as it is taken ("Reading 325° NW"),
 * lit for a moment.
 */
export class FinderReadout {
  private el: HTMLDivElement;
  private value: HTMLSpanElement;
  private point: HTMLSpanElement;
  private taken: HTMLDivElement;
  private shown: string | null = null;

  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'finder-readout';
    const style = document.createElement('style');
    style.textContent = `
      .finder-readout{position:fixed;left:50%;top:7%;transform:translateX(-50%);z-index:15;pointer-events:none;text-align:center;
        font-family:var(--font);color:#f6e7cf;text-shadow:0 1px 6px rgba(20,14,26,.85);opacity:0;transition:opacity .3s ease;white-space:nowrap}
      .finder-readout .point{font-size:18px;font-weight:600;letter-spacing:.14em;opacity:.8;margin-left:10px}
      .finder-readout .value{display:block;font-size:34px;font-weight:700;letter-spacing:.08em;font-variant-numeric:tabular-nums}
      .finder-readout .taken{margin-top:8px;font-size:14px;letter-spacing:.06em;color:#2a1d24;background:#f2b46f;border-radius:2px;
        display:inline-block;padding:2px 9px;text-shadow:none;opacity:0;transition:opacity .25s ease}
    `;
    document.head.appendChild(style);
    this.value = document.createElement('span');
    this.value.className = 'value';
    this.point = document.createElement('span');
    this.point.className = 'point';
    this.taken = document.createElement('div');
    this.taken.className = 'taken';
    this.el.append(this.value, this.taken);
    document.body.appendChild(this.el);
  }

  /** Show the bearing (degrees "325", point "NW") and a reading just taken ("325° NW", or null), or hide it all on null. */
  show(bearing: { degrees: string; point: string } | null, reading: string | null): void {
    const key = bearing === null ? null : `${bearing.degrees}|${bearing.point}|${reading ?? ''}`;
    if (key === this.shown) return;
    this.shown = key;
    this.el.style.opacity = bearing === null ? '0' : '1';
    if (bearing === null) return;
    this.point.textContent = bearing.point;
    this.value.replaceChildren(`${bearing.degrees}°`, this.point);
    if (reading !== null) this.taken.textContent = `Reading ${reading}`;
    this.taken.style.opacity = reading === null ? '0' : '1';
  }
}
