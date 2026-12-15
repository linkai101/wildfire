/**
 * Boot and main loop. Fixed 60 Hz simulation (physics, player, art blends)
 * and variable-rate rendering with the camera interpolated between steps.
 * Pause stops the simulation, not the render.
 *
 * Query strings:
 *   ?cam=x,h,z,yaw,pitch  deterministic capture (freezes time, no input): h above ground, yaw in radians, pitch in degrees
 *   ?preset=<name>        start on an art preset
 *   ?biome=<name>         override the level biome
 *   ?fire=<scene>         load a wildfire scene (src/data/fire-scenes.json) at start
 *   ?engine=<spot>        park the fire engine at a vehicleSpot marker at start
 *   ?scene=<id>           play a scene (src/story/scenes/), or `free` for free roam; else the saved one
 *   ?edit[=<id>]          dev only: the scene editor (src/editor/), on a scene
 *   ?debug=1              enable debug tools: the debug panel (H), stats (F3),
 *                         the minimap held on in scenes (panel) and free fly (`); fire (I, F) and engine (G) testing
 */
import { Vector3 } from 'three';
import type { PerspectiveCamera, Scene, WebGLRenderer } from 'three';
import { config } from '../config';
import type { ArtDirector } from '../art/ArtDirector';
import type { Sun } from '../art/Lighting';
import type { Post } from '../art/Post';
import { AudioBus } from '../audio/AudioBus';
import { Footsteps } from '../audio/Footsteps';
import { DebugPanel } from '../debug/DebugPanel';
import { Minimap } from '../ui/Minimap';
import { Overlay } from '../debug/Overlay';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { CameraRig } from '../player/CameraRig';
import { PlayerController } from '../player/PlayerController';
import { Fader } from '../ui/Fader';
import { InteractPrompt } from '../ui/InteractPrompt';
import { Menu, applySavedSettings } from '../ui/Menu';
import type { World } from '../world/World';
import { KitLibrary } from '../world/kit/KitLibrary';
import { loadTownModels } from '../world/town/TownModels';
import { loadRoadKit } from '../world/RoadKitAssets';
import type { Level, LevelMarker, Rect } from '../world/levelTypes';
import { growRect, rectPolygon, type Vec2 } from '../world/levelTypes';
import { FireDirector, type FireEvents } from '../fire/FireDirector';
import { FireRenderer } from '../fire/FireRenderer';
import { fireScenes } from '../fire/fireScenes';
import { loadWorld } from '../world/maps';
import type { WorldSite } from '../world/worldDef';
import { areaOf, type WorldLevel } from '../world/worldDoc';
import { EventBus, type GameEvents } from './EventBus';
import type { ContextToken } from './InputContexts';
import { FadeTransition, interactablesFrom, pickInteractable, type Interactable } from './interactions';
import { Input } from './Input';
import { Stage } from './Stage';
import { Vehicles } from '../vehicles/Vehicles';
import { HoseSystem } from '../hose/HoseSystem';
import { Actors } from '../story/Actors';
import { HoseHint } from '../ui/HoseHint';
import { DRIVE_TARGET, DriveSystem } from '../vehicles/DriveSystem';
import { PartHighlight } from '../vehicles/PartHighlight';
import type { VehicleEvents } from '../vehicles/VehicleState';
import { SceneDirector } from '../story/SceneDirector';
import type { SceneDef, WorldChange } from '../story/scene';
import { FireFinder } from '../lookout/FireFinder';
import { chapterNumbers, pickScene, sceneLabel, unlocked } from '../story/campaign';
import { extraScenes, sceneById, sceneOrder, scenes } from '../story/scenes';

/** The scene editor, as the game sees it (src/editor/SceneEditor.ts). */
export interface EditorHook {
  /** Each frame, after the camera and the story. */
  frame(dt: number): void;
  /** The canvas's clicks are the editor's (no capturing the mouse). */
  readonly ownsClicks: boolean;
  /** The pointer was released or captured: true if the editor took care of it (no pause menu). */
  pointerChanged(locked: boolean): boolean;
}

declare global {
  interface Window {
    __gameReady?: boolean;
    __game?: Game;
  }
}

const STEP = 1 / 60;
const MAX_STEPS = 5;
export class Game {
  static async create(container: HTMLElement): Promise<Game> {
    const loaded = loadWorld();
    const params = new URLSearchParams(location.search);
    applySavedSettings(params.get('quality'));
    const [physics, kit] = await Promise.all([PhysicsWorld.create(), KitLibrary.load(), loadTownModels(), loadRoadKit()]);
    // Every area's square, grown: the coarse fire grid (fires seen from afar).
    const worldRect = growRect(loaded.site.span, config.fire.farReach);
    return new Game(container, loaded.world.start, loaded.level, loaded.site, physics, kit, worldRect);
  }

