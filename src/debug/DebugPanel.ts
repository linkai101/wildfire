/**
 * Debug panel, styled like the F3 stats overlay. Only built when the
 * page is opened with ?debug=1; H shows and hides it. Three sections:
 *  - Tools: free fly, stats overlay, minimap, collider lines
 *  - Time of day: art preset dropdown (blends live) and the blend time
 *  - Settings: render scale and field of view
 *  - Wildfire: fire scene presets, spot fire / put out where you look
 *  - Engine: park the fire engine at a spot, put it where you look, or take it away (one at a time)
 */
import { config } from '../config';
import type { ArtDirector } from '../art/ArtDirector';

/** A boolean the panel shows, backed by the game. */
export interface Toggle {
  get(): boolean;
  set(on: boolean): void;
}

export interface DebugHooks {
  /** Re-read cheap config values (render scale, FOV...). */
  syncConfig(): void;
  freeFly: Toggle;
  stats: Toggle;
  minimap: Toggle;
  colliders: Toggle;
  fire?: FireHooks;
  engine?: EngineHooks;
}

/** The game's wildfire, as the panel drives it. */
export interface FireHooks {
  scenes: { id: string; name: string }[];
  current(): string | null;
  /** Load a scene (null = no fire). */
  load(id: string | null): void;
  /** Light a spot fire where the view meets the ground. */
  spotAhead(): void;
  /** Put out the spot fire nearest where the view meets the ground. */
  putOutAhead(): void;
}

/** The fire engine, as the panel drives it. There is one: placing it again moves it. */
export interface EngineHooks {
  /** The map's vehicle spots. */
  spots: { id: string; name: string }[];
  /** A spot id, '@hand' when placed where you looked, or null when it is not on the map. */
  current(): string | null;
  /** Park it at a spot, or take it off the map (null). */
  place(id: string | null): void;
  /** Put it where the view meets the ground, facing away from you. */
  placeAhead(): void;
}

/** A slider in the Settings section: label, config object, key, min, max, step, display. */
interface Setting {
  name: string;
  /** The config section holding it (other keys may be non-numbers). */
  obj: Record<string, unknown>;
  key: string;
  min: number;
  max: number;
  step: number;
  show(v: number): string;
}

const SETTINGS: Setting[] = [
  { name: 'Render scale', obj: config.render, key: 'renderScale', min: 0.25, max: 1, step: 0.05, show: (v) => `${Math.round(v * 100)}%` },
  { name: 'Field of view', obj: config.render, key: 'fov', min: 50, max: 100, step: 1, show: (v) => `${v}°` },
];

