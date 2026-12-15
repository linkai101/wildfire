/**
 * Runs the scene being played: builds its SceneContext from the game, steps
 * it, drives the radio (Space and the up and down arrows, the subtitles) and pages
 * (the same keys, src/ui/PageScreen.ts), hints
 * (where to go or look), a guided walk and view, cuts (fades), and keeps campaign progress (src/story/campaign.ts). Game owns one;
 * with no scene it is free roam. Switching scenes happens in place, through a
 * fade: the game is put back to a clean state, then the next scene begins.
 */
import { Vector3, type PerspectiveCamera, type Scene } from 'three';
import { config } from '../config';
import type { EventBus, GameEvents } from '../core/EventBus';
import type { Input } from '../core/Input';
import type { CameraRig } from '../player/CameraRig';
import type { PlayerController } from '../player/PlayerController';
import { Fader } from '../ui/Fader';
import { FreeHint } from '../ui/FreeHint';
import { HintPointer } from '../ui/HintPointer';
import { PageScreen } from '../ui/PageScreen';
import { Subtitles } from '../ui/Subtitles';
import { TitleCard } from '../ui/TitleCard';
import { resampleSpline, type HeightSampler } from '../world/HeightSampler';
import type { Level, LevelMarker } from '../world/levelTypes';
import { begin, chapterNumbers, complete, sceneLabel, loadSave, writeSave, type CampaignSave, type FlagValue } from './campaign';
import { PathTrack, type Vec2 } from './pathProgress';
import { FreeWatch } from './freeWatch';
import { HintMarker } from './HintMarker';
import { edgePointer, type SceneHint } from './hints';
import { RadioQueue } from './radio';
import { PageReader } from './pages';
import type { SceneContext, SceneDef, SceneMarker, SceneRun, SceneStart, WorldChange } from './scene';
import { sceneById, sceneOrder, scenes } from './scenes';
import { followOn } from './sceneFile';

/** The keys that pick an answer, and walk the rest of the time. */
const ARROWS = ['ArrowUp', 'ArrowDown'];

export interface DirectorDeps {
  level: Level;
  scene: Scene;
  camera: PerspectiveCamera;
  input: Input;
  player: PlayerController;
  rig: CameraRig;
  sampler: HeightSampler;
  events: EventBus<GameEvents>;
  /** Put the player at an arrival marker (feet its y above the ground, facing its rotation). */
  arriveAt(m: LevelMarker): void;
  /** Hold the player in a polygon (null: the barrier). */
  setBounds(polygon: Vec2[] | null): void;
  /** Change the world: time of day, fire, engine, locked interactions. */
  setWorld(change: WorldChange): void;
  /** The trigger whose instrument the player is at, or null. */
  using(): string | null;
  /** Where something to use that is not a level trigger is now (an engine part, a person: world x, y, z), or null. */
  target(id: string): [number, number, number] | null;
  /** At the wheel of the fire engine. */
  driving(): boolean;
  /** Where the fire engine stands, or null (not on the map). */
  engine(): { x: number; z: number } | null;
  /** A fire area now: its centre and whether it still burns; null if there is none. */
  fire(id: string): { x: number; z: number; burning: boolean } | null;
  /** Back to a clean state between scenes: out of the engine, hose stowed, bounds the barrier, away from any instrument. */
  reset(): void;
}

/** A fade: out, `atDark` while dark, in (real seconds). */
interface Fade {
  t: number;
  atDark: (() => void) | null;
}

export class SceneDirector {
  radio: RadioQueue;
  readonly pages = new PageReader(config.story.pages);
  /** The scene being played, or null (free roam). */
  def: SceneDef | null = null;
  save: CampaignSave;
  private run: SceneRun | null = null;
  private time = 0;
  private paths = new Map<string, PathTrack | null>();
  private markers: Map<string, LevelMarker>;
  private subtitles = new Subtitles();
  private pageScreen = new PageScreen();
  private card = new TitleCard();
  private hint: SceneHint | null = null;
  private marker3d: HintMarker;
  private pointer = new HintPointer();
  /** Seconds the hint's place has been out of view. */
  private outOfView = 0;
  private fader = new Fader(config.story.cut.color);
  private fade: Fade | null = null;
  private lookAt: [number, number, number] | null = null;
  private ctx: SceneContext;
  /** Played from the editor: no campaign progress. */
  private trial = false;
  /** Seconds the player is still held at the start of a scene, while its title shows. */
  private stillLeft = 0;
  private freeWatch = new FreeWatch(config.story.freeHint);
  private freeHint = new FreeHint();