  readonly events = new EventBus<GameEvents>();
  readonly stage: Stage;
  readonly renderer: WebGLRenderer;
  readonly scene: Scene;
  readonly camera: PerspectiveCamera;
  readonly sun: Sun;
  readonly post: Post;
  readonly art: ArtDirector;
  readonly world: World;
  readonly input: Input;
  readonly player: PlayerController;
  readonly rig: CameraRig;
  /** Null unless the page was opened with ?debug=1. */
  readonly panel: DebugPanel | null = null;
  /** The map at the bottom left, shown in free roam (src/ui/Minimap.ts). */
  readonly minimap: Minimap;
  /** Debug (the panel): the minimap shown in scenes too, not only in free roam. */
  private mapForced = false;
  readonly menu: Menu;
  readonly audio = new AudioBus();
  /** Wildfire: the API stages and tools use (src/fire/FireDirector.ts). */
  readonly fire: FireDirector;
  private fireView: FireRenderer;
  /** The fire engine (src/vehicles/Vehicles.ts): off the map until placed (debug panel, G, or ?engine=). */
  readonly vehicles: Vehicles;
  /** Scenes and missions (src/story/): the one being played, the radio, campaign progress. */
  readonly story: SceneDirector;
  /** The whole world, as loaded. */
  readonly level: WorldLevel;
  /** The scene editor (?edit, dev only), once loaded. */
  editor: EditorHook | null = null;
  /** The world's barrier, as the bounds to go back to. */
  private barrier: Vec2[];
  /** The engine's hose and drafting (src/hose/HoseSystem.ts). */
  readonly hose: HoseSystem;
  /** Driving the fire engine (src/vehicles/DriveSystem.ts). */
  readonly drive: DriveSystem;
  /** The glow on the part of the engine aimed at. */
  private highlight: PartHighlight;
  /** The fire finder in the lookout's cab (src/lookout/FireFinder.ts). */
  readonly finder: FireFinder;
  /** People stood in the world for scenes (src/story/Actors.ts). */
  readonly actors: Actors;
  /** Interactions (trigger ids) a scene has turned off. */
  private locked = new Set<string>();
  readonly overlay = new Overlay();
  private params = new URLSearchParams(location.search);
  private shotMode: boolean;
  private debug: boolean;
  /** The main menu's still view is showing (the free camera). */
  private backdrop = false;
  /** Set while the panel releases the mouse, so the pointer-lock handler does not open the pause menu. */
  private releasingForPanel = false;
  private time = 0;
  private acc = 0;
  private last = performance.now();
  private frame = 0;
  /** Interactable triggers (src/core/interactions.ts) and the fade that carries the player to an arrival marker. */
  private interactables: Interactable[];
  private markers: Map<string, LevelMarker>;
  private fade = new FadeTransition(config.interact);
  private fader = new Fader(config.interact.fadeColor);
  private prompt = new InteractPrompt();
  private hoseHint = new HoseHint();
  private using: { it: Interactable; token: ContextToken } | null = null;