// Matches the F3 stats overlay: flat translucent box, small cream text.
const STYLE = `
.debug-panel{position:fixed;top:8px;right:8px;z-index:10;width:240px;max-height:calc(100vh - 16px);overflow-y:auto;scrollbar-width:thin;
  padding:8px 10px;background:rgba(30,24,40,.6);color:#f3e6cf;font:12px/1.4 var(--font-tools);user-select:none}
.debug-panel[hidden]{display:none}
.debug-panel h1{margin:0;font-size:13px;font-weight:700;letter-spacing:.1em;text-transform:uppercase}
.debug-panel h2{margin:10px 0 2px;font-size:11px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;opacity:.6}
.debug-panel button,.debug-panel select{font:inherit;color:inherit;cursor:pointer;border:0;outline:none}
.debug-panel .row{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:22px}
.debug-panel .row > span:first-child{white-space:nowrap}
.debug-panel kbd{display:inline-block;min-width:16px;height:16px;box-sizing:border-box;padding:0 4px;margin-left:6px;vertical-align:1px;
  font:700 10px/16px var(--font-tools);text-align:center;letter-spacing:0;text-transform:none;color:#f3e6cf;
  background:rgba(255,255,255,.12);border:1px solid rgba(243,230,207,.3);border-bottom-width:2px;border-radius:3px}
.debug-panel .tag{min-width:34px;padding:1px 6px;font-size:10px;font-weight:700;letter-spacing:.08em;background:rgba(255,255,255,.08);opacity:.6}
.debug-panel .tag.on{background:rgba(243,230,207,.85);color:#1e1828;opacity:1}
.debug-panel select{width:100%;margin:2px 0;padding:2px 20px 2px 6px;appearance:none;
  background:rgba(255,255,255,.08) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='8' height='5'%3E%3Cpath d='M0 0h8L4 5z' fill='%23f3e6cf'/%3E%3C/svg%3E") no-repeat right 6px center}
.debug-panel select option{background:#2a2236;color:#f3e6cf}
.debug-panel .val{min-width:36px;text-align:right;opacity:.8;font-variant-numeric:tabular-nums}
.debug-panel input[type=range]{flex:1;max-width:100px;height:4px;appearance:none;background:rgba(255,255,255,.15);cursor:pointer}
.debug-panel input[type=range]::-webkit-slider-thumb{appearance:none;width:8px;height:14px;background:#f3e6cf}
.debug-panel input[type=range]::-moz-range-thumb{width:8px;height:14px;border:0;border-radius:0;background:#f3e6cf}
.debug-panel .btns{display:flex;gap:4px;margin:4px 0}
.debug-panel .btn{flex:1;padding:3px 4px;font-size:11px;background:rgba(255,255,255,.12)}
.debug-panel .btn:hover{background:rgba(243,230,207,.3)}
.debug-panel .hint{font-size:10px;opacity:.6;margin:2px 0}
`;

export class DebugPanel {
  private root: HTMLDivElement;
  private tagRefresh: (() => void)[] = [];
  private valueRefresh: (() => void)[] = [];

