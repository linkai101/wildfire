/**
 * The world editor (/editor), with Unity-style scene controls. Same Stage
 * (world, sky, art) as the game, plus:
 *  - camera (EditorCamera): right-drag looks and WASD/Q/E flies (right-drag + wheel
 *    sets the fly speed); Alt + left-drag orbits; middle-drag pans; wheel and
 *    Alt + right-drag zoom, within config.editor.zoomMin..zoomMax; F frames
 *  - tools: Q hand (left-drag pans), W move, E rotate, R scale; X switches the
 *    gizmo between global and local axes; hold Ctrl/Cmd while dragging to snap
 *  - click to select; place from the Add menu; undo/redo, duplicate, delete
 *  - one map at a time (?map=<id>, or the toolbar's map menu); the other maps
 *    of the world stand around it as scenery
 *  - Save is manual (Ctrl/Cmd+S or the button): it writes src/data/maps/<id>.json
 *    through the dev server (vite.config.ts), or downloads it from a production build
 *
 * Hand-placed props are drawn by EntityViews so edits show at once. The world
 * (scatter, clearances, dressing) rebuilds shortly after an edit settles.
 */
import { Box3, BoxHelper, Group, Raycaster, Sphere, Vector2, Vector3 } from 'three';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { config } from '../config';
import { Stage } from '../core/Stage';
import { Input, isTextField } from '../core/Input';
import type { ContextToken } from '../core/InputContexts';
import { CameraRig } from '../player/CameraRig';
import { Minimap, type MapPin } from '../debug/Minimap';
import { Overlay } from '../debug/Overlay';
import { KitLibrary } from '../world/kit/KitLibrary';
import { loadTownModels } from '../world/town/TownModels';
import { loadRoadKit } from '../world/RoadKitAssets';
import { propTypes } from '../world/PropRegistry';
import type { Level } from '../world/levelTypes';
import { mapUrl, type WorldContext, type WorldMapEntry } from '../world/worldDef';
import { validateLevel } from '../world/levelValidate';
import { formatLevelJson } from '../world/levelFormat';
import { EditorCamera } from './EditorCamera';
import { EntityViews } from './EntityViews';
import { EditorUI, type EditorHooks, type Space, type Tool } from './EditorUI';
import { LevelDoc, sameRef, type Entity, type EntityKind, type EntityRef } from './LevelDoc';
import { buildPalette, type PlaceTemplate } from './palette';
import { rayGround } from './groundRay';
import { Thumbnails } from './Thumbnails';

/** Which gizmo tools each kind supports (the hand tool always works). */
const TOOLS: Record<EntityKind, Tool[]> = {
  prop: ['view', 'translate', 'rotate', 'scale'],
  marker: ['view', 'translate', 'rotate'],
  trigger: ['view', 'translate', 'scale'],
  area: ['view', 'translate', 'scale'],
};

/** Last camera (pivot, distance, yaw, pitch), so a reload comes back to the same view. */
/** Last camera per map: `${CAMERA_KEY}.<mapId>`. */
const CAMERA_KEY = 'wildfire.editor.camera.v3';
const CLICK_SLOP = 4;
const DEG = Math.PI / 180;
/** Left edge of the viewport area (clear of the Hierarchy), for the stats overlay. */
const VIEWPORT_LEFT = '266px';
const VIEWPORT_TOP = '42px';

type Drag = 'orbit' | 'pan' | 'zoom';

/** What the editor opens: one map. */
export interface EditorMap {
  id: string;
  level: Level;
  /** The rest of the world, seen in the distance. */
  context: WorldContext;
  /** Every map in the world, for the map menu. */
  maps: WorldMapEntry[];
}

interface Placing {
  template: PlaceTemplate;
  ghost: Group;
  yaw: number;
  seed: number;
}