  private constructor(
    container: HTMLElement,
    /** The start area (src/data/world.json's `start`): the player spawns at its playerSpawn. */
    private startArea: string,
    /** The whole world. */
    level: WorldLevel,
    /** Where the world is detailed: every area's square and play area. */
    site: WorldSite,
    readonly physics: PhysicsWorld,
    kit: KitLibrary,
    worldRect: Rect,
  ) {
    this.level = level;
    this.shotMode = this.params.has('cam');
    const d = this.params.get('debug');
    this.debug = d !== null && d !== '0' && d !== 'false';
    this.stage = new Stage(container, level, kit, { preset: this.params.get('preset'), biome: this.params.get('biome'), preserveDrawingBuffer: this.shotMode, site });
    ({ renderer: this.renderer, scene: this.scene, camera: this.camera, sun: this.sun, post: this.post, art: this.art, world: this.world } = this.stage);
    this.scene.add(physics.debugLines);
    this.art.onPresetChanged((name) => this.events.emit('art:presetChanged', { name }));

    this.input = new Input(this.renderer.domElement);
    this.player = new PlayerController(physics, this.input, this.events, this.world.fields);
    this.rig = new CameraRig(this.camera, this.input, this.player);
    this.loadPhysics();
    this.events.on('player:landed', (e) => this.rig.onLanded(e.speed));
    if (config.audio.enabled) new Footsteps(this.audio, this.events);

    const f = config.fire;
    this.fire = new FireDirector(
      {
        nearRect: site.barrier,
        worldRect,
        margin: f.margin,
        farCell: f.farCell,
        field: { ...f, seed: level.terrain.seed },
        defaultWind: f.wind,
        defaultTransition: f.transition,
      },
      (type, payload) => (this.events as unknown as EventBus<FireEvents>).emit(type, payload),
    );
    this.fireView = new FireRenderer(this.scene, this.fire, this.world);
    this.fireView.pixelRatio = this.renderer.getPixelRatio();
    const fireParam = this.params.get('fire');
    if (fireParam) {
      const scene = fireScenes.find((s) => s.id === fireParam);
      if (scene) this.fire.loadScene(scene);
      else console.warn(`No fire scene "${fireParam}" (scenes: ${fireScenes.map((s) => s.id).join(', ')})`);
    }

    this.vehicles = new Vehicles(this.scene, this.world, physics, level, (type, payload) => (this.events as unknown as EventBus<VehicleEvents>).emit(type, payload));
    this.hose = new HoseSystem(this.scene, this.world, this.vehicles, this.fire, this.camera, physics);
    this.player.leash = this.hose.leash;
    this.highlight = new PartHighlight(this.scene);
    const hose = this.hose;
    this.drive = new DriveSystem(this.vehicles, physics, this.world, this.player, this.input, this.rig, () => hose.reset(), () => {
      const st = this.vehicles.engine.state;
      return hose.holding || st.charged.size > 0 || st.supply.kind !== 'tank';
    });
    const engineParam = this.params.get('engine');
    if (engineParam && !this.vehicles.placeAtSpot(engineParam)) console.warn(`No vehicle spot "${engineParam}" (spots: ${this.vehicles.spots.map((s) => s.id).join(', ') || 'none'})`);

    this.minimap = new Minimap(this.world);
    if (this.debug) {
      this.panel = new DebugPanel(this.art, {
        syncConfig: () => this.syncConfig(),
        freeFly: { get: () => this.rig.mode === 'free', set: (on) => this.setFreeFly(on) },
        stats: { get: () => this.overlay.visible, set: (on) => this.overlay.setVisible(on) },
        minimap: { get: () => this.mapForced, set: (on) => this.forceMap(on) },
        colliders: { get: () => this.physics.debugLines.visible, set: (on) => (this.physics.debugLines.visible = on) },
        fire: {
          scenes: fireScenes.map((s) => ({ id: s.id, name: s.id })),
          current: () => this.fire.sceneId,
          load: (id) => {
            const scene = fireScenes.find((s) => s.id === id);
            if (scene) this.fire.loadScene(scene);
            else this.fire.clear();
          },
          spotAhead: () => this.debugSpotFire(),
          putOutAhead: () => this.debugPutOut(),
        },
        engine: {
          spots: this.vehicles.spots.map((s) => ({ id: s.id, name: s.id })),
          current: () => {
            const p = this.vehicles.place;
            return p.kind === 'spot' ? p.spot : p.kind === 'hand' ? HAND : null;
          },
          place: (id) => {
            if (id) this.vehicles.placeAtSpot(id);
            else this.vehicles.remove();
          },
          placeAhead: () => this.debugPlaceEngine(),
        },
      });
    }

    this.finder = new FireFinder(this.scene, this.world, level, this.input, this.rig, this.player, this.events);
    this.actors = new Actors(this.scene, physics, level.markers, (x, z) => this.world.sampler.height(x, z));

    this.barrier = rectPolygon(site.barrier);
    this.story = new SceneDirector({
      level,
      scene: this.scene,
      camera: this.camera,
      input: this.input,
      player: this.player,
      rig: this.rig,
      sampler: this.world.sampler,
      events: this.events,
      arriveAt: (m) => this.arriveAt(m),
      setBounds: (b) => this.setBounds(b ?? this.barrier),
      setWorld: (c) => this.setWorld(c),
      using: () => this.finder.using,
      driving: () => this.drive.driving,
      target: (id) => {
        return [...this.actors.interactables(), ...this.hose.interactables(), ...this.drive.interactables()].find((it) => it.id === id)?.center ?? null;
      },
      engine: () => (this.vehicles.engine.present ? { x: this.vehicles.engine.pose.x, z: this.vehicles.engine.pose.z } : null),
      fire: (id) => {
        const a = this.fire.area(id);
        if (!a) return null;
        const sh = a.shape;
        const [x, z] = sh.kind === 'circle' ? sh.center : sh.points.reduce((m, p) => [m[0] + p[0] / sh.points.length, m[1] + p[1] / sh.points.length], [0, 0]);
        return { x, z, burning: a.state === 'burning' || a.state === 'smouldering' };
      },
      reset: () => {
        if (this.drive.driving) this.drive.exit(true);
        this.hose.reset();
        this.finder.exit();
        this.locked.clear();
        this.actors.clear();
        this.setBounds(this.barrier);
      },
    });

    this.menu = new Menu(this.input);
    this.menu.onOpen = () => this.listScenes();
    // Back to play, through a fade into what was picked (the menu has closed).
    this.menu.onScene = (id) => {
      // Free roam from the main menu starts where the menu's view stands, with the engine nearby.
      const fromMain = this.backdrop;
      this.story.switchTo(id ? (sceneById(id) ?? null) : null, undefined, false, () => {
        if (!id && fromMain) this.freeRoamStart();
        this.menuBackdrop(false);
        this.urlWorld();
      });
    };
    this.menu.onMainMenu = () => {
      // The scene stops where it is, and the world goes back to how the game opens.
      this.story.stopNow();
      this.setWorld({ preset: null, fire: null });
      this.placeStart(this.level);
      this.urlWorld();
      this.menuBackdrop(true);
    };
    this.menu.onVolume = (v) => this.audio.setMaster(v);
    this.menu.onQuality = () => {
      this.syncConfig();
      this.panel?.refresh();
    };
    this.menu.onResume = () => {
      if (config.audio.enabled) this.audio.ensure();
    };
    this.renderer.domElement.addEventListener('click', () => {
      if (config.audio.enabled) this.audio.ensure();
      if (this.editor?.ownsClicks) return;
      if (!this.menu.isOpen && this.input.contexts.top !== 'menu') this.input.requestPointerLock();
    });
    document.addEventListener('pointerlockchange', () => {
      // Esc releases the pointer (the browser eats the key): treat that as pause,
      // unless the debug panel is open, where Esc just frees the mouse for it.
      if (this.editor?.pointerChanged(this.input.pointerLocked)) return;
      const forPanel = this.releasingForPanel || !!this.panel?.visible;
      this.releasingForPanel = false;
      if (!this.input.pointerLocked && !this.menu.isOpen && !this.shotMode && !forPanel) this.menu.open('pause');
    });

    this.interactables = interactablesFrom(level.triggers, (x, z) => this.world.sampler.height(x, z));
    this.markers = new Map(level.markers.map((m) => [m.id, m]));
    this.placeStart(level);
    const editing = import.meta.env.DEV && this.params.has('edit') && !this.shotMode;
    if (editing) {
      // The editor's own code only loads with it.
      void import('../editor/SceneEditor').then(({ SceneEditor }) => (this.editor = new SceneEditor(this, this.params.get('edit') || null)));
    } else if (!this.shotMode) {
      // The main menu, over the world: no scene plays until one is picked.
      this.urlWorld();
      this.menuBackdrop(true);
      this.menu.open('main');
    }

    window.__game = this;
  }

