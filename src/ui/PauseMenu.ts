/**
 * Title and pause menu (no HUD otherwise). Either pauses the game: opening
 * pushes the `menu` input context; closing pops it (always balanced).
 *  - Title: the game's name in the middle of the view and "Click to begin".
 *    A click captures the mouse and plays.
 *  - Pause (Esc, or losing the pointer): a card with the basic controls, the
 *    map picker, graphics quality (render scale), volume and mouse sensitivity,
 *    and Resume, which captures the mouse and plays.
 * Settings persist in localStorage. Picking another map calls `onMap` (the
 * game reloads on it).
 */
import { config } from '../config';
import type { Input } from '../core/Input';
import type { ContextToken } from '../core/InputContexts';
import type { WorldMapEntry } from '../world/worldDef';

const KEY = 'wildfire.settings.v1';

interface Settings {
  volume: number;
  sensitivity: number;
  renderScale: number;
}

/** The controls the card lists: [keys, what they do]. */
const CONTROLS: [string[], string][] = [
  [['W', 'A', 'S', 'D'], 'Walk'],
  [['Shift'], 'Hurry'],
  [['Space'], 'Jump'],
];


type State = 'closed' | 'title' | 'pause';

export class PauseMenu {
  private root: HTMLDivElement;
  private prompt: HTMLParagraphElement;
  private quality: HTMLSelectElement;
  private custom: HTMLOptionElement;
  private state: State = 'closed';
  private token: ContextToken | null = null;
  onResume: () => void = () => {};
  onVolume: (v: number) => void = () => {};
  onMap: (id: string) => void = () => {};
  /** The render scale changed (config.render.renderScale is already set). */
  onRenderScale: () => void = () => {};

  constructor(
    private input: Input,
    maps: WorldMapEntry[],
    currentMap: string,
  ) {
    this.load();
    this.root = document.createElement('div');
    this.root.className = 'pause-menu';
    this.root.innerHTML = `
      <style>
        .pause-menu{position:fixed;inset:0;display:none;align-items:center;justify-content:center;z-index:30;
          font-family:var(--font);color:#f6e7cf;letter-spacing:.02em}
        .pause-menu.pause{display:flex;background:radial-gradient(ellipse at center,rgba(40,28,46,.35),rgba(20,14,26,.72))}
        .pause-menu.title{display:flex;flex-direction:column;cursor:pointer;
          background:radial-gradient(ellipse at center,rgba(20,14,26,.38),rgba(20,14,26,.08) 70%)}
        .pause-menu .card{display:none;min-width:300px;padding:28px 34px;text-align:left}
        .pause-menu.pause .card{display:block}
        .pause-menu h1{font-weight:700;font-size:30px;margin:0 0 18px;color:#ffd9a3}
        .pause-menu .controls{display:grid;grid-template-columns:max-content 1fr;gap:9px 12px;align-items:center;margin:0 0 22px;font-size:14px}
        .pause-menu .keys{display:inline-flex;gap:4px}
        .pause-menu kbd{font:inherit;font-weight:700;color:#2a1d24;background:#f2b46f;border-radius:2px;
          box-sizing:border-box;min-width:21px;height:21px;padding:0 5px;display:inline-flex;align-items:center;justify-content:center;line-height:1}
        .pause-menu label{display:flex;justify-content:space-between;align-items:center;gap:18px;margin:10px 0;font-size:14px}
        .pause-menu input[type=range]{width:150px;accent-color:#f2a65a}
        .pause-menu select{font:inherit;font-size:14px;color:#2a1d24;background:#f6e7cf;border:0;border-radius:2px;padding:4px 8px;min-width:150px}
        .pause-menu button{margin-top:22px;font:inherit;font-size:16px;color:#2a1d24;background:#f2b46f;border:0;
          padding:9px 26px;border-radius:2px;cursor:pointer}
        .pause-menu button:hover{background:#ffc98a}
        .pause-menu .big{display:none;font-weight:700;font-size:64px;margin:0 0 14px;color:#ffe3b8;text-shadow:0 2px 18px rgba(20,14,26,.55)}
        .pause-menu.title .big{display:block}
        .pause-menu .prompt{display:none;margin:0;font-size:18px;text-shadow:0 1px 8px rgba(20,14,26,.9);animation:wf-breathe 2.4s ease-in-out infinite}
        .pause-menu.title .prompt{display:block}
        @keyframes wf-breathe{50%{opacity:.55}}
      </style>
      <h1 class="big">Wildfire</h1>
      <p class="prompt"></p>
      <div class="card">
        <h1>Paused</h1>
        <div class="controls">${CONTROLS.map(([keys, what]) => `<span class="keys">${keys.map((k) => `<kbd>${k}</kbd>`).join('')}</span><span>${what}</span>`).join('')}</div>
        ${maps.length > 1 ? `<label>Map <select data-map>${maps.map((m) => `<option value="${m.id}">${m.name}</option>`).join('')}</select></label>` : ''}
        ${config.audio.enabled ? '<label>Volume <input data-k="volume" type="range" min="0" max="1" step="0.01"></label>' : ''}
        <label>Graphics <select data-quality>${config.graphicsQuality.map((q) => `<option value="${q.renderScale}">${q.name}</option>`).join('')}</select></label>
        <label>Mouse sensitivity <input data-k="sensitivity" type="range" min="0.0006" max="0.006" step="0.0001"></label>
        <button>Resume</button>
      </div>`;
    document.body.appendChild(this.root);
    this.prompt = this.root.querySelector('.prompt')!;
    this.root.querySelector('button')!.addEventListener('click', () => this.close());
    // On the title, a click anywhere plays.
    this.root.addEventListener('click', () => {
      if (this.state === 'title') this.close();
    });
    const pick = this.root.querySelector<HTMLSelectElement>('select[data-map]');
    if (pick) {
      pick.value = currentMap;
      pick.addEventListener('change', () => this.onMap(pick.value));
    }
    this.quality = this.root.querySelector<HTMLSelectElement>('select[data-quality]')!;
    // Shown (not pickable) while the render scale is none of the levels (set in the debug panel).
    this.custom = document.createElement('option');
    this.custom.value = 'custom';
    this.custom.disabled = true;
    this.quality.append(this.custom);
    this.refresh();
    this.quality.addEventListener('change', () => {
      config.render.renderScale = Number(this.quality.value);
      this.save();
      this.refresh();
      this.onRenderScale();
    });
    this.root.querySelectorAll<HTMLInputElement>('input').forEach((el) => {
      const k = el.dataset.k as keyof Settings;
      el.value = String(this.settings()[k]);
      el.addEventListener('input', () => {
        if (k === 'volume') this.onVolume(Number(el.value));
        if (k === 'sensitivity') config.look.sensitivity = Number(el.value);
        this.save();
      });
    });
  }