  constructor(private deps: DirectorDeps) {
    this.save = loadSave(localStorage);
    this.radio = this.newRadio();
    this.pages.onChoice = (name, choice) => {
      if (this.def) this.flag(`${this.def.id}.${name}`, choice);
    };
    this.markers = new Map(deps.level.markers.map((m) => [m.id, m]));
    this.marker3d = new HintMarker(deps.scene);
    deps.events.on('interact', (e) => this.run?.onEvent?.({ kind: 'use', trigger: e.trigger }));
    deps.events.on('finder:reading', (e) => this.run?.onEvent?.({ kind: 'reading', ...e }));
    const self = this;
    const cam = deps.camera;
    this.ctx = {
      get time() {
        return self.time;
      },
      player: () => {
        const p = deps.player.curr;
        const f = cam.getWorldDirection(_v);
        return {
          x: p.x,
          z: p.z,
          y: p.y - config.player.height / 2 - 0.05,
          speed: deps.player.speed,
          eye: [cam.position.x, cam.position.y, cam.position.z],
          forward: [f.x, f.y, f.z],
          using: deps.using(),
          driving: deps.driving(),
        };
      },
      height: (x, z) => this.surface(x, z),
      path: (id) => this.path(id),
      marker: (id) => this.marker(id),
      trigger: (id) => {
        const t = deps.level.triggers.find((q) => q.id === id);
        if (t) return { x: t.position[0], y: t.position[1], z: t.position[2], yaw: 0 };
        // An engine part or a person (where it is now): its height above the ground there.
        const c = deps.target(id);
        return c ? { x: c[0], y: c[1] - this.surface(c[0], c[2]), z: c[2], yaw: 0 } : null;
      },
      get radio() {
        return self.radio;
      },
      pages: this.pages,
      engine: () => deps.engine(),
      fire: (id) => deps.fire(id),
      setBounds: (b) => deps.setBounds(b),
      walk: (g) => (deps.player.guide = g),
      look: (at) => {
        this.lookAt = at;
        if (!at) deps.rig.viewGuide = null;
      },
      place: (x, z, toward, up = 0) => {
        // The player's yaw: 0 looks along -Z.
        const yaw = toward ? Math.atan2(-(toward[0] - x), -(toward[1] - z)) : deps.player.yaw;
        deps.arriveAt({ id: '', kind: 'arrival', position: [x, up, z], rotationY: yaw });
      },
      setWorld: (change) => deps.setWorld(change),
      cut: (atDark) => this.startFade(atDark),
      get cutting() {
        return self.fade !== null;
      },
      hint: (h) => this.setHint(h),
      flag: (name, value) => this.flag(name, value),
      complete: () => this.complete(),
    };
  }

  /** The player is held still (no walking or looking about) at the start of a scene, while its title shows. */
  get still(): boolean {
    return this.stillLeft > 0;
  }

  /** A fade is running (a cut, or a switch between scenes). */
  get fading(): boolean {
    return this.fade !== null;
  }

  /**
   * Start a scene at once: the player at its first waypoint, its title on screen. From `start` (a later
   * waypoint), with no title. A `trial` (the editor's play) leaves campaign progress alone.
   */
  begin(def: SceneDef, start?: SceneStart, trial = false): void {
    this.def = def;
    this.trial = trial;
    this.time = 0;
    // An extra is outside the story: it is never where the campaign stands.
    if (!trial && def.kind !== 'extra') {
      this.save = begin(this.save, def.id);
      writeSave(localStorage, this.save);
    }
    this.run = def.create(this.ctx, start);
    // Opening on pages, they are the title.
    if ((!start?.waypoint || start.here) && this.pages.idle) {
      // Straight on from pages, the screen of them is still holding and fading out: the title and the radio wait for it.
      const p = config.story.pages;
      const lead = this.pageScreen.covering ? p.outHold + p.out : 0;
      this.card.play(def.title, lead, sceneLabel(def.kind, chapterNumbers(scenes).get(def.id) ?? null));
      // The radio waits while the title shows, and comes in as it fades.
      const c = config.story.titleCard;
      this.radio.hold(lead + c.delay + c.fadeIn + c.hold);
      // A moment to take in where we are: the player, and the scene's waypoints, wait.
      this.stillLeft = lead + config.story.grace.still;
    }
  }