  /** Spawn the player (or, in shot mode, park the free camera on the requested view). */
  private placeStart(level: Level): void {
    const spawn = level.markers.find((m) => m.kind === 'playerSpawn' && areaOf(m) === this.startArea) ?? level.markers.find((m) => m.kind === 'playerSpawn');
    if (spawn) this.spawnAt(spawn);
    const cam = this.params.get('cam')?.split(',').map(Number);
    if (cam && cam.length >= 3) {
      const [x, h, z, yaw = 0, p = config.camera.shotPitchDeg] = cam;
      this.rig.setFreePose(x, this.world.sampler.height(x, z) + h, z, yaw, (p * Math.PI) / 180);
    }
  }

  /**
   * The still view behind the main menu (config.menu.view); off, back to the player's eyes. It stays on after a
   * pick until the screen is dark.
   */
  private menuBackdrop(on: boolean): void {
    if (on === this.backdrop) return;
    this.backdrop = on;
    // Held still: the mouse does not look about while the menu fades into play (the pointer is already captured).
    this.rig.freeControls = !on;
    if (on) {
      const [x, h, z, yaw, pitch] = config.menu.view;
      this.rig.setFreePose(x, this.world.sampler.height(x, z) + h, z, yaw, pitch);
    } else this.rig.setMode('player', 0);
  }

  /** Debug: show the minimap in scenes too (on), or only in free roam (off); either way it is out, not put away. */
  private forceMap(on: boolean): void {
    this.mapForced = on;
    this.minimap.setFolded(false);
  }

