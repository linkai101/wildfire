/**
 * Title / pause menu (no HUD otherwise): the map picker, resume, volume,
 * mouse sensitivity, invert-Y, head-bob. Settings persist in localStorage.
 * Opening pushes the `menu` input context; closing pops it (always balanced).
 * Picking another map calls `onMap` (the game reloads on it).
 */
import { config } from '../config';
import type { Input } from '../core/Input';
import type { ContextToken } from '../core/InputContexts';
import type { WorldMapEntry } from '../world/worldDef';

const KEY = 'wildfire.settings.v1';

interface Settings {
  volume: number;
  sensitivity: number;
  invertY: boolean;
  headBob: boolean;
}

export class PauseMenu {
  private root: HTMLDivElement;
  private title: HTMLHeadingElement;
  private button: HTMLButtonElement;
  private token: ContextToken | null = null;
  onResume: () => void = () => {};
  onVolume: (v: number) => void = () => {};
  onMap: (id: string) => void = () => {};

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
          background:radial-gradient(ellipse at center,rgba(40,28,46,.35),rgba(20,14,26,.72));
          font-family:var(--font);color:#f6e7cf;letter-spacing:.02em}
        .pause-menu .card{min-width:300px;padding:28px 34px;text-align:left}
        .pause-menu h1{font-weight:700;font-size:30px;margin:0 0 6px;color:#ffd9a3}
        .pause-menu p.hint{margin:0 0 22px;font-size:13px;opacity:.75}
        .pause-menu label{display:flex;justify-content:space-between;align-items:center;gap:18px;margin:10px 0;font-size:14px}
        .pause-menu input[type=range]{width:150px;accent-color:#f2a65a}
        .pause-menu input[type=checkbox]{accent-color:#f2a65a;width:16px;height:16px}
        .pause-menu select{font:inherit;font-size:14px;color:#2a1d24;background:#f6e7cf;border:0;border-radius:2px;padding:4px 8px;min-width:150px}
        .pause-menu button{margin-top:22px;font:inherit;font-size:16px;color:#2a1d24;background:#f2b46f;border:0;
          padding:9px 26px;border-radius:2px;cursor:pointer}
        .pause-menu button:hover{background:#ffc98a}
      </style>
      <div class="card">
        <h1>Wildfire</h1>
        <p class="hint">WASD to walk · Shift to sprint · Esc to pause</p>
        ${maps.length > 1 ? `<label>Map <select data-map>${maps.map((m) => `<option value="${m.id}">${m.name}</option>`).join('')}</select></label>` : ''}
        ${config.audio.enabled ? '<label>Volume <input data-k="volume" type="range" min="0" max="1" step="0.01"></label>' : ''}
        <label>Mouse sensitivity <input data-k="sensitivity" type="range" min="0.0006" max="0.006" step="0.0001"></label>
        <label>Invert Y <input data-k="invertY" type="checkbox"></label>
        <label>Head bob <input data-k="headBob" type="checkbox"></label>
        <button>Begin</button>
      </div>`;
    document.body.appendChild(this.root);
    this.title = this.root.querySelector('h1')!;
    this.button = this.root.querySelector('button')!;
    this.button.addEventListener('click', () => this.close());
    const pick = this.root.querySelector<HTMLSelectElement>('select[data-map]');
    if (pick) {
      pick.value = currentMap;
      pick.addEventListener('change', () => this.onMap(pick.value));
    }
    this.root.querySelectorAll<HTMLInputElement>('input').forEach((el) => {
      const k = el.dataset.k as keyof Settings;
      const s = this.settings();
      if (el.type === 'checkbox') el.checked = Boolean(s[k]);
      else el.value = String(s[k]);
      el.addEventListener('input', () => {
        if (k === 'volume') this.onVolume(Number(el.value));
        if (k === 'sensitivity') config.look.sensitivity = Number(el.value);
        if (k === 'invertY') config.look.invertY = el.checked;
        if (k === 'headBob') config.feel.headBob = el.checked;
        this.save();
      });
    });
  }

  get isOpen(): boolean {
    return this.token !== null;
  }

  open(mode: 'title' | 'pause'): void {
    if (this.token) return;
    this.title.textContent = mode === 'title' ? 'Wildfire' : 'Paused';
    this.button.textContent = mode === 'title' ? 'Begin' : 'Resume';
    this.root.style.display = 'flex';
    this.token = this.input.contexts.push('menu');
    this.input.flush();
    this.input.exitPointerLock();
  }

  close(): void {
    if (!this.token) return;
    this.input.contexts.pop(this.token);
    this.token = null;
    this.root.style.display = 'none';
    this.input.flush();
    this.input.requestPointerLock();
    this.onResume();
  }

  private settings(): Settings {
    return { volume: config.audio.master, sensitivity: config.look.sensitivity, invertY: config.look.invertY, headBob: config.feel.headBob };
  }

  private load(): void {
    try {
      const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Settings> | null;
      if (!s) return;
      if (typeof s.volume === 'number') config.audio.master = s.volume;
      if (typeof s.sensitivity === 'number') config.look.sensitivity = s.sensitivity;
      if (typeof s.invertY === 'boolean') config.look.invertY = s.invertY;
      if (typeof s.headBob === 'boolean') config.feel.headBob = s.headBob;
    } catch {
      /* ignore corrupt settings */
    }
  }

  private save(): void {
    localStorage.setItem(KEY, JSON.stringify(this.settings()));
  }
}