export class Editor {
  /** Edit one map (its saved level). */
  static async create(container: HTMLElement, map: EditorMap): Promise<Editor> {
    const [kit] = await Promise.all([KitLibrary.load(), loadTownModels(), loadRoadKit()]);
    return new Editor(container, map, kit);
  }

  readonly doc: LevelDoc;
  readonly stage: Stage;
  readonly input: Input;
  readonly rig: CameraRig;
  readonly cam: EditorCamera;
  readonly views: EntityViews;
  readonly gizmo: TransformControls;
  readonly ui: EditorUI;
  readonly minimap: Minimap;
  readonly overlay = new Overlay({ top: VIEWPORT_TOP, left: VIEWPORT_LEFT });
  private thumbs: Thumbnails;
  selection: EntityRef | null = null;
  tool: Tool = 'translate';
  private space: Space = 'world';
  private placing: Placing | null = null;
  private templates: PlaceTemplate[];
  private flyToken: ContextToken | null = null;
  /** Index into config.editor.flySpeeds, and wheel scroll not yet turned into a step. */
  private flySpeed = config.editor.flySpeedDefault;
  private flyWheel = 0;
  private drag: { mode: Drag; button: number } | null = null;
  private selBox: BoxHelper;
  private ray = new Raycaster();
  private mouse = new Vector2();
  private down: { x: number; y: number; gizmo: boolean } | null = null;
  private dragOffset = 0;
  private rebuildTimer = 0;
  private areasVisible = true;
  private time = 0;
  private last = performance.now();
  private lastCamSave = 0;

  readonly mapId: string;
  private maps: WorldMapEntry[];

  private constructor(container: HTMLElement, map: EditorMap, kit: KitLibrary) {
    this.mapId = map.id;
    this.maps = map.maps;
    this.doc = new LevelDoc(map.level, config.editor.historyLimit);
    this.stage = new Stage(container, this.doc.level, kit, { drawHandPlaced: false, context: map.context });
    const canvas = this.stage.canvas;
    this.input = new Input(canvas, { base: 'menu', dragLook: true });
    this.rig = new CameraRig(this.stage.camera, this.input, null);
    this.rig.freeSpeedScale = config.editor.flySpeeds[this.flySpeed];
    this.cam = new EditorCamera(this.rig, (x, z) => this.groundAt(x, z), this.doc.level.terrain.size / 2, this.doc.level.terrain.center ?? [0, 0]);
    this.views = new EntityViews(kit, () => this.stage.world);
    this.stage.scene.add(this.views.group);
    this.views.sync(this.doc);
    this.thumbs = new Thumbnails(this.stage.renderer, kit, () => this.stage.world.fields.pal);

    this.gizmo = new TransformControls(this.stage.camera, canvas);
    this.gizmo.size = 0.9;
    this.stage.scene.add(this.gizmo.getHelper());
    this.gizmo.addEventListener('dragging-changed', (e) => this.onDragging(e.value as boolean));
    this.gizmo.addEventListener('objectChange', () => this.onGizmoChange());

    this.selBox = new BoxHelper(new Group(), config.editor.selectColor);
    const bm = this.selBox.material as { depthTest: boolean; transparent: boolean };
    bm.depthTest = false;
    bm.transparent = true;
    this.selBox.visible = false;
    this.stage.scene.add(this.selBox);

    this.templates = buildPalette(Object.keys(propTypes));
    // The overview map is always on in the editor.
    this.minimap = new Minimap(this.stage.world, { corner: 'bottom-right', onPick: (x, z) => this.cam.lookAt(new Vector3(x, this.groundAt(x, z), z)) });
    this.minimap.setVisible(true);
    this.ui = new EditorUI(this.hooks());

    this.doc.onChange((c) => {
      this.views.sync(this.doc);
      if (this.selection && !this.doc.get(this.selection)) this.select(null);
      else this.attachGizmo();
      if (c.world) this.scheduleRebuild();
      this.ui.refresh();
    });

    this.bindPointer(canvas);
    window.addEventListener('keydown', (e) => this.onKey(e));
    window.addEventListener('keyup', (e) => this.onKeyUp(e));
    window.addEventListener('beforeunload', (e) => {
      if (this.doc.dirty) e.preventDefault();
    });
    this.placeCamera();
    this.ui.setStatus('Ready');
  }