  /** Free roam picked from the main menu: the player stands where its view does (eyes at its height), facing its way, the engine nearby. */
  private freeRoamStart(): void {
    const [x, h, z, yaw] = config.menu.view;
    this.arriveAt({ id: '', kind: 'arrival', position: [x, h - config.camera.eyeHeight, z], rotationY: yaw });
    this.setWorld({ engine: config.menu.freeRoamEngine });
  }

  /** What the address asks for, which wins over a scene's setup (looking at a scene at another time of day, with a fire). */
  private urlWorld(): void {
    const p = this.params;
    this.setWorld({
      ...(p.get('preset') ? { preset: p.get('preset') } : {}),
      ...(p.get('fire') ? { fire: p.get('fire') } : {}),
      ...(p.get('engine') ? { engine: p.get('engine') } : {}),
    });
  }

  /**
   * Change the world as a scene says: the art preset (null: the world's default) blending over `blend` s, the
   * fire scene (null: none), the fire engine at a spot (null: off the map), the interactions turned off. What is
   * left out stays; what is already so is left alone (no reload, no flicker).
   */
  setWorld(c: WorldChange): void {
    if (c.preset !== undefined) {
      const name = c.preset ?? this.level.defaultArtPreset;
      if (name !== this.art.currentName || (this.art.blending && !c.blend)) this.art.apply(name, c.blend ?? 0);
    }
    if (c.fire !== undefined && c.fire !== this.fire.sceneId) {
      const scene = c.fire ? fireScenes.find((s) => s.id === c.fire) : null;
      if (scene) this.fire.loadScene(scene, { transition: 0 });
      else {
        if (c.fire) console.warn(`No fire scene "${c.fire}"`);
        this.fire.clear({ transition: 0 });
      }
    }
    if (c.engine !== undefined) {
      const p = this.vehicles.place;
      if (c.engine === null && p.kind !== 'none') {
        if (this.drive.driving) this.drive.exit(true);
        this.hose.reset();
        this.vehicles.remove();
      } else if (c.engine && !(p.kind === 'spot' && p.spot === c.engine)) {
        if (this.drive.driving) this.drive.exit(true);
        this.hose.reset();
        if (!this.vehicles.placeAtSpot(c.engine)) console.warn(`No vehicle spot "${c.engine}"`);
      }
    }
    if (c.lock !== undefined) this.locked = new Set(c.lock);
    if (c.actors !== undefined) this.actors.set(c.actors);
  }

  /** The menu's scene list (the story's scenes open so far, then the extras), and what its Continue plays (?scene=, else the saved progress). */
  private listScenes(): void {
    const s = this.story;
    const open = [...unlocked(sceneOrder, s.save, config.story.unlockAll), ...extraScenes];
    const chapters = chapterNumbers(scenes);
    const asked = this.params.get('scene');
    const next = asked && extraScenes.includes(asked) ? asked : pickScene(sceneOrder, s.save, asked);
    const def = next ? sceneById(next) : undefined;
    const entry = (d: SceneDef) => {
      const chapter = chapters.get(d.id) ?? null;
      return { id: d.id, title: d.title, chapter, label: sceneLabel(d.kind, chapter), extra: d.kind === 'extra' };
    };
    this.menu.setScenes(
      open.map((id) => ({ ...entry(sceneById(id)!), done: s.save.completed.includes(id), playing: s.def?.id === id })),
      !s.def,
      def ? { ...entry(def), fresh: !s.save.current && !s.save.completed.length } : null,
    );
  }

  /** Put the player's feet on the ground at a marker, facing its rotation. */
  spawnAt(m: LevelMarker): void {
    const [x, , z] = m.position;
    this.player.teleport(x, this.world.sampler.height(x, z), z, m.rotationY ?? 0);
    this.player.pitch = 0;
    this.physics.updateStreaming(x, z, true);
  }

  /** Put the player at an arrival marker: feet at the ground plus the marker's y, facing its rotation. */
  arriveAt(m: LevelMarker): void {
    // Out of the cab first (a scene's cut while at the wheel), so getting out does not put the player back by the door.
    if (this.drive.driving) this.drive.exit(true);
    const [x, y, z] = m.position;
    this.player.teleport(x, this.world.sampler.height(x, z) + y, z, m.rotationY ?? 0);
    this.player.pitch = 0;
    this.physics.updateStreaming(x, z, true);
  }