  /**
   * Play another scene (or free roam, null) in place: fade out, put the game back to a clean state, begin, fade
   * in. `then` runs once it has begun, while still dark.
   */
  switchTo(def: SceneDef | null, start?: SceneStart, trial = false, then?: () => void): void {
    this.startFade(() => {
      this.stop();
      // Pages still on screen go with the dark, not slowly over the next scene.
      this.pageScreen.hideNow();
      this.deps.reset();
      if (def) this.begin(def, start, trial);
      then?.();
    }, true);
  }

  /** End the scene at once, with no fade, and put the game back to a clean state (the editor). */
  stopNow(): void {
    this.fade = null;
    this.fader.set(0);
    this.stop();
    this.pageScreen.hideNow();
    this.deps.reset();
  }

  /** The scene being played (for the editor: its waypoint). */
  get running(): SceneRun | null {
    return this.run;
  }

  /** One fixed simulation step. */
  fixedUpdate(dt: number): void {
    if (!this.run) return;
    this.time += dt;
    this.radio.update(dt);
    this.pages.update(dt);
    if (this.stillLeft > 0) this.stillLeft = Math.max(0, this.stillLeft - dt);
    else this.run.update(dt);
  }

  /** Each frame: the radio keys, the subtitles, hints, the guided view, fades and the title card. Call after the camera has moved. */
  frame(dt: number, paused: boolean): void {
    const i = this.deps.input;
    // Consume presses either way, so they do not pile up.
    const go = i.pressed('continue');
    const by = (i.pressed('choiceDown') ? 1 : 0) - (i.pressed('choiceUp') ? 1 : 0);
    if (!paused) {
      this.card.update(dt);
      this.updateFade(dt);
    }
    const on = !!this.def;
    // Pages: the same keys, the world out of sight under them.
    const page = on ? this.pages.view : null;
    if (page && !paused) {
      if (!page.choices) {
        if (go) this.pages.advance();
      } else if (by) this.pages.step(by);
      else if (go) this.pages.chooseHighlighted();
    }
    this.pageScreen.show(on ? this.pages.view : null);
    this.deps.rig.lookHeld = this.still;
    this.watchFree(dt, paused);
    this.deps.rig.viewGuide = this.lookAt && on ? this.guideAngles(this.lookAt) : null;
    this.marker3d.update(dt, this.deps.camera, paused);
    this.pointer.show(on && !paused && !this.fade && this.pages.idle ? this.pointAt(dt) : null);
    const view = this.radio.view;
    // While answers show, the arrows pick one rather than walk.
    i.mute(!paused && on && (page?.choices || (!page && view?.kind === 'choices')) ? ARROWS : []);
    if (paused || !view || !this.def || page) {
      this.subtitles.show(null);
      return;
    }
    if (view.kind === 'line') {
      if (go) this.radio.advance();
    } else if (by) this.radio.step(by);
    // The arrows pick an answer; Space sends the one picked.
    else if (go) this.radio.chooseHighlighted();
    const now = this.radio.view;
    this.subtitles.show(now ? { view: now, activity: this.radio.activity } : null);
  }

  private newRadio(): RadioQueue {
    const r = new RadioQueue(config.story.radio);
    r.onDone = (id, choice) => {
      if (choice !== null && this.def) this.flag(`${this.def.id}.${id}`, choice);
    };
    return r;
  }

  /** End the scene being played, leaving the game as it is (no fade); `keepTitle`: its title card plays out. */
  private stop(keepTitle = false): void {
    this.run = null;
    this.def = null;
    this.radio.clear();
    this.radio = this.newRadio();
    this.pages.clear();
    this.deps.player.guide = null;
    this.lookAt = null;
    this.deps.rig.viewGuide = null;
    this.deps.input.mute([]);
    this.stillLeft = 0;
    this.deps.rig.lookHeld = false;
    if (!keepTitle) this.card.clear();
    this.setHint(null);
  }

  /**
   * The quiet "walk, look" hint, each time the player gets their legs and eyes back: after the start of a scene, a
   * guided walk or a wait, pages or a fade (a view held softly on something does not count: they can walk, and look off it). Driving, at an instrument or paused, it neither shows nor counts.
   */
  private watchFree(dt: number, paused: boolean): void {
    const d = this.deps;
    if (paused || d.rig.mode !== 'player' || d.input.contexts.top !== 'gameplay') return this.freeHint.show(false);
    const held = this.still || !!d.player.guide || !!this.fade || !this.pages.idle || this.pageScreen.covering;
    this.freeHint.show(this.freeWatch.update(dt, held, d.player.speed > config.story.freeHint.moving));
  }

  private startFade(atDark: () => void, force = false): boolean {
    if (this.fade && !force) return false;
    this.fade = { t: 0, atDark };
    return true;
  }