  /** Re-read the settings shown (the debug panel can change the render scale). */
  refresh(): void {
    const scale = config.render.renderScale;
    const level = config.graphicsQuality.find((q) => q.renderScale === scale);
    this.custom.hidden = !!level;
    this.custom.textContent = `Custom (${Math.round(scale * 100)}%)`;
    this.quality.value = level ? String(level.renderScale) : 'custom';
  }

  get isOpen(): boolean {
    return this.state !== 'closed';
  }

  open(mode: 'title' | 'pause'): void {
    if (this.state !== 'closed') return;
    this.token = this.input.contexts.push('menu');
    this.input.flush();
    this.input.exitPointerLock();
    this.refresh();
    this.show(mode);
  }

  /** Play, capturing the mouse (call from a click: browsers lock the pointer only then). */
  close(): void {
    if (this.state === 'closed') return;
    if (this.token) this.input.contexts.pop(this.token);
    this.token = null;
    this.state = 'closed';
    this.root.className = 'pause-menu';
    this.input.flush();
    this.input.requestPointerLock();
    this.onResume();
  }

  private show(state: Exclude<State, 'closed'>): void {
    this.state = state;
    this.root.className = `pause-menu ${state}`;
    this.prompt.textContent = 'Click to begin';
  }

  private settings(): Settings {
    return { volume: config.audio.master, sensitivity: config.look.sensitivity, renderScale: config.render.renderScale };
  }

  private load(): void {
    try {
      const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Settings> | null;
      if (!s) return;
      if (typeof s.volume === 'number') config.audio.master = s.volume;
      if (typeof s.sensitivity === 'number') config.look.sensitivity = s.sensitivity;
      if (typeof s.renderScale === 'number' && config.graphicsQuality.some((q) => q.renderScale === s.renderScale)) config.render.renderScale = s.renderScale;
    } catch {
      /* ignore corrupt settings */
    }
  }

  private save(): void {
    localStorage.setItem(KEY, JSON.stringify(this.settings()));
  }
}