  /**
   * The interact key: show the prompt for what is in reach; on a press, hand
   * input to the cinematic context, fade out, move the player, fade back in.
   */
  private updateInteraction(dt: number): void {
    // At the fire finder, its keys are its own (src/lookout/FireFinder.ts).
    if (this.finder.open) {
      this.prompt.show(null);
      this.highlight.update(dt, null, null);
      this.hoseHint.show(this.shotMode ? null : this.finder.controls());
      return;
    }
    const pressed = this.input.pressed('interact');
    if (this.fade.busy) {
      const r = this.fade.update(dt);
      this.fader.set(r.alpha, config.interact.fadeColor);
      const u = this.using;
      if (r.swap && u?.it.goto) {
        const m = this.markers.get(u.it.goto);
        if (m) this.arriveAt(m);
        else console.warn(`interaction ${u.it.id}: no marker ${u.it.goto}`);
      }
      if (r.done && u) {
        this.input.contexts.pop(u.token);
        this.using = null;
        this.events.emit('interact', { trigger: u.it.id, to: u.it.goto });
      }
      return;
    }
    // At the wheel: E gets out (once nearly stopped); the hint shows the driving controls.
    if (this.drive.driving) {
      this.prompt.show(null);
      this.highlight.update(dt, null, null);
      this.hoseHint.show(this.shotMode ? null : this.drive.hint());
      if (pressed && this.input.contexts.top === 'driving') this.drive.exit();
      return;
    }
    const live = !this.shotMode && this.input.contexts.top === 'gameplay' && this.rig.mode === 'player' && !this.story.still;
    let target: Interactable | null = null;
    if (live) {
      const e = this.camera.position;
      this.camera.getWorldDirection(_fwd);
      const eye: [number, number, number] = [e.x, e.y, e.z], fwd: [number, number, number] = [_fwd.x, _fwd.y, _fwd.z];
      // What a scene has locked is not offered (a person already being talked to, too).
      const open = (list: Interactable[]) => (this.locked.size ? list.filter((it) => !this.locked.has(it.id)) : list);
      if (this.interactables.length) target = pickInteractable(open(this.interactables), eye, fwd, config.interact);
      // People stood about for a scene.
      target ??= pickInteractable(open(this.actors.interactables()), eye, fwd, config.interact);
      // The fire engine's hose and intake (close together: a tighter focus).
      target ??= pickInteractable(open(this.hose.interactables()), eye, fwd, { maxAngleDeg: config.interact.maxAngleDeg, focusRadius: config.hose.focusRadius });
      // The driver's door is big and away from the rest: a looser focus.
      target ??= pickInteractable(open(this.drive.interactables()), eye, fwd, { maxAngleDeg: config.interact.maxAngleDeg, focusRadius: config.vehicles.driving.focus });
    }
    this.prompt.setLow(!!this.story.radio.view);
    this.prompt.show(config.interact.prompt && target ? (target.prompt ?? 'Use') : null);
    const focus = target?.id ?? null;
    this.highlight.update(dt, this.vehicles.engine, this.hose.areaOf(focus) ?? this.drive.areaOf(focus));
    this.hoseHint.show(live ? this.hose.hint() : null);
    if (!pressed || !target) return;
    if (target.id === DRIVE_TARGET) {
      this.drive.enter();
      this.events.emit('interact', { trigger: target.id, to: null });
      return;
    }
    if (target.use === 'firefinder') {
      this.prompt.show(null);
      this.finder.enter(target.id);
      this.events.emit('interact', { trigger: target.id, to: null });
      return;
    }
    if (target.id.startsWith('engine:')) {
      this.hose.use(target.id);
      this.events.emit('interact', { trigger: target.id, to: null });
      return;
    }
    if (!target.goto) {
      this.events.emit('interact', { trigger: target.id, to: null });
      return;
    }
    this.prompt.show(null);
    this.using = { it: target, token: this.input.contexts.push('cinematic') };
    this.fade.start(config.interact);
  }

  private loadPhysics(): void {
    this.physics.load(this.world, (k) => this.world.vegetation.hullGeometry(k));
    const p = this.player.curr;
    const ground = this.world.sampler.height(p.x, p.z);
    this.player.attach(this.physics, this.world.fields, p.x, ground, p.z);
    this.physics.updateStreaming(p.x, p.z, true);
  }

  /**
   * Hold the player in `bounds` from now on (an activity's; the barrier,
   * `world.site.barrier`, to start with): the walls move, and the terrain collider and the tree and
   * rock colliders follow them. Detail does not change.
   */
  setBounds(bounds: Vec2[]): void {
    this.world.setBounds(bounds);
    this.physics.loadBounds(this.world);
    const p = this.player.curr;
    this.physics.updateStreaming(p.x, p.z, true);
  }