  start(): void {
    this.stage.renderer.setAnimationLoop(() => this.tick());
  }

  // ---- Selection and tools ------------------------------------------------

  select(ref: EntityRef | null): void {
    if (ref && !this.doc.get(ref)) ref = null;
    this.selection = ref;
    if (ref && !TOOLS[ref.kind].includes(this.tool)) this.tool = 'translate';
    this.attachGizmo();
    this.ui?.refresh();
  }

  setTool(t: Tool): void {
    if (this.selection && !TOOLS[this.selection.kind].includes(t)) return;
    this.tool = t;
    this.attachGizmo();
    this.ui.refresh();
  }

  toggleSpace(): void {
    this.space = this.space === 'world' ? 'local' : 'world';
    this.attachGizmo();
    this.ui.refresh();
  }

  private attachGizmo(): void {
    const ref = this.selection;
    const root = this.views.root(ref);
    this.selBox.visible = !!root;
    if (root) this.selBox.setFromObject(root);
    if (!ref || !root || this.tool === 'view') {
      this.gizmo.detach();
      return;
    }
    const g = this.gizmo;
    g.attach(root);
    g.setMode(this.tool);
    g.setSpace(this.tool === 'scale' ? 'local' : this.space);
    const flat = ref.kind === 'area';
    g.showX = this.tool !== 'rotate';
    g.showZ = this.tool !== 'rotate';
    g.showY = !(flat && this.tool !== 'rotate');
  }

  /** Ctrl/Cmd held: snap moves, turns and scales to config.editor.snap steps. */
  private setSnap(on: boolean): void {
    const s = config.editor.snap;
    this.gizmo.setTranslationSnap(on ? s.move : null);
    this.gizmo.setRotationSnap(on ? s.rotateDeg * DEG : null);
    this.gizmo.setScaleSnap(on ? s.scale : null);
  }

  // ---- Edits --------------------------------------------------------------

  private onDragging(dragging: boolean): void {
    const ref = this.selection;
    const root = this.views.root(ref);
    if (!ref || !root) return;
    if (dragging) {
      this.dragOffset = root.position.y - this.groundAt(root.position.x, root.position.z);
      return;
    }
    this.doc.update(ref, (e) => this.views.readTransform(root, ref.kind, e));
  }

  /** Live constraints while dragging: follow the ground, keep uniform scale. */
  private onGizmoChange(): void {
    const ref = this.selection;
    const root = this.views.root(ref);
    if (!ref || !root) return;
    const axis = this.gizmo.axis ?? '';
    const p = root.position;
    if (this.tool === 'translate') {
      const ground = this.groundAt(p.x, p.z);
      if (ref.kind === 'area') p.y = ground;
      else if (axis.includes('Y')) this.dragOffset = p.y - ground;
      else p.y = ground + this.dragOffset;
      if (ref.kind === 'marker') this.views.fitPost(root, this.dragOffset);
    } else if (this.tool === 'scale') {
      const s = root.scale;
      const uniform = ref.kind === 'prop' || ref.kind === 'area' || (ref.kind === 'trigger' && this.doc.get({ kind: 'trigger', id: ref.id })?.shape === 'sphere');
      if (uniform) {
        const lead = axis.includes('X') ? s.x : axis.includes('Z') ? s.z : s.y;
        if (ref.kind === 'area') s.set(lead, 1, lead);
        else s.setScalar(lead);
      }
    }
    this.selBox.setFromObject(root);
  }

