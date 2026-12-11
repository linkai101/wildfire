/**
 * The hose's on-screen hint, at the bottom centre under the interact prompt:
 * a line for the water tank (a drop, then litres) or a warning (in yellow,
 * when you try to spray with no water coming), and under it the controls
 * while holding the hose.
 * config.hose.hint turns it off.
 */
export interface HoseHintState {
  /** [keys, what they do] in a row, each key its own square; the key 'mouse-left' draws a mouse with its left button lit, 'mouse' a mouse moved side to side. */
  controls: [string[], string][];
  /** The water tank ("1,234 / 1,900 L", drawn after a drop), or null. */
  tank: string | null;
  /** Shown in place of the tank, in yellow, or null. */
  warning: string | null;
}

const MOUSE_LEFT = `<svg class="mouse" viewBox="0 0 16 22" width="15" height="21" aria-label="Left mouse button">
  <rect x="1" y="1" width="14" height="20" rx="7" fill="none" stroke="#f6e7cf" stroke-width="1.6"/>
  <path d="M8 1.8 A6.2 6.2 0 0 0 1.8 8 V9.2 H8 Z" fill="#f2b46f"/>
  <path d="M8 1 V9.2 M1.8 9.2 H14.2" stroke="#f6e7cf" stroke-width="1.4"/>
</svg>`;

const MOUSE_MOVE = `<svg class="mouse" viewBox="0 0 34 22" width="31" height="21" aria-label="Mouse, side to side">
  <path d="M6.5 11 H1.5 M4.2 8 L1.2 11 L4.2 14 M27.5 11 H32.5 M29.8 8 L32.8 11 L29.8 14" fill="none" stroke="#f6e7cf" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="10" y="1" width="14" height="20" rx="7" fill="none" stroke="#f6e7cf" stroke-width="1.6"/>
  <path d="M17 1 V9.2 M10.8 9.2 H23.2" stroke="#f6e7cf" stroke-width="1.4"/>
</svg>`;

const DROP = `<svg class="drop" viewBox="0 0 12 16" width="11" height="15" aria-label="Water">
  <path d="M6 1 C6 1 1 7.2 1 10.4 A5 5 0 0 0 11 10.4 C11 7.2 6 1 6 1 Z" fill="#8FC8E8"/>
  <path d="M3.6 10.6 A2.5 2.5 0 0 0 5.6 13" fill="none" stroke="#E4F3FB" stroke-width="1.2" stroke-linecap="round"/>
</svg>`;

export class HoseHint {
  private el: HTMLDivElement;
  private shown = '';

  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'hose-hint';
    const style = document.createElement('style');
    style.textContent = `
      .hose-hint{position:fixed;left:50%;bottom:4.5%;transform:translateX(-50%);z-index:15;pointer-events:none;text-align:center;
        font-family:var(--font);font-size:14px;letter-spacing:.03em;color:#f6e7cf;text-shadow:0 1px 6px rgba(20,14,26,.85);
        opacity:0;transition:opacity .25s ease;white-space:nowrap}
      .hose-hint .line{margin-bottom:16px;display:flex;justify-content:center;align-items:center;gap:8px}
      .hose-hint .warn{color:#ffd76a;font-weight:700}
      .hose-hint .drop{filter:drop-shadow(0 1px 3px rgba(20,14,26,.8))}
      .hose-hint .row{display:inline-flex;gap:26px;align-items:center}
      .hose-hint .ctl{display:inline-flex;align-items:center;gap:9px}
      .hose-hint .keys{display:inline-flex;gap:4px}
      .hose-hint kbd{font:inherit;font-weight:700;color:#2a1d24;background:#f2b46f;border-radius:2px;
        box-sizing:border-box;min-width:21px;height:21px;padding:0 5px;display:inline-flex;align-items:center;justify-content:center;line-height:1}
      .hose-hint .mouse{filter:drop-shadow(0 1px 3px rgba(20,14,26,.8))}
    `;
    document.head.appendChild(style);
    document.body.appendChild(this.el);
  }

  /** Show the hint, or hide it on null. */
  show(state: HoseHintState | null): void {
    const key = state ? JSON.stringify(state) : '';
    if (key === this.shown) return;
    this.shown = key;
    if (!state) {
      this.el.style.opacity = '0';
      return;
    }
    this.el.replaceChildren();
    if (state.warning || state.tank) {
      const line = document.createElement('div');
      line.className = state.warning ? 'line warn' : 'line';
      if (state.warning) line.textContent = state.warning;
      else {
        line.innerHTML = DROP;
        line.append(document.createTextNode(state.tank!));
      }
      this.el.append(line);
    }
    {
      // The controls row always takes its space, so the tank line sits at the same height with or without it.
      const row = document.createElement('div');
      row.className = 'row';
      if (!state.controls.length) {
        row.style.visibility = 'hidden';
        row.innerHTML = MOUSE_LEFT;
      }
      for (const [keys, what] of state.controls) {
        const ctl = document.createElement('span');
        ctl.className = 'ctl';
        const group = document.createElement('span');
        group.className = 'keys';
        for (const k of keys) {
          if (k === 'mouse-left') group.insertAdjacentHTML('beforeend', MOUSE_LEFT);
          else if (k === 'mouse') group.insertAdjacentHTML('beforeend', MOUSE_MOVE);
          else {
            const kbd = document.createElement('kbd');
            kbd.textContent = k;
            group.append(kbd);
          }
        }
        ctl.append(group, document.createTextNode(what));
        row.append(ctl);
      }
      this.el.append(row);
    }
    this.el.style.opacity = '1';
  }
}