  /** Debug free fly (flies anywhere). Turning it off puts the player on the ground under the camera, unless that is deep water or outside the bounds. */
  private setFreeFly(on: boolean): void {
    if (on === (this.rig.mode === 'free')) return;
    if (on) {
      this.rig.setMode('free');
    } else {
      const { x, z } = this.camera.position;
      const s = this.world.sampler;
      const ground = s.height(x, z);
      const deep = s.waterLevel !== null && ground < s.waterLevel - config.physics.lakeWadeDepth;
      if (!deep && this.world.fields.boundsDistance(x, z) === 0) {
        this.player.teleport(x, ground, z, this.rig.free.yaw);
        this.player.pitch = this.rig.free.pitch;
        this.physics.updateStreaming(x, z, true);
      }
      this.rig.setMode('player');
    }
    this.panel?.refreshTools();
  }

  private handleActions(): void {
    const i = this.input;
    const panel = this.panel;
    // Consume presses either way, so they do not pile up.
    const panelKey = i.pressed('toggleDebugPanel');
    const statsKey = i.pressed('toggleStats');
    const flyKey = i.pressed('toggleFreeFly');
    const mapKey = i.pressed('toggleMinimap');
    const spotKey = i.pressed('debugSpotFire');
    const engineKey = i.pressed('debugPlaceEngine');
    // M puts the minimap away, or brings it back (only while it shows: free roam).
    if (mapKey && this.minimap.visible) {
      this.minimap.setFolded(!this.minimap.folded);
      panel?.refreshTools();
    }
    if (!panel) return;
    if (spotKey) this.debugSpotFire();
    if (engineKey) this.debugPlaceEngine();
    if (panelKey) {
      panel.toggle();
      // Free the mouse so the panel can be used; click the game to look around again.
      if (panel.visible && this.input.pointerLocked) {
        this.releasingForPanel = true;
        this.input.exitPointerLock();
      }
    }
    if (statsKey) {
      this.overlay.toggle();
      panel.refreshTools();
    }
    if (flyKey) this.setFreeFly(this.rig.mode !== 'free');
  }

  /**
   * Debug: where the view meets the ground (marching along the view ray up to
   * `fire.debug.aimRange` m), else the point `aheadDistance` m ahead.
   */
  private aimPoint(): [number, number] {
    const d = config.fire.debug;
    const p = this.camera.position;
    this.camera.getWorldDirection(_fwd);
    const s = this.world.sampler;
    for (let t = d.aimStep; t <= d.aimRange; t += d.aimStep) {
      const x = p.x + _fwd.x * t, y = p.y + _fwd.y * t, z = p.z + _fwd.z * t;
      if (y <= s.height(x, z)) return [x, z];
    }
    const l = Math.hypot(_fwd.x, _fwd.z) || 1;
    return [p.x + (_fwd.x / l) * d.aheadDistance, p.z + (_fwd.z / l) * d.aheadDistance];
  }

  /** Debug (I, or the panel): light a spot fire where you look. */
  private debugSpotFire(): void {
    const [x, z] = this.aimPoint();
    const d = config.fire.debug;
    this.fire.addSpotFire(x, z, { radius: d.spotRadius, intensity: d.spotIntensity });
  }

  /** Debug (G, or the panel): put the fire engine where you look, facing away from you. Moves it if it is out already. */
  private debugPlaceEngine(): void {
    const [x, z] = this.aimPoint();
    this.camera.getWorldDirection(_fwd);
    this.vehicles.placeAt(x, z, Math.atan2(_fwd.x, _fwd.z));
  }

  /** Debug (panel): put out the spot fire nearest where you look, at once. */
  private debugPutOut(): void {
    const [x, z] = this.aimPoint();
    const id = this.fire.nearestSuppressible(x, z, config.fire.debug.putOutSearch);
    if (id) this.fire.putOut(id);
  }

  /** Debug (hold F): put fire out where you look, as a tool would each step. */
  private debugSuppress(dt: number): void {
    const [x, z] = this.aimPoint();
    const d = config.fire.debug;
    this.fire.extinguish(x, z, d.suppressRadius, d.suppressRate * dt);
  }

  private syncConfig(): void {
    this.stage.syncConfig();
    this.player.applyControllerConfig();
    this.fireView.pixelRatio = this.renderer.getPixelRatio();
    this.menu.refresh();
  }

  start(): void {
    this.renderer.setAnimationLoop(() => this.tick());
  }