  private hooks(): EditorHooks {
    return {
      doc: this.doc,
      templates: this.templates,
      presets: this.stage.art.names,
      currentPreset: () => this.stage.art.currentName,
      setPreset: (n) => this.stage.art.apply(n, 1.5),
      selection: () => this.selection,
      select: (r) => this.select(r),
      frame: (r) => {
        this.select(r);
        this.focus();
      },
      tool: () => this.tool,
      setTool: (t) => this.setTool(t),
      toolAllowed: (t) => !this.selection || TOOLS[this.selection.kind].includes(t),
      space: () => this.space,
      toggleSpace: () => this.toggleSpace(),
      placing: () => this.placing?.template ?? null,
      startPlacing: (t) => this.startPlacing(t),
      cancelPlacing: () => this.cancelPlacing(),
      undo: () => this.doc.undo(),
      redo: () => this.doc.redo(),
      save: () => void this.save(),
      remove: () => this.removeSelected(),
      duplicate: () => this.duplicateSelected(),
      focus: () => this.focus(),
      areasVisible: () => this.areasVisible,
      setAreasVisible: (on) => {
        this.areasVisible = on;
        this.views.setAreasVisible(on);
        if (!on && this.selection?.kind === 'area') this.select(null);
      },
      commit: (ref, fn) => this.doc.update(ref, fn),
      rename: (ref, id) => {
        const err = this.doc.rename(ref, id);
        if (!err && sameRef(this.selection, ref)) this.select({ kind: ref.kind, id: id.trim() });
        return err;
      },
      newSeed: () => Math.floor(Math.random() * 1e6),
      thumbnail: (t) => (t.thumb ? this.thumbs.get(t.thumb) : null),
      playUrl: `${import.meta.env.BASE_URL}?debug=1&map=${this.mapId}`,
      maps: this.maps,
      currentMap: this.mapId,
      switchMap: (id) => this.switchMap(id),
      keys: KEYS.filter((k) => k.keys).map((k) => ({ keys: k.keys, label: k.label })),
    };
  }

  /** Esc: close the Add menu, else stop placing, else clear the selection. */
  escape(): void {
    if (this.ui.addOpen) this.ui.closeAdd();
    else if (this.placing) this.cancelPlacing();
    else this.select(null);
  }

  removeSelected(): void {
    if (!this.selection) return;
    const ref = this.selection;
    this.select(null);
    this.doc.remove(ref);
  }

  duplicateSelected(): void {
    if (!this.selection) return;
    const ref = this.doc.duplicate(this.selection, config.editor.duplicateOffset);
    if (ref) this.select(ref);
  }

  openAdd(): void {
    this.ui.openAdd();
  }

  // ---- Placing ------------------------------------------------------------

  private startPlacing(t: PlaceTemplate): void {
    this.cancelPlacing();
    this.select(null);
    const yaw = this.placeYaw(t);
    const ghost = this.views.build(t.kind, { ...t.make(0, 0, yaw, 0), id: 'ghost' });
    ghost.visible = false;
    this.stage.scene.add(ghost);
    this.placing = { template: t, ghost, yaw, seed: Math.floor(Math.random() * 1e6) };
    this.ui.setStatus(`Placing ${t.label}: click the ground (Shift keeps placing, Esc cancels)`, 'busy');
    this.ui.refresh();
  }

  private cancelPlacing(): void {
    if (!this.placing) return;
    this.stage.scene.remove(this.placing.ghost);
    this.placing = null;
    this.ui.setStatus('Ready');
    this.ui.refresh();
  }

  private placeYaw(t: PlaceTemplate): number {
    return t.randomYaw ? Math.random() * Math.PI * 2 : this.rig.free.yaw;
  }

  /** Move the ghost to the ground under the mouse. */
  private updateGhost(): void {
    const p = this.placing;
    if (!p) return;
    const hit = this.groundUnderMouse();
    p.ghost.visible = !!hit;
    if (!hit) return;
    const e = { ...p.template.make(hit[0], hit[2], p.yaw, p.seed), id: 'ghost' };
    this.views.applyTransform(p.ghost, p.template.kind, e);
  }