  private updateFade(dt: number): void {
    const f = this.fade;
    if (!f) return;
    const c = config.story.cut;
    f.t += dt;
    let a: number;
    if (f.t < c.fadeOut) a = f.t / c.fadeOut;
    else if (f.t < c.fadeOut + c.hold) {
      a = 1;
      if (f.atDark) {
        const go = f.atDark;
        f.atDark = null;
        go();
      }
    } else a = 1 - (f.t - c.fadeOut - c.hold) / c.fadeIn;
    a = Math.max(0, Math.min(1, a));
    this.fader.set(a * a * (3 - 2 * a));
    if (f.t >= c.fadeOut + c.hold + c.fadeIn) {
      this.fade = null;
      this.fader.set(0);
    }
  }

  /** Yaw and pitch (the player's convention: 0 looks along -Z) from the eye to a point. */
  private guideAngles(at: [number, number, number]): { yaw: number; pitch: number } {
    const e = this.deps.camera.position;
    const dx = at[0] - e.x, dy = at[1] - e.y, dz = at[2] - e.z;
    return { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) };
  }

  private complete(): void {
    const def = this.def;
    if (!def) return;
    if (!this.trial && def.kind !== 'extra') {
      this.save = complete(this.save, sceneOrder, def.id);
      writeSave(localStorage, this.save);
    }
    // A scene can end while its title still shows (an extra that only sets the world up): let the title finish.
    this.stop(true);
    // What its end says follows: that scene straight on from here, or after a fade; or nothing (free roam).
    const n = def.file?.waypoints.at(-1)?.next;
    const next = this.trial || !n ? undefined : sceneById(n.scene);
    const p = this.deps.player.curr;
    const how = def.file ? followOn(def.file, next?.file, [p.x, p.z]) : null;
    if (how === 'here') this.begin(next!, { here: true });
    else if (how === 'fade') this.switchTo(next!);
  }

  private flag(name: string, value?: FlagValue): FlagValue | undefined {
    if (value !== undefined) {
      this.save = { ...this.save, flags: { ...this.save.flags, [name]: value } };
      if (!this.trial) writeSave(localStorage, this.save);
    }
    return this.save.flags[name];
  }

  /** The ground, or the water's surface over it. */
  private setHint(h: SceneHint | null): void {
    this.hint = h;
    this.outOfView = 0;
    this.marker3d.set(h, (x, z) => this.surface(x, z));
  }

  /** Where the edge pointer goes this frame, or null (no hint, its place in view, or the player there). */
  private pointAt(dt: number): { x: number; y: number; angle: number } | null {
    const h = this.hint;
    if (!h) return null;
    const c = config.story.hint;
    const cam = this.deps.camera;
    const [x, up, z] = h.at;
    // A walk's place: the middle of the beacon; a look's: the point itself.
    const y = this.surface(x, z) + up + (h.kind === 'walk' ? c.beacon.height * 0.25 : 0);
    if (h.kind === 'walk' && Math.hypot(cam.position.x - x, cam.position.z - z) < c.near + c.fade) return null;
    if (h.kind === 'spot' && cam.position.distanceTo(_v.set(x, y, z)) < c.spot.near + c.spot.fade) return null;
    const v = _v.set(x, y, z).applyMatrix4(cam.matrixWorldInverse);
    const tanY = Math.tan(((cam.fov * Math.PI) / 180) / 2);
    const p = edgePointer(v.x, v.y, v.z, tanY * cam.aspect, tanY, c.pointer.margin);
    this.outOfView = p.inView ? 0 : this.outOfView + dt;
    return this.outOfView >= c.pointer.delay ? p : null;
  }

  surface(x: number, z: number): number {
    const s = this.deps.sampler;
    const h = s.height(x, z);
    return s.waterLevel !== null ? Math.max(h, s.waterLevel) : h;
  }

  /** A level path, resampled every metre (cached). */
  path(id: string): PathTrack | null {
    let t = this.paths.get(id);
    if (t === undefined) {
      const p = this.deps.level.paths.find((q) => q.id === id);
      t = p ? new PathTrack(resampleSpline(p.points, 1) as Vec2[], p.width) : null;
      this.paths.set(id, t);
    }
    return t;
  }

  marker(id: string): SceneMarker | null {
    const m = this.markers.get(id);
    return m ? { x: m.position[0], y: m.position[1], z: m.position[2], yaw: m.rotationY ?? 0 } : null;
  }
}

const _v = new Vector3();