  /** One fixed simulation step. */
  private step(dt: number): void {
    this.time += dt;
    this.art.update(dt);
    // Held still at the start of a scene, while its title shows.
    const active = this.input.contexts.top === 'gameplay' && this.rig.mode === 'player' && !this.story.still;
    if (this.drive.driving) this.drive.fixedUpdate(dt);
    else this.player.fixedUpdate(dt, active);
    this.physics.step();
    this.physics.updateStreaming(this.player.curr.x, this.player.curr.z);
    if (this.debug && this.input.down('debugSuppress')) this.debugSuppress(dt);
    const pattern = this.input.pressed('nozzlePattern');
    this.hose.fixedUpdate(dt, active && this.input.down('spray'), active && pattern);
    this.fire.update(dt);
    this.vehicles.update(dt);
    this.story.fixedUpdate(dt);
  }

  private tick(): void {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.handleActions();

    let alpha = 1;
    if (this.shotMode) {
      // Deterministic: fixed time, no simulation.
      this.time = 12;
    } else if (!this.menu.isOpen) {
      this.acc += dt;
      let n = 0;
      while (this.acc >= STEP && n++ < MAX_STEPS) {
        this.step(STEP);
        this.acc -= STEP;
      }
      if (n >= MAX_STEPS) this.acc = 0;
      alpha = this.acc / STEP;
    }

    if (this.drive.driving) this.vehicles.engine.interpolate(alpha);
    if (!this.menu.isOpen) this.updateInteraction(dt);
    this.finder.frame(dt, this.menu.isOpen);
    this.rig.update(dt, alpha);
    this.camera.updateMatrixWorld();
    this.story.frame(dt, this.menu.isOpen);
    this.editor?.frame(dt);
    this.hose.render(dt, this.player.curr, this.rig.mode === 'player', this.renderer.domElement.height);
    this.actors.update(dt, this.player.curr);
    const cam = this.camera.position;
    this.physics.updateDebug();
    this.fireView.update(dt, cam);
    this.stage.render(dt, this.time);
    // The minimap is for free roam (no scene playing, not in the scene editor), and never over a menu or in shots.
    const freeRoam = !this.story.def && !this.editor;
    this.minimap.setVisible((freeRoam || this.mapForced) && !this.menu.isOpen && !this.backdrop && !this.shotMode);
    if (this.minimap.drawn) {
      this.camera.getWorldDirection(_fwd);
      this.minimap.update({ x: cam.x, z: cam.z, fx: _fwd.x, fz: _fwd.z });
    }
    if (this.panel?.visible && (this.art.blending || this.frame % 30 === 0)) this.panel.refresh();
    const p = this.player;
    this.overlay.update(
      dt,
      this.renderer,
      cam,
      `trees ${this.world.vegetation.instanceCount}/${this.world.vegetation.totalInstances}  preset ${this.art.currentName}\n` +
        `speed ${p.speed.toFixed(2)} m/s  ${p.grounded ? 'grounded' : 'airborne'}  sprint ${p.sprintT.toFixed(2)}  ${p.surface}\n` +
        `bodies ${this.physics.bodyCount}  streamed colliders ${this.physics.streamedCount}  cam ${this.rig.mode}  ctx ${this.input.contexts.top}\n` +
        `${this.vehicles.describe()}  hose ${this.hose.holding ? `${this.hose.lay!.usedTo([p.curr.x, p.curr.z]).toFixed(0)}/${config.hose.length} m ${this.hose.pattern} p ${this.hose.pressure.toFixed(2)}${this.hose.strength > 0 ? ` flow ${this.hose.strength.toFixed(2)}` : ''}` : 'on reel'}${this.drive.drive ? `  driving ${this.drive.drive.speed.toFixed(1)} m/s${this.drive.lastBlock ? ` blocked by ${this.drive.lastBlock}` : ''}` : ''}\n` +
        `fire ${this.fire.sceneId ?? '-'}  areas ${this.fire.areaList.length}  flames ${this.fireView.flames.count}  smoke ${this.fireView.smoke.count}  embers ${this.fireView.embers.count}  haze ${this.fireView.haze.toFixed(2)}`,
    );

    this.frame++;
    // Ready once the ground around the camera is detailed (near terrain comes from a worker), or after readyWaitFrames.
    if (!window.__gameReady && this.frame >= (this.shotMode ? 8 : 2) && (this.world.terrain.pendingNear(this.camera.position) === 0 || this.frame >= config.world.readyWaitFrames)) {
      window.__gameReady = true;
    }
  }
}

const _fwd = new Vector3();
/** The debug panel's engine dropdown value for an engine placed by hand. */
const HAND = '@hand';