  private placeHere(keepPlacing: boolean): void {
    const p = this.placing;
    if (!p) return;
    const hit = this.groundUnderMouse();
    if (!hit) return;
    const t = p.template;
    const e = t.make(hit[0], hit[2], p.yaw, p.seed) as Entity;
    e.id = this.doc.uniqueId(t.idBase);
    const ref = this.doc.add(t.kind, e as never);
    if (keepPlacing) {
      p.yaw = this.placeYaw(t);
      p.seed = Math.floor(Math.random() * 1e6);
      this.updateGhost();
      return;
    }
    this.cancelPlacing();
    this.select(ref);
  }

  // ---- World rebuild and saving -------------------------------------------

  private scheduleRebuild(): void {
    clearTimeout(this.rebuildTimer);
    this.ui.setStatus('Updating world…', 'busy');
    this.rebuildTimer = window.setTimeout(() => this.rebuildWorld(), config.editor.rebuildDelay * 1000);
  }

  private rebuildWorld(): void {
    if (this.gizmo.dragging) return this.scheduleRebuild();
    const world = this.stage.world;
    world.level = this.doc.level;
    world.rebuild();
    this.minimap.invalidateTrees();
    this.views.sync(this.doc);
    this.ui.setStatus('Ready');
  }

  /** Open another map (reloads the page; asks first if there are unsaved changes). */
  switchMap(id: string): void {
    if (id === this.mapId) return;
    if (this.doc.dirty && !confirm(`Discard unsaved changes to ${this.mapId}?`)) {
      this.ui.refresh();
      return;
    }
    location.assign(mapUrl(location.href, id));
  }

