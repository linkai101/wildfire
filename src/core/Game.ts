/**
 * Boot and main loop. Fixed 60 Hz simulation (physics, player, art blends)
 * and variable-rate rendering with the camera interpolated between steps.
 * Pause stops the simulation, not the render.
 *
 * Query strings:
 *   ?shot=<markerId>      deterministic capture from a marker (freezes time, no input)
 *   ?cam=x,h,z,yaw,pitch  deterministic capture from anywhere (h above ground, pitch in degrees)
 *   ?preset=<name>        start on an art preset
 *   ?biome=<name>         override the level biome
 *   ?debug=1              enable debug tools: the debug panel (H), stats (F3),
 *                         minimap (M), free fly (`) and number keys to jump to markers
 */
import { Vector3 } from 'three';
import type { PerspectiveCamera, Scene, WebGLRenderer } from 'three';
import { config } from '../config';
import levelData from '../data/level.json';
import type { ArtDirector } from '../art/ArtDirector';
import type { Sun } from '../art/Lighting';
import type { Post } from '../art/Post';
import { AudioBus } from '../audio/AudioBus';
import { Footsteps } from '../audio/Footsteps';
import { DebugPanel } from '../debug/DebugPanel';
import { Minimap, type MapPin } from '../debug/Minimap';
import { Overlay } from '../debug/Overlay';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { CameraRig } from '../player/CameraRig';
import { PlayerController } from '../player/PlayerController';
import { PauseMenu } from '../ui/PauseMenu';
import type { World } from '../world/World';
import { KitLibrary } from '../world/kit/KitLibrary';
import type { Level, LevelMarker } from '../world/levelTypes';
import { assertLevel } from '../world/levelValidate';
import { EventBus, type GameEvents } from './EventBus';
import { Input } from './Input';
import { Stage } from './Stage';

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
    const level = assertLevel(levelData);
    const [physics, kit] = await Promise.all([PhysicsWorld.create(), KitLibrary.load()]);
    return new Game(container, level, physics, kit);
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
  readonly minimap: Minimap | null = null;
  private mapPins: MapPin[] = [];
  readonly menu: PauseMenu;
  readonly audio = new AudioBus();
  readonly overlay = new Overlay();
  private params = new URLSearchParams(location.search);
  private shotMode: boolean;
  private debug: boolean;
  /** Set while the panel releases the mouse, so the pointer-lock handler does not open the pause menu. */
  private releasingForPanel = false;
  private time = 0;
  private acc = 0;
  private last = performance.now();
  private frame = 0;

  private constructor(
    container: HTMLElement,
    level: Level,
    readonly physics: PhysicsWorld,
    kit: KitLibrary,
  ) {
    this.shotMode = this.params.has('shot') || this.params.has('cam');
    const d = this.params.get('debug');
    this.debug = d !== null && d !== '0' && d !== 'false';
    this.stage = new Stage(container, level, kit, { preset: this.params.get('preset'), biome: this.params.get('biome'), preserveDrawingBuffer: this.shotMode });
    ({ renderer: this.renderer, scene: this.scene, camera: this.camera, sun: this.sun, post: this.post, art: this.art, world: this.world } = this.stage);
    this.scene.add(physics.debugLines);
    this.art.onPresetChanged((name) => this.events.emit('art:presetChanged', { name }));

    this.input = new Input(this.renderer.domElement);
    this.player = new PlayerController(physics, this.input, this.events, this.world.fields);
    this.rig = new CameraRig(this.camera, this.input, this.player);
    this.loadPhysics();
    this.events.on('player:landed', (e) => this.rig.onLanded(e.speed));
    if (config.audio.enabled) new Footsteps(this.audio, this.events);

    if (this.debug) {
      const map = (this.minimap = new Minimap(this.world));
      this.mapPins = levelPins(level);
      this.panel = new DebugPanel(this.art, {
        syncConfig: () => this.syncConfig(),
        freeFly: { get: () => this.rig.mode === 'free', set: (on) => this.setFreeFly(on) },
        stats: { get: () => this.overlay.visible, set: (on) => this.overlay.setVisible(on) },
        minimap: { get: () => map.visible, set: (on) => map.setVisible(on) },
        colliders: { get: () => this.physics.debugLines.visible, set: (on) => (this.physics.debugLines.visible = on) },
      });
    }

    this.menu = new PauseMenu(this.input);
    this.menu.onVolume = (v) => this.audio.setMaster(v);
    this.menu.onResume = () => {
      if (config.audio.enabled) this.audio.ensure();
    };
    this.renderer.domElement.addEventListener('click', () => {
      if (config.audio.enabled) this.audio.ensure();
      if (!this.menu.isOpen && this.input.contexts.top !== 'menu') this.input.requestPointerLock();
    });
    document.addEventListener('pointerlockchange', () => {
      // Esc releases the pointer (the browser eats the key): treat that as pause,
      // unless the debug panel is open, where Esc just frees the mouse for it.
      const forPanel = this.releasingForPanel || !!this.panel?.visible;
      this.releasingForPanel = false;
      if (!this.input.pointerLocked && !this.menu.isOpen && !this.shotMode && !forPanel) this.menu.open('pause');
    });

    this.placeStart(level);
    if (!this.shotMode) this.menu.open('title');

    window.__game = this;
  }

  /** Spawn the player (or, in shot mode, park the free camera on the requested view). */
  private placeStart(level: Level): void {
    const markerId = this.params.get('shot');
    const spawn = level.markers.find((m) => m.kind === 'playerSpawn') ?? level.markers[0];
    if (spawn) this.spawnAt(spawn);
    if (!this.shotMode) return;
    const shot = level.markers.find((m) => m.id === markerId) ?? level.markers.find((m) => m.kind === 'vantage');
    const pitch = (config.camera.shotPitchDeg * Math.PI) / 180;
    if (shot) {
      const [x, y, z] = shot.position;
      this.rig.setFreePose(x, this.world.sampler.height(x, z) + y, z, shot.rotationY ?? 0, pitch);
    }
    const cam = this.params.get('cam')?.split(',').map(Number);
    if (cam && cam.length >= 3) {
      const [x, h, z, yaw = 0, p = config.camera.shotPitchDeg] = cam;
      this.rig.setFreePose(x, this.world.sampler.height(x, z) + h, z, yaw, (p * Math.PI) / 180);
    }
  }

  /** Put the player's feet on the ground at a marker, facing its rotation. */
  spawnAt(m: LevelMarker): void {
    const [x, , z] = m.position;
    this.player.teleport(x, this.world.sampler.height(x, z), z, m.rotationY ?? 0);
    this.player.pitch = 0;
    this.physics.updateStreaming(x, z, true);
  }

  private loadPhysics(): void {
    this.physics.load(this.world, (k) => this.world.vegetation.hullGeometry(k));
    const p = this.player.curr;
    const ground = this.world.sampler.height(p.x, p.z);
    this.player.attach(this.physics, this.world.fields, p.x, ground, p.z);
    this.physics.updateStreaming(p.x, p.z, true);
  }

  /** Debug free fly. Turning it off puts the player on the ground under the camera (unless that is deep water). */
  private setFreeFly(on: boolean): void {
    if (on === (this.rig.mode === 'free')) return;
    if (on) {
      this.rig.setMode('free');
    } else {
      const { x, z } = this.camera.position;
      const s = this.world.sampler;
      const ground = s.height(x, z);
      const deep = s.waterLevel !== null && ground < s.waterLevel - config.physics.lakeWadeDepth;
      if (!deep && this.world.fields.isPlayable(x, z)) {
        this.player.teleport(x, ground, z, this.rig.free.yaw);
        this.player.pitch = this.rig.free.pitch;
        this.physics.updateStreaming(x, z, true);
      }
      this.rig.setMode('player');
    }
    this.panel?.refreshTools();
  }

  /** Debug: put the player at a marker (leaving free fly). */
  private goTo(m: LevelMarker): void {
    this.spawnAt(m);
    if (this.rig.mode === 'free') this.rig.setMode('player');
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
    if (!panel) {
      this.digitQueue.clear();
      return;
    }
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
    if (mapKey && this.minimap) {
      this.minimap.toggle();
      panel.refreshTools();
    }
    for (let n = 1; n <= 9; n++) {
      // Number keys jump to markers (gameplay only).
      if (this.input.contexts.top === 'gameplay' && this.keyJustPressed(`Digit${n}`)) {
        const m = this.world.level.markers[n - 1];
        if (m) this.goTo(m);
      }
    }
  }

  private digitQueue = new Set<string>();
  private keyJustPressed(code: string): boolean {
    if (!this.digitQueue.has(code)) return false;
    this.digitQueue.delete(code);
    return true;
  }

  private syncConfig(): void {
    this.stage.syncConfig();
    this.player.applyControllerConfig();
  }

  start(): void {
    window.addEventListener('keydown', (e) => {
      if (e.code.startsWith('Digit') && !e.repeat) this.digitQueue.add(e.code);
    });
    this.renderer.setAnimationLoop(() => this.tick());
  }

  /** One fixed simulation step. */
  private step(dt: number): void {
    this.time += dt;
    this.art.update(dt);
    const active = this.input.contexts.top === 'gameplay' && this.rig.mode === 'player';
    this.player.fixedUpdate(dt, active);
    this.physics.step();
    this.physics.updateStreaming(this.player.curr.x, this.player.curr.z);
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

    this.rig.update(dt, alpha);
    const cam = this.camera.position;
    this.physics.updateDebug();
    this.stage.render(dt, this.time);
    if (this.minimap?.visible) {
      this.camera.getWorldDirection(_fwd);
      this.minimap.update({ x: cam.x, z: cam.z, fx: _fwd.x, fz: _fwd.z }, this.mapPins);
    }
    if (this.panel?.visible && (this.art.blending || this.frame % 30 === 0)) this.panel.refresh();
    const p = this.player;
    this.overlay.update(
      dt,
      this.renderer,
      cam,
      `trees ${this.world.vegetation.instanceCount}/${this.world.vegetation.totalInstances}  preset ${this.art.currentName}\n` +
        `speed ${p.speed.toFixed(2)} m/s  ${p.grounded ? 'grounded' : 'airborne'}  sprint ${p.sprintT.toFixed(2)}  ${p.surface}\n` +
        `bodies ${this.physics.bodyCount}  streamed colliders ${this.physics.streamedCount}  cam ${this.rig.mode}  ctx ${this.input.contexts.top}`,
    );

    this.frame++;
    if (this.frame === (this.shotMode ? 8 : 2)) window.__gameReady = true;
  }
}

const _fwd = new Vector3();

/** Map pins for a level: markers by kind, props as squares. */
export function levelPins(level: Level): MapPin[] {
  const m = config.minimap;
  return [
    ...level.props.map((p): MapPin => ({ x: p.position[0], z: p.position[2], color: m.propColor, shape: 'square' })),
    ...level.markers.map((k): MapPin => ({ x: k.position[0], z: k.position[2], color: m.markerColors[k.kind] ?? m.propColor, shape: 'arrow', yaw: k.rotationY ?? 0 })),
  ];
}
