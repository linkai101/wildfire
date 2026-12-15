/**
 * The main menu and the pause menu, one layout: a column on the left (the
 * game's name, then what to do, each item on the accent tag the radio's
 * answers use when picked or hovered; the tag's shape is always there, so it
 * does not flicker as its colour fades) and a panel beside it for the chapters
 * or the settings. Either pauses the game: opening pushes the `menu` input
 * context; closing pops it (always balanced).
 *  - Main (on load): the world behind, from a fixed view (Game puts the camera),
 *    no scene playing yet. Continue (Begin, with no progress) plays the scene
 *    the campaign is at; Chapters lists every scene to play; Free roam;
 *    Settings.
 *  - Pause (Esc, or losing the pointer): the view blurred behind, the scene
 *    being played named under "Paused"; Resume, Chapters, Free roam,
 *    Settings, Main menu.
 * Whatever plays (or Resume) is a click, which captures the mouse. Esc closes
 * an open panel. Settings (graphics, src/core/quality.ts; volume; mouse
 * sensitivity) persist in localStorage; `applySavedSettings` puts them in the
 * config before the world is built.
 */
import { config } from '../config';
import { applyQuality, matchesQuality, resolveQuality, type QualityLevel } from '../core/quality';
import type { Input } from '../core/Input';
import type { ContextToken } from '../core/InputContexts';

const KEY = 'wildfire.settings.v1';

interface Settings {
  volume: number;
  sensitivity: number;
  /** A graphics level id (older saves have a renderScale instead). */
  quality: string;
}

/** The graphics level in use (set by applySavedSettings and the menu), and the player's own (saved; differs under ?quality=). */
let currentQuality: QualityLevel | null = null;
let savedQuality: string = config.graphicsDefault;

function readSettings(): Partial<Settings> & { renderScale?: unknown } {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as unknown;
    return s && typeof s === 'object' ? s : {};
  } catch {
    return {}; // ignore corrupt settings
  }
}

/**
 * Put the saved settings in the config: volume, sensitivity and the graphics
 * level (`quality`, from ?quality=, overrides the saved one without saving it).
 * Call before the stage is built, so the world is built once, at that level.
 */
export function applySavedSettings(qualityParam: string | null): void {
  const s = readSettings();
  if (typeof s.volume === 'number') config.audio.master = s.volume;
  if (typeof s.sensitivity === 'number') config.look.sensitivity = s.sensitivity;
  savedQuality = resolveQuality(config.graphicsQuality, config.graphicsDefault, s).id;
  currentQuality = resolveQuality(config.graphicsQuality, config.graphicsDefault, s, qualityParam);
  applyQuality(config, currentQuality.settings);
}

/** The controls the settings list: [keys, what they do]. */
const CONTROLS: [string[], string][] = [
  [['W', 'A', 'S', 'D'], 'Walk'],
  [['Shift'], 'Hurry'],
  [['Esc'], 'Pause'],
];

/** A scene in the menu's list. */
export interface MenuScene {
  id: string;
  title: string;
  /** Its chapter number, or null (a prologue, an extra). */
  chapter: number | null;
  /** Over its title: "Chapter One", "Extra", or null. */
  label: string | null;
  /** Outside the story: listed after it, set a little apart. */
  extra: boolean;
  done: boolean;
  /** Being played now. */
  playing: boolean;
}

/** What the main menu's Continue plays: a scene id, its title and chapter, and whether it is the very start. */
export interface MenuContinue {
  id: string;
  title: string;
  chapter: number | null;
  label: string | null;
  extra: boolean;
  /** Nothing played yet: it reads "Begin". */
  fresh: boolean;
}

export type MenuMode = 'main' | 'pause';
type Panel = 'chapters' | 'settings' | null;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const kbd = (k: string) => `<kbd>${esc(k)}</kbd>`;