  /** Manual save only: validate, then write maps/<id>.json (dev) or download it (production). */
  async save(): Promise<void> {
    if (!this.doc.dirty) return;
    const errors = validateLevel(this.doc.level);
    if (errors.length) {
      this.ui.setStatus(`Not saved: ${errors[0]}`, 'error');
      console.error('Level is invalid:\n  ' + errors.join('\n  '));
      return;
    }
    const text = formatLevelJson(this.doc.level);
    try {
      if (import.meta.env.DEV) {
        const res = await fetch(`${import.meta.env.BASE_URL}__editor/level?map=${encodeURIComponent(this.mapId)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: text });
        if (!res.ok) throw new Error(await res.text());
        this.ui.setStatus(`Saved src/data/maps/${this.mapId}.json`, 'ok');
      } else {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
        a.download = `${this.mapId}.json`;
        a.click();
        URL.revokeObjectURL(a.href);
        this.ui.setStatus(`Downloaded ${this.mapId}.json`, 'ok');
      }
      this.doc.markSaved();
      this.ui.refresh();
    } catch (err) {
      this.ui.setStatus(`Save failed: ${err instanceof Error ? err.message : String(err)}`, 'error');
    }
  }

  // ---- Camera -------------------------------------------------------------

  private placeCamera(): void {
    try {
      const s = JSON.parse(localStorage.getItem(`${CAMERA_KEY}.${this.mapId}`) ?? 'null') as number[] | null;
      if (s && s.length === 6 && s.every(Number.isFinite)) {
        this.cam.set(new Vector3(s[0], s[1], s[2]), s[3], s[4], s[5]);
        return;
      }
    } catch {
      /* fall through to the default view */
    }
    const m = this.doc.level.markers.find((k) => k.kind === 'playerSpawn') ?? this.doc.level.markers[0];
    const [x, , z] = m?.position ?? [0, 0, 0];
    const c = config.editor;
    const pitch = c.startPitchDeg * DEG;
    this.cam.set(new Vector3(x, this.groundAt(x, z), z), c.startHeight / Math.sin(-pitch), m?.rotationY ?? 0, pitch);
  }

  /** Frame the selection (F). */
  focus(): void {
    const root = this.views.root(this.selection);
    if (!root) return;
    const s = new Box3().setFromObject(root).getBoundingSphere(new Sphere());
    this.cam.frame(s.center, s.radius);
  }

  private startFly(): void {
    if (this.flyToken) return;
    this.flyToken = this.input.contexts.push('editor');
    this.flyWheel = 0;
    this.stage.canvas.style.cursor = 'grabbing';
  }

  private stopFly(): void {
    if (!this.flyToken) return;
    this.input.contexts.pop(this.flyToken);
    this.flyToken = null;
    this.input.flush();
    this.stage.canvas.style.cursor = '';
  }

  // ---- Input --------------------------------------------------------------

  private bindPointer(canvas: HTMLCanvasElement): void {
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    // Releasing the right button over a panel after a fly must not open the browser menu.
    window.addEventListener('contextmenu', (e) => {
      if (this.flyToken) e.preventDefault();
    });
    canvas.addEventListener('pointerdown', (e) => {
      this.setMouse(e);
      // A focused field (Inspector number, time-of-day select) would swallow WASD as typing.
      const focused = document.activeElement;
      if (focused instanceof HTMLElement && focused !== document.body) focused.blur();
      const startDrag = (mode: Drag) => {
        canvas.setPointerCapture(e.pointerId);
        this.drag = { mode, button: e.button };
        canvas.style.cursor = mode === 'pan' ? 'grab' : mode === 'orbit' ? 'move' : 'ns-resize';
      };
      if (e.button === 1) {
        e.preventDefault(); // no autoscroll
        return startDrag('pan');
      }
      if (e.button === 2) {
        if (this.placing) return this.cancelPlacing();
        if (e.altKey) return startDrag('zoom');
        canvas.setPointerCapture(e.pointerId);
        return this.startFly();
      }
      if (e.button !== 0) return;
      if (e.altKey) return startDrag('orbit');
      if (this.placing) return this.placeHere(e.shiftKey);
      if (this.tool === 'view') return startDrag('pan');
      // The gizmo has already seen this event (it registered first).
      this.down = { x: e.clientX, y: e.clientY, gizmo: this.gizmo.dragging || this.gizmo.axis !== null };
    });
    canvas.addEventListener('pointermove', (e) => {
      this.setMouse(e);
      // A second button pressed during a drag arrives here, not as pointerdown,
      // and a release can be missed (outside the window): follow the button state.
      if (!this.flyToken && e.button === 2 && e.buttons & 2 && !this.drag && !this.placing) this.startFly();
      else if (this.flyToken && !(e.buttons & 2)) this.stopFly();
      const d = this.drag;
      if (d) {
        const cam = this.stage.camera;
        if (d.mode === 'orbit') this.cam.orbit(e.movementX, e.movementY);
        else if (d.mode === 'pan') this.cam.pan(e.movementX, e.movementY, canvas.clientHeight, cam.fov);
        else this.cam.zoom((e.movementX - e.movementY) * config.editor.dragZoomPerPixel);
        return;
      }
      if (this.placing) this.updateGhost();
    });
    canvas.addEventListener('pointerup', (e) => {
      if (this.drag && this.drag.button === e.button) {
        this.drag = null;
        canvas.style.cursor = '';
        return;
      }
      if (e.button === 2) return this.stopFly();
      const d = this.down;
      this.down = null;
      if (e.button !== 0 || !d || d.gizmo) return;
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > CLICK_SLOP) return;
      this.setMouse(e);
      this.ray.setFromCamera(this.mouse, this.stage.camera);
      this.select(this.views.pick(this.ray));
    });
    canvas.addEventListener('lostpointercapture', (e) => {
      if (!(e.buttons & 2)) this.stopFly();
    });
    window.addEventListener('blur', () => {
      this.stopFly();
      this.drag = null;
      this.setSnap(false);
    });
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const notches = wheelNotches(e);
        if (this.flyToken) {
          // Right-drag + wheel: one fly-speed step per notch (trackpad scroll adds up to notches).
          this.flyWheel += notches;
          const steps = Math.trunc(this.flyWheel + Math.sign(this.flyWheel) * 1e-6);
          if (steps === 0) return;
          this.flyWheel -= steps;
          this.setFlySpeed(this.flySpeed - steps);
          return;
        }
        this.cam.zoom(-notches * config.editor.wheelZoom);
      },
      { passive: false },
    );
  }

  private setFlySpeed(index: number): void {
    const speeds = config.editor.flySpeeds;
    this.flySpeed = Math.max(0, Math.min(speeds.length - 1, index));
    this.rig.freeSpeedScale = speeds[this.flySpeed];
    this.ui.setStatus(`Fly speed ×${this.rig.freeSpeedScale}`);
  }

  private onKey(e: KeyboardEvent): void {
    if (e.key === 'Control' || e.key === 'Meta') this.setSnap(true);
    if (isTextField(e.target) || this.flyToken) return;
    if (this.ui.addOpen && e.code !== 'Escape') return;
    const mod = e.metaKey || e.ctrlKey;
    for (const k of KEYS) {
      if (!k.codes.includes(e.code) || !!k.mod !== mod || (k.shift !== undefined && k.shift !== e.shiftKey)) continue;
      e.preventDefault();
      k.run(this);
      return;
    }
  }

  private onKeyUp(e: KeyboardEvent): void {
    if (e.key === 'Control' || e.key === 'Meta') this.setSnap(false);
  }

  private setMouse(e: PointerEvent): void {
    const r = this.stage.canvas.getBoundingClientRect();
    this.mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  }

  private groundUnderMouse(): [number, number, number] | null {
    this.ray.setFromCamera(this.mouse, this.stage.camera);
    const o = this.ray.ray.origin;
    const d = this.ray.ray.direction;
    const s = this.stage.world.sampler;
    const c = config.editor;
    return rayGround((x, z) => s.height(x, z), [o.x, o.y, o.z], [d.x, d.y, d.z], c.rayStep, c.rayRange);
  }

  private groundAt(x: number, z: number): number {
    return this.stage.world.sampler.height(x, z);
  }

  /** Map pins from the document: dressing areas and triggers (props and markers are not pinned). */
  private pins(): MapPin[] {
    const sel = this.selection;
    const is = (kind: EntityKind, id: string) => sel?.kind === kind && sel.id === id;
    const out: MapPin[] = [];
    const l = this.doc.level;
    if (this.areasVisible) {
      for (const a of l.dressing?.areas ?? []) out.push({ x: a.center[0], z: a.center[1], color: config.editor.areaColor, shape: 'circle', radius: a.radius, selected: is('area', a.id) });
    }
    for (const t of l.triggers) out.push({ x: t.position[0], z: t.position[2], color: config.editor.triggerColor, shape: 'square', selected: is('trigger', t.id) });
    return out;
  }

  // ---- Frame --------------------------------------------------------------

  private tick(): void {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.time += dt;
    const i = this.input;
    if (i.pressed('toggleStats')) this.overlay.toggle();
    // The minimap stays on in the editor; drop the other debug presses.
    i.pressed('toggleMinimap');
    i.pressed('toggleDebugPanel');
    this.stage.art.update(dt);
    this.rig.update(dt, 1);
    this.cam.update(dt, !!this.flyToken);
    this.stage.camera.position.copy(this.rig.free.pos);
    this.stage.render(dt, this.time);
    if (this.ui.addOpen) this.thumbs.pump();
    const cam = this.stage.camera;
    const fwd = cam.getWorldDirection(_fwd);
    this.minimap.update({ x: cam.position.x, z: cam.position.z, fx: fwd.x, fz: fwd.z, focus: { x: this.cam.pivot.x, z: this.cam.pivot.z } }, this.pins());
    this.overlay.update(dt, this.stage.renderer, cam.position, `zoom ${this.cam.distance.toFixed(1)} m  fly ×${this.rig.freeSpeedScale}  tool ${this.tool}`);
    if (now - this.lastCamSave > 1000) {
      this.lastCamSave = now;
      const { pivot, distance } = this.cam;
      const f = this.rig.free;
      localStorage.setItem(`${CAMERA_KEY}.${this.mapId}`, JSON.stringify([pivot.x, pivot.y, pivot.z, distance, f.yaw, f.pitch].map((v) => Math.round(v * 1000) / 1000)));
    }
  }
}

const _fwd = new Vector3();

/** Editor shortcuts (data, shown in the Inspector's help). `mod` is Cmd on macOS, Ctrl elsewhere. */
const KEYS: { codes: string[]; keys: string; label: string; mod?: boolean; shift?: boolean; run(ed: Editor): void }[] = [
  { codes: [], keys: 'Right-drag', label: 'Look; WASD, Q/E fly', run: () => {} },
  { codes: [], keys: 'Right-drag + wheel', label: 'Fly speed (steps)', run: () => {} },
  { codes: [], keys: 'Alt + left-drag', label: 'Orbit around the pivot', run: () => {} },
  { codes: [], keys: 'Middle-drag', label: 'Pan', run: () => {} },
  { codes: [], keys: 'Wheel', label: 'Zoom', run: () => {} },
  { codes: [], keys: 'Click', label: 'Select', run: () => {} },
  { codes: [], keys: 'Minimap click', label: 'Look there', run: () => {} },
  { codes: ['KeyQ'], keys: 'Q W E R', label: 'Hand, move, rotate, scale', run: (ed) => ed.setTool('view') },
  { codes: ['KeyW'], keys: '', label: '', run: (ed) => ed.setTool('translate') },
  { codes: ['KeyE'], keys: '', label: '', run: (ed) => ed.setTool('rotate') },
  { codes: ['KeyR'], keys: '', label: '', run: (ed) => ed.setTool('scale') },
  { codes: ['KeyX'], keys: 'X', label: 'Global / local gizmo axes', run: (ed) => ed.toggleSpace() },
  { codes: [], keys: 'Ctrl/⌘ + drag', label: 'Snap to steps while dragging the gizmo', run: () => {} },
  { codes: ['KeyF'], keys: 'F', label: 'Frame the selection', run: (ed) => ed.focus() },
  { codes: ['KeyA'], shift: true, keys: 'Shift A', label: 'Add menu', run: (ed) => ed.openAdd() },
  { codes: ['Delete', 'Backspace'], keys: 'Delete', label: 'Delete the selection', run: (ed) => ed.removeSelected() },
  { codes: ['KeyD'], mod: true, keys: '⌘/Ctrl D', label: 'Duplicate', run: (ed) => ed.duplicateSelected() },
  { codes: ['KeyZ'], mod: true, shift: false, keys: '⌘/Ctrl Z', label: 'Undo', run: (ed) => ed.doc.undo() },
  { codes: ['KeyZ'], mod: true, shift: true, keys: '⌘/Ctrl Shift Z', label: 'Redo', run: (ed) => ed.doc.redo() },
  { codes: ['KeyY'], mod: true, keys: '', label: '', run: (ed) => ed.doc.redo() },
  { codes: ['KeyS'], mod: true, keys: '⌘/Ctrl S', label: 'Save the map', run: (ed) => void ed.save() },
  { codes: ['Escape'], keys: 'Esc', label: 'Close menu / cancel placing / clear selection', run: (ed) => ed.escape() },
  { codes: [], keys: 'F3', label: 'Stats overlay', run: () => {} },
];

/** Wheel distance in notches: 100 px of scroll is one mouse-wheel notch; one event is at most one notch. */
function wheelNotches(e: WheelEvent): number {
  const px = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaMode === 2 ? e.deltaY * 800 : e.deltaY;
  return Math.max(-1, Math.min(1, px / 100));
}