  constructor(director: ArtDirector, hooks: DebugHooks) {
    if (!document.getElementById('debug-panel-style')) {
      const style = document.createElement('style');
      style.id = 'debug-panel-style';
      style.textContent = STYLE;
      document.head.appendChild(style);
    }
    const root = (this.root = el('div', 'debug-panel'));
    root.hidden = true;
    const title = el('h1', '', 'Debug');
    title.append(el('kbd', '', 'H'));
    root.append(title);

    // Tools.
    root.append(el('h2', '', 'Tools'));
    const toggle = (name: string, key: string | null, t: Toggle) => {
      const row = el('div', 'row');
      const label = el('span', '', name);
      if (key) label.append(el('kbd', '', key));
      const tag = el('button', 'tag');
      const refresh = () => {
        const on = t.get();
        tag.classList.toggle('on', on);
        tag.textContent = on ? 'ON' : 'OFF';
      };
      tag.addEventListener('click', () => {
        t.set(!t.get());
        refresh();
        tag.blur();
      });
      this.tagRefresh.push(refresh);
      refresh();
      row.append(label, tag);
      root.append(row);
    };
    toggle('Free fly', '`', hooks.freeFly);
    toggle('Stats overlay', 'F3', hooks.stats);
    toggle('Minimap in scenes', null, hooks.minimap);
    toggle('Collider lines', null, hooks.colliders);

    // Time of day.
    root.append(el('h2', '', 'Time of day'));
    const state = { blendSeconds: 3 };
    const select = el('select', '');
    for (const name of director.names) {
      const o = el('option', '', name.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_]/g, ' ').replace(/^./, (c) => c.toUpperCase()));
      o.value = name;
      select.append(o);
    }
    select.value = director.currentName;
    select.addEventListener('change', () => {
      director.apply(select.value, state.blendSeconds);
      select.blur();
    });
    director.onPresetChanged((n) => (select.value = n));
    root.append(select);
    root.append(slider('Blend', { obj: state, key: 'blendSeconds', min: 0, max: 20, step: 0.5, show: (v) => `${v} s` }, () => {}));

    // Settings.
    root.append(el('h2', '', 'Settings'));
    for (const s of SETTINGS) {
      const row = slider(s.name, s, () => hooks.syncConfig());
      // Other UI changes these too (the pause menu's Graphics sets the render scale).
      this.valueRefresh.push(() => {
        const input = row.querySelector('input')!;
        if (document.activeElement === input) return;
        input.value = String(Number(s.obj[s.key]));
        row.querySelector('.val')!.textContent = s.show(Number(s.obj[s.key]));
      });
      root.append(row);
    }

    if (hooks.fire) this.buildFire(root, hooks.fire);
    if (hooks.engine) this.buildEngine(root, hooks.engine);

    document.body.appendChild(root);
  }

  get visible(): boolean {
    return !this.root.hidden;
  }

  toggle(): void {
    this.root.hidden = !this.root.hidden;
    if (!this.root.hidden) this.refresh();
  }

  /** Refresh displayed values. */
  refresh(): void {
    this.refreshTools();
    this.valueRefresh.forEach((f) => f());
  }

  private buildFire(root: HTMLElement, fire: FireHooks): void {
    root.append(el('h2', '', 'Fire'));
    const select = el('select', '');
    const none = el('option', '', 'No fire');
    none.value = '';
    select.append(none);
    for (const s of fire.scenes) {
      const o = el('option', '', s.name);
      o.value = s.id;
      select.append(o);
    }
    select.value = fire.current() ?? '';
    select.addEventListener('change', () => {
      fire.load(select.value || null);
      select.blur();
    });
    root.append(select);
    const btns = el('div', 'btns');
    const button = (label: string, key: string, fn: () => void) => {
      const b = el('button', 'btn', label);
      b.append(el('kbd', '', key));
      b.addEventListener('click', () => {
        fn();
        b.blur();
      });
      btns.append(b);
    };
    button('Spot fire', 'I', () => fire.spotAhead());
    button('Put out', 'F', () => fire.putOutAhead());
    root.append(btns);
    // A stage or sequence may change the scene.
    this.valueRefresh.push(() => {
      if (document.activeElement !== select) select.value = fire.current() ?? '';
    });
  }

  private buildEngine(root: HTMLElement, engine: EngineHooks): void {
    root.append(el('h2', '', 'Engine'));
    const select = el('select', '');
    const option = (value: string, label: string) => {
      const o = el('option', '', label);
      o.value = value;
      select.append(o);
      return o;
    };
    option('', 'No engine');
    for (const s of engine.spots) option(s.id, s.name);
    // Shown (not pickable) while the engine stands where it was put by hand.
    const hand = option('@hand', 'Placed location');
    hand.disabled = true;
    const sync = () => {
      if (document.activeElement !== select) select.value = engine.current() ?? '';
    };
    sync();
    select.addEventListener('change', () => {
      engine.place(select.value || null);
      select.blur();
    });
    root.append(select);
    const btns = el('div', 'btns');
    const b = el('button', 'btn', 'Place here');
    b.append(el('kbd', '', 'G'));
    b.addEventListener('click', () => {
      engine.placeAhead();
      sync();
      b.blur();
    });
    btns.append(b);
    root.append(btns);
    // G moves it too.
    this.valueRefresh.push(sync);
  }

  /** Re-read the tool toggles (changed by keyboard shortcuts). */
  refreshTools(): void {
    this.tagRefresh.forEach((f) => f());
  }

}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function slider(name: string, s: Omit<Setting, 'name'>, onChange: () => void): HTMLDivElement {
  const row = el('div', 'row');
  const input = el('input');
  input.type = 'range';
  input.min = String(s.min);
  input.max = String(s.max);
  input.step = String(s.step);
  input.value = String(Number(s.obj[s.key]));
  const val = el('span', 'val', s.show(Number(s.obj[s.key])));
  input.addEventListener('input', () => {
    s.obj[s.key] = Number(input.value);
    val.textContent = s.show(Number(s.obj[s.key]));
    onChange();
  });
  input.addEventListener('change', () => input.blur());
  row.append(el('span', '', name), input, val);
  return row;
}