export class Menu {
  private root: HTMLDivElement;
  private quality: HTMLSelectElement;
  private custom: HTMLOptionElement;
  private nav: HTMLDivElement;
  private chapters: HTMLOListElement;
  private now: HTMLDivElement;
  private state: MenuMode | null = null;
  private panel: Panel = null;
  private token: ContextToken | null = null;
  private list: MenuScene[] = [];
  private freeRoam = false;
  private cont: MenuContinue | null = null;
  onResume: () => void = () => {};
  onVolume: (v: number) => void = () => {};
  /** The graphics level changed (its values are already in the config). */
  onQuality: () => void = () => {};
  /** The menu is opening, or going from pause to main (refresh what it lists). */
  onOpen: () => void = () => {};
  /** A scene was picked (null: free roam). The menu has closed. */
  onScene: (id: string | null) => void = () => {};
  /** Main menu, from the pause menu: stop the scene and put the world back as the main menu shows it. */
  onMainMenu: () => void = () => {};

  constructor(private input: Input) {
    const f = config.menu.fade;
    this.root = document.createElement('div');
    this.root.className = 'wf-menu';
    this.root.innerHTML = `
      <style>
        .wf-menu{position:fixed;inset:0;z-index:30;display:none;font-family:var(--font);color:#f6e7cf;letter-spacing:.02em;user-select:none}
        .wf-menu.main,.wf-menu.pause{display:block}
        .wf-menu .scrim{position:absolute;inset:0;pointer-events:none}
        .wf-menu.main .scrim{background:linear-gradient(90deg,rgba(20,14,26,.88) 0,rgba(20,14,26,.66) 24%,rgba(20,14,26,.18) 48%,rgba(20,14,26,0) 64%),
          linear-gradient(0deg,rgba(20,14,26,.55),rgba(20,14,26,0) 32%)}
        .wf-menu.pause .scrim{background:linear-gradient(90deg,rgba(20,14,26,.86) 0,rgba(20,14,26,.6) 30%,rgba(20,14,26,.38) 70%);
          backdrop-filter:blur(7px) saturate(.85);-webkit-backdrop-filter:blur(7px) saturate(.85)}
        .wf-menu .side{position:absolute;left:clamp(32px,7vw,120px);top:0;bottom:0;width:380px;display:flex;flex-direction:column;justify-content:center}
        .wf-menu .eyebrow{font-size:19px;font-weight:700;letter-spacing:.32em;text-transform:uppercase;color:#f2b46f;min-height:14px}
        .wf-menu .word{font-weight:700;font-size:88px;line-height:1;letter-spacing:.04em;color:#ffe3b8;margin:10px 0 0;text-shadow:0 2px 24px rgba(20,14,26,.5)}
        .wf-menu.pause .word{font-size:56px}
        .wf-menu .now{font-size:19px;opacity:.8;min-height:20px;margin:16px 0 0}
        .wf-menu .now:empty{display:none}
        .wf-menu.main .now{display:none}
        .wf-menu .nav{display:flex;flex-direction:column;align-items:flex-start;gap:2px;margin-top:22px}
        .wf-menu .nav button{font:inherit;font-size:28px;letter-spacing:.02em;color:#f6e7cf;background:transparent;border:0;cursor:pointer;text-align:left;
          padding:7px 40px 8px 14px;margin-left:-14px;display:flex;flex-direction:column;gap:2px;border-radius:0;
          clip-path:polygon(0 0,calc(100% - 16px) 0,100% 50%,calc(100% - 16px) 100%,0 100%);
          transition:background-color .15s ease,color .15s ease;opacity:0;animation:wf-in .5s ease forwards}
        .wf-menu .nav button small{font-size:16px;letter-spacing:.04em;opacity:.7}
        .wf-menu .nav button:hover,.wf-menu .nav button:focus-visible,.wf-menu .nav button.on{background:#f2b46f;color:#2a1d24;outline:none}
        .wf-menu .nav button[hidden]{display:none}
        .wf-menu .nav .sep{height:14px}
        .wf-menu .foot{position:absolute;bottom:28px;font-size:19px;font-weight:400;letter-spacing:.16em;text-transform:uppercase;opacity:.55}
        .wf-menu .panel{position:absolute;left:calc(clamp(32px,7vw,120px) + 420px);top:50%;width:min(520px,calc(100vw - clamp(32px,7vw,120px) - 480px));
          max-height:76vh;overflow:auto;transform:translateY(-50%);padding:26px 30px 28px;box-sizing:border-box;
          background:rgba(30,22,38,.72);border:1px solid rgba(246,231,207,.1);border-radius:4px;
          backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);box-shadow:0 18px 60px rgba(10,6,14,.45);
          opacity:0;visibility:hidden;transition:opacity ${f}s ease,transform ${f}s ease,visibility 0s linear ${f}s}
        .wf-menu .panel.on{opacity:1;visibility:visible;transform:translateY(-50%) translateX(0);transition:opacity ${f}s ease,transform ${f}s ease,visibility 0s}
        .wf-menu .panel:not(.on){transform:translateY(-50%) translateX(-10px)}
        .wf-menu h2{font-size:19px;font-weight:700;letter-spacing:.24em;text-transform:uppercase;color:#f2b46f;margin:0 0 16px}
        .wf-menu h2.next{margin-top:26px}
        .wf-menu .chapters{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px}
        .wf-menu .chapters button{font:inherit;width:100%;display:grid;grid-template-columns:44px 1fr auto;align-items:center;gap:12px;text-align:left;
          color:#f6e7cf;background:rgba(246,231,207,.06);border:0;border-radius:3px;padding:11px 14px;cursor:pointer;transition:background-color .15s ease}
        .wf-menu .chapters button:hover,.wf-menu .chapters button:focus-visible{background:rgba(242,180,111,.2);outline:none}
        .wf-menu .chapters button.playing{box-shadow:inset 3px 0 0 #f2b46f}
        .wf-menu .chapters .num{font-size:28px;font-weight:700;color:#f2b46f;opacity:.9;text-align:center}
        .wf-menu .chapters .t{display:flex;flex-direction:column;gap:1px}
        .wf-menu .chapters .t b{font-size:21px;font-weight:600}
        .wf-menu .chapters .t span{font-size:18px;font-weight:400;letter-spacing:.18em;text-transform:uppercase;opacity:.55}
        .wf-menu .chapters .mark{font-size:18px;font-weight:400;letter-spacing:.14em;text-transform:uppercase;opacity:.75}
        .wf-menu .chapters .mark.done{color:#b9dcb0}
        .wf-menu .chapters .mark.playing{color:#f2b46f}
        .wf-menu .chapters li.extras{margin-top:8px;padding-top:12px;border-top:1px solid rgba(246,231,207,.12)}
        .wf-menu .controls{display:grid;grid-template-columns:max-content 1fr;gap:9px 16px;align-items:center;font-size:18px}
        .wf-menu .keys{display:inline-flex;gap:4px}
        .wf-menu kbd{font:inherit;font-size:15px;font-weight:700;color:#2a1d24;background:#f2b46f;border-radius:2px;
          box-sizing:border-box;min-width:22px;height:22px;padding:0 6px;display:inline-flex;align-items:center;justify-content:center;line-height:1}
        .wf-menu label{display:flex;justify-content:space-between;align-items:center;gap:18px;margin:12px 0;font-size:19px}
        .wf-menu input[type=range]{width:170px;accent-color:#f2a65a}
        .wf-menu select{font:inherit;font-size:18px;color:#2a1d24;background:#f6e7cf;border:0;border-radius:2px;padding:5px 8px;min-width:170px;cursor:pointer}
        .wf-menu .back{display:none}
        @keyframes wf-in{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
        @media (max-width:900px){.wf-menu .panel{left:auto;right:24px;width:min(440px,calc(100vw - 48px))}}
      </style>
      <div class="scrim"></div>
      <div class="side">
        <div class="eyebrow"></div>
        <h1 class="word">Wildfire</h1>
        <div class="now"></div>
        <div class="nav"></div>
      </div>
      <section class="panel" data-panel="chapters"><h2>Chapters</h2><ol class="chapters"></ol></section>
      <section class="panel" data-panel="settings">
        <h2>Settings</h2>
        <label>Graphics <select data-quality>${config.graphicsQuality.map((q) => `<option value="${q.id}">${q.name}</option>`).join('')}</select></label>
        <label>Mouse sensitivity <input data-k="sensitivity" type="range" min="0.0006" max="0.006" step="0.0001"></label>
        ${config.audio.enabled ? '<label>Volume <input data-k="volume" type="range" min="0" max="1" step="0.01"></label>' : ''}
        <h2 class="next">Controls</h2>
        <div class="controls">${CONTROLS.map(([keys, what]) => `<span class="keys">${keys.map(kbd).join('')}</span><span>${what}</span>`).join('')}</div>
      </section>`;
    document.body.appendChild(this.root);
    this.nav = this.root.querySelector('.nav')!;
    this.chapters = this.root.querySelector('.chapters')!;
    this.now = this.root.querySelector('.now')!;
    this.quality = this.root.querySelector<HTMLSelectElement>('select[data-quality]')!;
    // Shown (not pickable) once the debug panel moves a value off the level.
    this.custom = document.createElement('option');
    this.custom.value = 'custom';
    this.custom.disabled = true;
    this.quality.append(this.custom);
    this.refresh();
    this.quality.addEventListener('change', () => {
      const level = config.graphicsQuality.find((q) => q.id === this.quality.value);
      if (!level) return;
      currentQuality = level;
      savedQuality = level.id;
      applyQuality(config, level.settings);
      this.save();
      this.refresh();
      this.onQuality();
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
    // A click on the bare view closes an open panel.
    this.root.addEventListener('click', (e) => {
      if (e.target === this.root || (e.target as HTMLElement).classList.contains('scrim')) this.setPanel(null);
    });
    window.addEventListener('keydown', (e) => {
      if (this.state && e.key === 'Escape' && this.panel) this.setPanel(null);
    });
  }

  /**
   * What the menu lists: the scenes (and whether free roam is playing), and what the main menu's Continue plays
   * (null: nothing left, it does not show).
   */
  setScenes(list: MenuScene[], freeRoam: boolean, cont: MenuContinue | null): void {
    this.list = list;
    this.freeRoam = freeRoam;
    this.cont = cont;
    this.render();
  }

  /** Re-read the settings shown (the debug panel can change the render scale). */
  refresh(): void {
    const level = currentQuality && matchesQuality(config, currentQuality.settings) ? currentQuality : null;
    this.custom.hidden = !!level;
    this.custom.textContent = `Custom (${Math.round(config.render.renderScale * 100)}%)`;
    this.quality.value = level ? level.id : 'custom';
  }

  get isOpen(): boolean {
    return this.state !== null;
  }

  /** The menu showing, or null. */
  get mode(): MenuMode | null {
    return this.state;
  }

  open(mode: MenuMode): void {
    if (this.state) return;
    this.token = this.input.contexts.push('menu');
    this.input.flush();
    this.input.exitPointerLock();
    this.refresh();
    this.show(mode);
  }

  /** Play, capturing the mouse (call from a click: browsers lock the pointer only then). */
  close(): void {
    if (!this.state) return;
    if (this.token) this.input.contexts.pop(this.token);
    this.token = null;
    this.state = null;
    this.panel = null;
    this.root.className = 'wf-menu';
    this.input.flush();
    this.input.requestPointerLock();
    this.onResume();
  }

  private show(mode: MenuMode): void {
    this.state = mode;
    this.panel = null;
    this.onOpen();
    this.root.className = `wf-menu ${mode}`;
    this.render();
  }

  /** Open a panel (the one open already: close it), or close it (null). */
  private setPanel(p: Panel): void {
    this.panel = this.panel === p ? null : p;
    this.showPanel();
  }

  private showPanel(): void {
    for (const el of this.root.querySelectorAll<HTMLElement>('.panel')) el.classList.toggle('on', el.dataset.panel === this.panel);
    for (const b of this.nav.querySelectorAll<HTMLElement>('button')) b.classList.toggle('on', !!this.panel && b.dataset.nav === this.panel);
  }

  /** The column and the chapter list, for the mode and what is listed. */
  private render(): void {
    if (!this.state) return;
    const pause = this.state === 'pause';
    const playing = this.list.find((s) => s.playing);
    this.root.querySelector('.eyebrow')!.textContent = pause ? 'Paused' : '';
    this.now.textContent = pause ? (playing ? named(playing) : this.freeRoam ? 'Free roam' : '') : '';
    const c = this.cont;
    const items: [string, string, string?][] = pause
      ? [['resume', 'Resume'], ['chapters', 'Chapters'], ['free', 'Free roam'], ['settings', 'Settings'], ['sep', ''], ['main', 'Main menu']]
      : [
          ...(c ? ([['play', c.fresh ? 'Begin' : 'Continue', named(c)]] as [string, string, string][]) : []),
          ['chapters', 'Chapters'],
          ['free', 'Free roam'],
          ['settings', 'Settings'],
        ];
    this.nav.innerHTML = '';
    items.forEach(([id, label, sub], n) => {
      if (id === 'sep') {
        this.nav.append(Object.assign(document.createElement('div'), { className: 'sep' }));
        return;
      }
      const b = document.createElement('button');
      b.dataset.nav = id;
      if (id === 'play' || id === 'resume') b.dataset.play = '';
      b.style.animationDelay = `${0.05 + n * 0.05}s`;
      b.innerHTML = `<span>${esc(label)}</span>${sub ? `<small>${esc(sub)}</small>` : ''}`;
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        this.pick(id);
      });
      this.nav.append(b);
    });
    this.chapters.innerHTML = '';
    this.list.forEach((s, i) => {
      const li = document.createElement('li');
      // The extras, after the story, set apart by a rule.
      if (s.extra && i > 0 && !this.list[i - 1].extra) li.className = 'extras';
      const b = document.createElement('button');
      if (s.playing) b.className = 'playing';
      const num = s.chapter === null ? '—' : String(s.chapter).padStart(2, '0');
      const mark = s.playing ? 'playing' : s.done ? 'done' : '';
      b.innerHTML = `<span class="num">${num}</span><span class="t"><b>${esc(s.title)}</b>${s.label === null ? '' : `<span>${esc(s.label)}</span>`}</span>` +
        `<span class="mark ${mark}">${mark === 'playing' ? 'Playing' : mark === 'done' ? 'Done' : ''}</span>`;
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        this.close();
        this.onScene(s.id);
      });
      li.append(b);
      this.chapters.append(li);
    });
    this.showPanel();
  }

  private pick(id: string): void {
    if (id === 'chapters' || id === 'settings') return this.setPanel(id);
    if (id === 'resume') return this.close();
    if (id === 'play' && this.cont) {
      const next = this.cont.id;
      this.close();
      return this.onScene(next);
    }
    if (id === 'free') {
      this.close();
      return this.onScene(null);
    }
    if (id === 'main') {
      this.onMainMenu();
      this.show('main');
    }
  }

  private settings(): Settings {
    return { volume: config.audio.master, sensitivity: config.look.sensitivity, quality: savedQuality };
  }

  private save(): void {
    localStorage.setItem(KEY, JSON.stringify(this.settings()));
  }
}

/** "Chapter One · Orientation", or the title alone. */
const named = (s: { title: string; label: string | null }) => [s.label, s.title].filter(Boolean).join(' · ');
