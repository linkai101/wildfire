/**
 * The scene editor (dev only: ?edit, or ?edit=<scene id>). It runs in the
 * game, over the real world, laid out like a design tool, in floating
 * panels: the scene, undo and the waypoints in order on the left; problems,
 * Save, Play and what is selected on the right (a waypoint's dialog
 * included), and the tools at the bottom. The waypoints are pins in the view, joined
 * by the route, to select and drag (snapping onto the scene's path); a new
 * one is added from the Add menu (or N), by how the player reaches it, then
 * a click where it goes. Undo; saving to src/data/scenes/<id>.json (through
 * the dev server, vite.config.ts); play from the start or any waypoint,
 * then Esc back.
 *
 * The view is a map, looking straight down (config.editorMap): drag to
 * move it, the wheel zooms toward the pointer, F fits the scene. 👁 on a
 * waypoint goes to its eye view: what the player sees there, aimed as the
 * scene would; drag to look around, and "Aim look here" sets where the view
 * is turned to at that waypoint. ◀ Map (or Esc) goes back.
 */
import { Raycaster, Vector2 } from 'three';
import { config } from '../config';
import type { EditorHook, Game } from '../core/Game';
import type { Route } from '../story/guide';
import type { Vec2 } from '../story/pathProgress';
import { RadioQueue } from '../story/radio';
import type { SceneStart } from '../story/scene';
import { fireScenes } from '../fire/fireScenes';
import { OTHER_TARGETS, formatScene, validateScene, type SceneFile, type Talk, type WorldRefs } from '../story/sceneFile';
import { sceneFromFile, sceneRoute } from '../story/sceneScript';
import { sceneFiles } from '../story/scenes';
import { Subtitles } from '../ui/Subtitles';
import { rayGround } from './groundRay';
import { leftPanel, rightPanel, type EditorCtx, type Selection } from './PanelViews';
import { History, insertWaypoint, moveWaypoint, newScene, removeWaypoint, waypointView as viewAt, type Reach } from './sceneEdit';
import { SceneOverlay, type Handle } from './SceneOverlay';
import { icon } from './icons';
import { GAP, LEFT, RIGHT, STYLE, button, h, select } from './ui';

/** The paths a scene can follow (for now, the lookout trail). */
const SCENE_PATHS = ['trail_main'];

/** A press that moves less than this (px) is a click. */
const CLICK = 4;

const REACH: { reach: Reach; label: string; help: string }[] = [
  { reach: 'walk', label: 'Walk to it', help: 'The player is walked there' },
  { reach: 'free', label: 'Free walk to it', help: 'The player walks there themselves' },
  { reach: 'cut', label: 'Cut to it', help: 'A fade, and the player is there' },
];

const isField = (t: EventTarget | null) => t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement;

export class SceneEditor implements EditorHook {
  private file!: SceneFile;
  private saved = '';
  private history!: History;
  private files = new Map<string, SceneFile>(sceneFiles.map((f) => [f.id, structuredClone(f)]));
  private sel: Selection = null;
  private mode: 'edit' | 'play' = 'edit';
  /** Adding a waypoint: how the player reaches it; the next click on the ground puts it there. */
  private placing: Reach | null = null;
  private errors: string[] = [];
  private overlayDirty = true;
  private route: Route | null = null;
  private pose: { x: number; y: number; z: number; yaw: number; pitch: number } | null = null;
  private preview: { radio: RadioQueue; subs: Subtitles; quiet: number } | null = null;

  /** The map (looking down) or the eye view at a waypoint; the map's camera kept while in the eye view. */
  private view: 'map' | 'eye' = 'map';
  private eyeAt = 0;
  private mapPose: { x: number; y: number; z: number } | null = null;
  /** The height of the ground the map is measured against (for pan and zoom). */
  private plane = 0;
  /** A press on the view: where it started and last was, and whether it has moved (a drag) or not (a click). */
  private down: { x: number; y: number; lx: number; ly: number; button: number; moved: boolean } | null = null;
  private mouse: { x: number; y: number } | null = null;

  private paths: string[];
  private presets: string[];
  private fires: string[];
  private spots: string[];
  private triggers: string[];
  private refs: WorldRefs;
  private root: HTMLDivElement;
  /** The tools, floating at the bottom. */
  private tools: HTMLDivElement;
  private left: HTMLDivElement;
  private leftHead: HTMLDivElement;
  private leftBody: HTMLDivElement;
  private right: HTMLDivElement;
  private rightHead: HTMLDivElement;
  private rightBody: HTMLDivElement;
  private layer: HTMLDivElement;
  private banner: HTMLDivElement;
  private cross: HTMLDivElement;
  private pop: HTMLDivElement | null = null;
  private overlay: SceneOverlay;
  private ray = new Raycaster();

  constructor(
    private game: Game,
    id: string | null,
  ) {
    this.paths = SCENE_PATHS.filter((id) => game.level.paths.some((p) => p.id === id));
    this.presets = game.art.names;
    this.fires = fireScenes.map((f) => f.id);
    this.spots = game.level.markers.filter((m) => m.kind === 'vehicleSpot').map((m) => m.id);
    this.triggers = [
      ...game.level.triggers.filter((t) => t.tags.includes('interact')).map((t) => t.id),
      ...OTHER_TARGETS,
    ];
    const actorSpots = new Set(game.level.markers.filter((m) => m.kind === 'actorSpawn').map((m) => m.id));
    this.refs = { paths: new Set(this.paths), presets: new Set(this.presets), fires: new Set(this.fires), spots: new Set(this.spots), triggers: new Set(this.triggers), actorSpots };

    document.head.append(h('style', { text: STYLE }));
    this.root = h('div', { class: 'se-ui' });
    this.tools = h('div', { class: 'se-tools' });
    this.leftHead = h('div', { class: 'se-head' });
    this.leftBody = h('div', { class: 'se-panel-body' });
    this.left = h('div', { class: 'se-left' }, this.leftHead, this.leftBody);
    this.rightHead = h('div', { class: 'se-head' });
    this.rightBody = h('div', { class: 'se-panel-body' });
    this.right = h('div', { class: 'se-right' }, this.rightHead, this.rightBody);
    this.layer = h('div', { class: 'se-layer' });
    this.banner = h('div', { class: 'se-banner se-hide' });
    this.cross = h('div', { class: 'se-cross se-hide' });
    this.root.append(this.layer, this.cross, this.left, this.right, this.tools, this.banner);
    document.body.append(this.root);
    this.overlay = new SceneOverlay(game.scene, this.layer, {
      height: (x, z) => game.story.surface(x, z),
      press: (hd, e) => this.press(hd, e),
    });
    game.rig.freeControls = false;

    this.bindInput();
    game.story.stopNow();
    const first = (id && this.files.get(id)) || this.files.values().next().value;
    const p = game.rig.free.pos;
    this.load(first ?? newScene('new', 'New scene', [r1(p.x), r1(p.z)]), !!first);
    this.frameStart();
  }

  // --- EditorHook ---------------------------------------------------------

  get ownsClicks(): boolean {
    return this.mode === 'edit';
  }

  pointerChanged(locked: boolean): boolean {
    if (this.mode === 'play' && !locked) this.backToEdit();
    return true;
  }

  frame(dt: number): void {
    if (this.mode !== 'edit') return;
    if (this.overlayDirty) {
      this.overlayDirty = false;
      this.route = sceneRoute(this.file, (pid) => this.game.story.path(pid), this.height).route;
      this.overlay.rebuild(this.file, this.route, this.sel?.kind === 'wp' ? this.sel.index : -1);
    }
    if (this.placing && this.mouse) {
      const g = this.groundAt(this.mouse);
      this.overlay.ghost(g ? this.snap(g) : null, String(this.insertAt() + 1));
    }
    this.overlay.frame(this.game.camera);
    const p = this.preview;
    if (p) {
      p.radio.update(dt);
      const v = p.radio.view;
      p.subs.show(v ? { view: v, activity: p.radio.activity } : null);
      p.quiet = p.radio.idle ? p.quiet + dt : 0;
      if (p.quiet > 1) this.stopPreview();
    }
  }

  // --- The camera ---------------------------------------------------------

  private height = (x: number, z: number) => this.game.story.surface(x, z);

  private pointAt(ex: number, ey: number, ez: number, ax: number, ay: number, az: number): void {
    this.game.rig.setFreePose(ex, ey, ez, Math.atan2(-(ax - ex), -(az - ez)), Math.atan2(ay - ey, Math.hypot(ax - ex, az - ez)));
  }

  /** The map's camera, straight down (north, -Z, up). */
  private mapAt(x: number, y: number, z: number): void {
    this.game.rig.setFreePose(x, y, z, 0, -Math.PI / 2 + 1e-4);
  }

  /** Metres of ground per screen pixel on the map. */
  private get scale(): number {
    const cam = this.game.camera;
    return (Math.max(1, this.game.rig.free.pos.y - this.plane) * 2 * Math.tan((cam.fov * Math.PI) / 360)) / window.innerHeight;
  }

  /** The middle of the view between the panels, as an offset (px) from the middle of the window. */
  private get viewMiddle(): number {
    return GAP + LEFT + (window.innerWidth - 2 * GAP - LEFT - RIGHT) / 2 - window.innerWidth / 2;
  }

  /** The map, fitted to the scene's waypoints between the panels (not where they look, which can be far off). */
  private frameStart(): void {
    const c = config.editorMap;
    const pts = this.file.waypoints.map((w) => w.at);
    const xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1]);
    const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const wide = Math.max(120, window.innerWidth - 4 * GAP - LEFT - RIGHT), high = Math.max(120, window.innerHeight - 2 * GAP - c.toolbar);
    const k = Math.max(((x1 - x0) * c.fit) / wide, ((z1 - z0) * c.fit) / high, c.fitMin / wide);
    this.plane = this.height(cx, cz);
    const above = Math.min(c.maxAbove, (k * window.innerHeight) / (2 * Math.tan((this.game.camera.fov * Math.PI) / 360)));
    this.view = 'map';
    this.mapPose = null;
    this.mapAt(cx - this.viewMiddle * k, this.plane + above, cz);
    this.renderTools();
  }

  /** The eye view at waypoint `i`: where the player stands there, looking where the scene would aim the view. */
  private viewFrom(i: number): void {
    if (this.view === 'map') {
      const p = this.game.rig.free.pos;
      this.mapPose = { x: p.x, y: p.y, z: p.z };
    }
    this.view = 'eye';
    this.eyeAt = i;
    if (!(this.sel?.kind === 'wp' && this.sel.index === i)) this.select({ kind: 'wp', index: i });
    const v = viewAt(this.file, i, (pid) => this.game.story.path(pid), this.height);
    this.pointAt(...v.eye, ...v.at);
    this.renderTools();
  }

  /** Back to the map, where it was. */
  private toMap(): void {
    if (this.view === 'map') return;
    const p = this.mapPose;
    if (!p) return this.frameStart();
    this.view = 'map';
    this.mapAt(p.x, p.y, p.z);
    this.renderTools();
  }

  /** Turn the eye view to where it looks now: the waypoint's look is the ground (or the far point) in the middle. */
  private aimHere(): void {
    const w = this.file.waypoints[this.eyeAt];
    if (!w) return;
    const f = this.game.rig.free, far = config.editorMap.aimFar;
    const dir: [number, number, number] = [-Math.sin(f.yaw) * Math.cos(f.pitch), Math.sin(f.pitch), -Math.cos(f.yaw) * Math.cos(f.pitch)];
    const eye: [number, number, number] = [f.pos.x, f.pos.y, f.pos.z];
    const hit = rayGround(this.height, eye, dir, 1, far) ?? [eye[0] + dir[0] * far, eye[1] + dir[1] * far, eye[2] + dir[2] * far];
    w.look = [r1(hit[0]), r1(Math.max(0, hit[1] - this.height(hit[0], hit[2]))), r1(hit[2])];
    this.select({ kind: 'wp', index: this.eyeAt });
    this.changed(true);
    this.flash(`Waypoint ${this.eyeAt + 1} now looks here.`);
  }

  private resetAim(): void {
    const w = this.file.waypoints[this.eyeAt];
    if (!w?.look) return;
    delete w.look;
    this.changed(true);
    this.viewFrom(this.eyeAt);
  }

  /** Where the mouse points on the ground. */
  private groundAt(e: { x: number; y: number }): Vec2 | null {
    const cam = this.game.camera;
    this.ray.setFromCamera(new Vector2((e.x / window.innerWidth) * 2 - 1, -(e.y / window.innerHeight) * 2 + 1), cam);
    const o = this.ray.ray.origin, d = this.ray.ray.direction;
    const hit = rayGround(this.height, [o.x, o.y, o.z], [d.x, d.y, d.z], 1, 3000);
    return hit ? [hit[0], hit[2]] : null;
  }

  /** The ground in the middle of the view between the panels (or under the camera). */
  private groundAhead(): Vec2 {
    const g = this.groundAt({ x: window.innerWidth / 2 + this.viewMiddle, y: window.innerHeight / 2 });
    const p = this.game.rig.free.pos;
    return g ? [r1(g[0]), r1(g[1])] : [r1(p.x), r1(p.z)];
  }

  /** A point for a waypoint: onto the scene's path when it is close. */
  private snap([x, z]: Vec2): Vec2 {
    const track = this.file.path ? this.game.story.path(this.file.path) : null;
    if (track) {
      const on = track.project(x, z);
      if (on.d <= config.editorMap.snap) {
        const q = track.at(on.s);
        return [r1(q.x), r1(q.z)];
      }
    }
    return [r1(x), r1(z)];
  }

  // --- The scene being edited ---------------------------------------------

  private get dirty(): boolean {
    return formatScene(this.file) !== this.saved;
  }

  private load(f: SceneFile, fromDisk: boolean): void {
    this.file = structuredClone(f);
    this.saved = fromDisk ? formatScene(f) : '';
    this.history = new History(JSON.stringify(this.file));
    this.sel = null;
    this.cancelPlacing();
    window.history.replaceState(null, '', `?edit=${this.file.id}`);
    this.validate();
    this.overlayDirty = true;
    this.render();
  }

  private validate(): void {
    this.errors = validateScene(this.file, { ...this.refs, scenes: new Set(this.files.keys()) });
  }

  private get ctx(): EditorCtx {
    const self = this;
    return {
      file: this.file,
      paths: this.paths,
      presets: this.presets,
      fires: this.fires,
      spots: this.spots,
      triggers: this.triggers,
      scenes: [...this.files.values()].map((f) => ({ id: f.id, title: f.title })),
      get sel() {
        return self.sel;
      },
      select: (s) => this.select(s),
      changed: (structural) => this.changed(structural),
      preview: (t) => this.startPreview(t),
      viewFrom: (i) => this.viewFrom(i),
      playFrom: (i) => this.play({ waypoint: i }),
      remove: (i) => this.removeAt(i),
      move: (from, to) => {
        moveWaypoint(this.file, from, to);
        if (this.sel?.kind === 'wp' && this.sel.index === from) this.sel = { kind: 'wp', index: to };
        this.changed(true);
      },
      lookSpot: (i) => {
        const r = this.route;
        if (!r) return this.file.waypoints[i].at;
        const q = r.track.at(r.at[i] + 25);
        return [r1(q.x), r1(q.z)];
      },
    };
  }

  private select(s: Selection): void {
    this.sel = s;
    this.overlayDirty = true;
    this.render();
  }

  private removeAt(i: number): void {
    if (this.file.waypoints.length <= 1) return;
    if (this.view === 'eye' && this.eyeAt === i) this.toMap();
    else if (this.eyeAt > i) this.eyeAt--;
    removeWaypoint(this.file, i);
    this.sel = null;
    this.changed(true);
  }

  /** Something was edited: validate, remember it for undo, redraw (and rebuild the sidebars if structural). */
  private changed(structural = false): void {
    this.validate();
    this.history.push(JSON.stringify(this.file));
    this.overlayDirty = true;
    if (structural) this.render();
    else this.renderTop();
  }

  private undo(redo = false): void {
    const s = redo ? this.history.redo() : this.history.undo();
    if (s === null) return;
    this.file = JSON.parse(s) as SceneFile;
    if (this.sel?.kind === 'wp' && this.sel.index >= this.file.waypoints.length) this.sel = null;
    if (this.view === 'eye' && this.eyeAt >= this.file.waypoints.length) this.toMap();
    this.validate();
    this.overlayDirty = true;
    this.render();
  }

  // --- The panels ---------------------------------------------------------

  private render(): void {
    this.renderTop();
    const keep = (el: HTMLElement) => el.querySelector('.se-scroll')?.scrollTop ?? 0;
    const [ls, rs] = [keep(this.left), keep(this.right)];
    const ctx = this.ctx;
    this.leftBody.replaceChildren(...leftPanel(ctx));
    this.rightBody.replaceChildren(rightPanel(ctx));
    const put = (el: HTMLElement, v: number) => {
      const s = el.querySelector('.se-scroll');
      if (s) s.scrollTop = v;
    };
    put(this.left, ls);
    put(this.right, rs);
  }

  private renderTop(): void {
    const f = this.file;
    const ids = [...this.files.keys()];
    if (!ids.includes(f.id)) ids.push(f.id);
    const errs = this.errors;
    const status = h('span', { class: `se-status ${errs.length ? 'bad' : 'ok'}`, title: errs.length ? 'Click for the problems' : 'Checked against the world' }, icon(errs.length ? 'warn' : 'check'), errs.length ? `${errs.length} problem${errs.length > 1 ? 's' : ''}` : 'Valid');
    if (errs.length) status.addEventListener('click', () => this.openPop(status, h('div', { class: 'se-pop-errors' }, ...errs.map((e) => h('div', { text: e })))));
    this.leftHead.replaceChildren(
      select(f.id, [...ids.map((i) => ({ value: i, label: i === f.id ? `${i}${this.dirty ? ' •' : ''}` : i })), { value: '+new', label: '+ New scene…' }], (v) => this.switchScene(v), { class: 'se-grow se-scene', title: 'The scene' }),
      button('', () => this.undo(), { kind: 'icon', icon: 'undo', title: 'Undo (Ctrl+Z)', disabled: !this.history.canUndo }),
      button('', () => this.undo(true), { kind: 'icon', icon: 'redo', title: 'Redo (Ctrl+Shift+Z)', disabled: !this.history.canRedo }),
    );
    this.rightHead.replaceChildren(
      status,
      h('span', { class: 'se-grow' }),
      button('Save', () => void this.save(), { kind: 'on', disabled: !this.dirty, title: 'Save to src/data/scenes (Ctrl+S)' }),
      button('Play', () => this.play(), { kind: 'primary', icon: 'play', title: 'Play the scene from the start (Esc comes back)' }),
    );
    this.renderTools();
  }

  /** The toolbar: on the map, adding and fitting; in the eye view, aiming and going back. */
  private renderTools(): void {
    const eye = this.view === 'eye';
    this.cross.classList.toggle('se-hide', !eye);
    document.body.classList.toggle('se-map', !eye);
    if (eye) {
      const k = this.eyeAt, n = this.file.waypoints.length, w = this.file.waypoints[k];
      this.tools.replaceChildren(
        button('Map', () => this.toMap(), { icon: 'map', title: 'Back to the map (Esc). Drag the view to look around.' }),
        h('span', { class: 'se-sep' }),
        button('', () => this.viewFrom(k - 1), { kind: 'icon', icon: 'left', title: 'The waypoint before ([)', disabled: k <= 0 }),
        h('span', { class: 'se-tool-label', text: `Waypoint ${k + 1}` }),
        button('', () => this.viewFrom(k + 1), { kind: 'icon', icon: 'right', title: 'The waypoint after (])', disabled: k >= n - 1 }),
        h('span', { class: 'se-sep' }),
        button('Aim here', () => this.aimHere(), { icon: 'aim', title: 'Turn the view at this waypoint to what is under the crosshair' }),
        button('', () => this.resetAim(), { kind: 'icon', icon: 'reset', disabled: !w?.look, title: 'Reset the aim: the view looks down the way ahead' }),
        h('span', { class: 'se-sep' }),
        button('Play from here', () => this.play({ waypoint: k }), { kind: 'primary', icon: 'play', title: 'Play the scene from this waypoint (Esc comes back)' }),
      );
      for (const b of this.tools.querySelectorAll('button')) b.classList.add('se-tool');
      return;
    }
    const add = button('Waypoint', () => this.openAddMenu(add), { icon: 'plus', title: 'Add a waypoint (N), after the one selected' });
    add.classList.add('se-tool');
    if (this.placing) add.classList.add('on');
    const fit = button('', () => this.frameStart(), { kind: 'icon', icon: 'fit', title: 'Fit the scene in the view (F). Drag to move the map; the wheel zooms.' });
    fit.classList.add('se-tool');
    const s = this.sel?.kind === 'wp' ? this.sel.index : -1;
    this.tools.replaceChildren(
      add,
      fit,
      ...(s >= 0
        ? [
            h('span', { class: 'se-sep' }),
            h('span', { class: 'se-tool-label', text: `Waypoint ${s + 1}` }),
            button('Player view', () => this.viewFrom(s), { icon: 'eye', title: 'See what the player sees here' }),
            button('Play from here', () => this.play({ waypoint: s }), { kind: 'primary', icon: 'play', title: 'Play the scene from this waypoint (Esc comes back)' }),
          ]
        : []),
    );
    for (const b of this.tools.querySelectorAll('button')) b.classList.add('se-tool');
  }

  /** A popover by `anchor` (under it, or over it near the bottom of the screen); a click anywhere else closes it. */
  private openPop(anchor: HTMLElement, content: HTMLElement): void {
    this.closePop();
    const r = anchor.getBoundingClientRect();
    const pop = h('div', { class: 'se-pop' }, content);
    this.root.append(pop);
    const ph = pop.offsetHeight, pw = pop.offsetWidth;
    pop.style.top = `${r.bottom + 8 + ph > window.innerHeight ? r.top - 8 - ph : r.bottom + 8}px`;
    pop.style.left = `${Math.max(8, Math.min(window.innerWidth - pw - 8, r.left))}px`;
    this.pop = pop;
    setTimeout(() => window.addEventListener('mousedown', this.popAway, true));
  }

  private popAway = (e: MouseEvent) => {
    if (this.pop && !this.pop.contains(e.target as Node)) this.closePop();
  };

  private closePop(): void {
    this.pop?.remove();
    this.pop = null;
    window.removeEventListener('mousedown', this.popAway, true);
  }

  /** Where a waypoint added now goes: after the waypoint selected, else last. */
  private insertAt(): number {
    return this.sel?.kind === 'wp' ? this.sel.index + 1 : this.file.waypoints.length;
  }

  private openAddMenu(anchor: HTMLElement): void {
    const n = this.insertAt();
    const items = REACH.map((r) => {
      const it = h('div', { class: 'se-pop-item', title: r.help }, h('span', { class: 'se-dot-ico', style: `background:${{ walk: '#a6e3a0', free: '#ffc47a', cut: '#ff8a7a' }[r.reach]}` }, icon(r.reach)), h('span', { class: 'se-grow', text: r.label }));
      it.addEventListener('click', () => {
        this.closePop();
        this.startPlacing(r.reach);
      });
      return it;
    });
    this.openPop(anchor, h('div', {}, h('div', { class: 'se-sub', style: 'margin:2px 8px 6px', text: `Waypoint ${n + 1}` }), ...items));
  }

  private startPlacing(reach: Reach): void {
    this.toMap();
    this.placing = reach;
    document.body.classList.add('se-placing');
    this.banner.textContent = `Click the map for waypoint ${this.insertAt() + 1} · Esc cancels`;
    this.banner.classList.remove('se-hide');
    this.renderTop();
  }

  private cancelPlacing(): void {
    if (!this.placing) return;
    this.placing = null;
    document.body.classList.remove('se-placing');
    this.overlay.ghost(null);
    this.banner.classList.add('se-hide');
    this.renderTop();
  }

  private place(at: Vec2): void {
    const reach = this.placing!;
    const k = insertWaypoint(this.file, this.insertAt() - 1, this.snap(at), reach);
    this.cancelPlacing();
    this.sel = { kind: 'wp', index: k };
    this.changed(true);
  }

  private switchScene(id: string): void {
    if (this.dirty && !confirm('Leave this scene without saving?')) return this.renderTop();
    if (id === '+new') {
      const nid = prompt('The new scene’s id (lowercase letters, digits, - and _):')?.trim();
      if (!nid || !/^[a-z0-9][a-z0-9-_]*$/.test(nid) || this.files.has(nid)) {
        if (nid) alert(`“${nid}” is taken or not a good id.`);
        return this.renderTop();
      }
      const title = prompt('Its title:', nid) ?? nid;
      this.load(newScene(nid, title, this.groundAhead(), this.file.path), false);
      this.frameStart();
      return;
    }
    const f = this.files.get(id);
    if (f) {
      this.load(f, true);
      this.frameStart();
    }
  }

  private async save(): Promise<void> {
    this.validate();
    if (this.errors.length) {
      this.renderTop();
      alert('Fix the problems first: a scene that does not check out would stop the game loading.');
      return;
    }
    const text = formatScene(this.file);
    try {
      const r = await fetch(`/__scenes/save?id=${encodeURIComponent(this.file.id)}`, { method: 'POST', body: text });
      if (!r.ok) throw new Error(await r.text());
    } catch (e) {
      alert(`Could not save: ${(e as Error).message}`);
      return;
    }
    this.saved = text;
    this.files.set(this.file.id, structuredClone(this.file));
    this.renderTop();
    this.flash(`Saved src/data/scenes/${this.file.id}.json${sceneFiles.some((f) => f.id === this.file.id) ? '' : ' (a new scene: reload the game to see it in the menu; put its id in ORDER in src/story/scenes/index.ts)'}`);
  }

  private flash(text: string): void {
    this.banner.textContent = text;
    this.banner.classList.remove('se-hide');
    clearTimeout(this.flashTimer);
    this.flashTimer = window.setTimeout(() => this.mode === 'edit' && !this.placing && this.banner.classList.add('se-hide'), 3500);
  }
  private flashTimer = 0;

  // --- Play ---------------------------------------------------------------

  private play(start?: SceneStart): void {
    this.validate();
    if (this.errors.length) {
      this.renderTop();
      alert('Fix the problems first.');
      return;
    }
    this.stopPreview();
    this.cancelPlacing();
    this.closePop();
    const f = this.game.rig.free;
    this.pose = { x: f.pos.x, y: f.pos.y, z: f.pos.z, yaw: f.yaw, pitch: f.pitch };
    this.mode = 'play';
    this.down = null;
    document.body.classList.remove('se-map', 'se-panning');
    this.root.classList.add('se-hide');
    this.overlay.setVisible(false);
    const story = this.game.story;
    story.stopNow();
    story.begin(sceneFromFile(structuredClone(this.file)), start, true);
    this.game.rig.setMode('player', 0);
    this.game.input.requestPointerLock();
    this.banner.textContent = 'Playing · Esc back to the editor';
    this.banner.classList.remove('se-hide');
    document.body.append(this.banner);
  }

  private backToEdit(): void {
    this.mode = 'edit';
    this.game.story.stopNow();
    this.game.input.releaseAll();
    const p = this.pose;
    if (p) this.game.rig.setFreePose(p.x, p.y, p.z, p.yaw, p.pitch);
    else this.game.rig.setMode('free', 0);
    this.renderTools();
    this.banner.classList.add('se-hide');
    this.root.append(this.banner);
    this.root.classList.remove('se-hide');
    this.overlay.setVisible(true);
    this.overlayDirty = true;
    this.render();
  }

  // --- Input --------------------------------------------------------------

  private bindInput(): void {
    const canvas = this.game.renderer.domElement;
    window.addEventListener('mousedown', (e) => {
      if (this.mode !== 'edit' || e.target !== canvas || e.button > 2) return;
      e.preventDefault();
      (document.activeElement as HTMLElement | null)?.blur();
      this.down = { x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, button: e.button, moved: false };
    });
    window.addEventListener('mouseup', (e) => {
      const d = this.down;
      if (!d || e.button !== d.button) return;
      this.down = null;
      document.body.classList.remove('se-panning');
      if (d.moved || e.button !== 0 || this.mode !== 'edit') return;
      // A click on the ground: put the waypoint being added there; else, on the map, select nothing.
      if (this.placing) {
        const g = this.groundAt({ x: e.clientX, y: e.clientY });
        if (g) this.place(g);
      } else if (this.view === 'map' && this.sel) this.select(null);
    });
    window.addEventListener('mousemove', (e) => {
      if (this.mode !== 'edit') return;
      this.mouse = { x: e.clientX, y: e.clientY };
      const d = this.down;
      if (!d) return;
      // The button let go of outside the page.
      if (!(e.buttons & [1, 4, 2][d.button])) {
        this.down = null;
        document.body.classList.remove('se-panning');
        return;
      }
      if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) <= CLICK) return;
      if (!d.moved) {
        d.moved = true;
        document.body.classList.add('se-panning');
      }
      const dx = e.clientX - d.lx, dy = e.clientY - d.ly;
      d.lx = e.clientX;
      d.ly = e.clientY;
      const f = this.game.rig.free;
      if (this.view === 'map') {
        const k = this.scale;
        f.pos.x -= dx * k;
        f.pos.z -= dy * k;
      } else {
        const k = config.editorMap.look, lim = (config.look.pitchLimitDeg * Math.PI) / 180;
        f.yaw += dx * k;
        f.pitch = Math.max(-lim, Math.min(lim, f.pitch + dy * k));
      }
    });
    document.addEventListener('contextmenu', (e) => {
      if (this.mode === 'edit' && !isField(e.target)) e.preventDefault();
    });
    canvas.addEventListener(
      'wheel',
      (e) => {
        if (this.mode !== 'edit') return;
        e.preventDefault();
        if (this.view !== 'map') return;
        // Zoom toward the pointer: the ground under it stays under it.
        const c = config.editorMap, f = this.game.rig.free;
        const dy = Math.max(-300, Math.min(300, e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY));
        const above = Math.max(1, f.pos.y - this.plane);
        const to = Math.max(c.minAbove, Math.min(c.maxAbove, above * Math.exp(dy * c.zoom)));
        const k = this.scale, r = to / above;
        const ox = e.clientX - window.innerWidth / 2, oy = e.clientY - window.innerHeight / 2;
        f.pos.x += ox * k * (1 - r);
        f.pos.z += oy * k * (1 - r);
        f.pos.y = this.plane + to;
      },
      { passive: false },
    );
    window.addEventListener('keydown', (e) => {
      if (this.mode !== 'edit') return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        (document.activeElement as HTMLElement | null)?.blur();
        void this.save();
        return;
      }
      if (isField(e.target)) return;
      if (e.code === 'Space') e.preventDefault();
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        this.undo(e.shiftKey);
      } else if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        this.undo(true);
      } else if (this.preview && (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'ArrowDown' || e.key === 'Escape')) {
        const r = this.preview.radio;
        e.preventDefault();
        if (e.code === 'Space') void (r.advance() || r.chooseHighlighted());
        else if (e.key === 'Escape') this.stopPreview();
        else r.step(e.code === 'ArrowUp' ? -1 : 1);
      } else if (e.key === 'Escape') {
        if (this.pop) this.closePop();
        else if (this.placing) this.cancelPlacing();
        else if (this.view === 'eye') this.toMap();
        else this.select(null);
      } else if (mod) return;
      else if (e.code === 'KeyF') this.frameStart();
      else if (this.view === 'eye' && (e.code === 'BracketLeft' || e.code === 'BracketRight')) {
        const k = this.eyeAt + (e.code === 'BracketLeft' ? -1 : 1);
        if (k >= 0 && k < this.file.waypoints.length) this.viewFrom(k);
      }
      else if (e.code === 'KeyN') this.openAddMenu(this.tools.querySelector('.se-tool') as HTMLElement);
      else if ((e.key === 'Delete' || e.key === 'Backspace') && this.sel?.kind === 'wp') this.removeAt(this.sel.index);
    });
    window.addEventListener('beforeunload', (e) => {
      if (this.dirty) e.preventDefault();
    });
  }

  // --- Dragging handles in the view ---------------------------------------

  private press(hd: Handle, e: MouseEvent): void {
    if (this.mode !== 'edit' || e.button !== 0 || this.placing) return;
    const w = this.file.waypoints[hd.kind === 'wp' || hd.kind === 'look' ? hd.index : this.sel?.kind === 'wp' ? this.sel.index : -1];
    if (!w) return;
    let move: (p: Vec2) => void;
    if (hd.kind === 'wp') {
      if (!(this.sel?.kind === 'wp' && this.sel.index === hd.index)) this.select({ kind: 'wp', index: hd.index });
      move = (p) => (w.at = this.snap(p));
    } else if (hd.kind === 'look') {
      move = ([x, z]) => w.look && ((w.look[0] = r1(x)), (w.look[2] = r1(z)));
    } else {
      const b = w.bounds;
      if (!b) return;
      let index = hd.index;
      if (hd.kind === 'vertex' && e.altKey) {
        if (b.length > 3) {
          b.splice(index, 1);
          this.changed(true);
        }
        return;
      }
      if (hd.kind === 'mid') {
        const a = b[index], c = b[(index + 1) % b.length];
        b.splice(index + 1, 0, [r1((a[0] + c[0]) / 2), r1((a[1] + c[1]) / 2)]);
        index += 1;
        this.overlayDirty = true;
      }
      move = ([x, z]) => (b[index] = [r1(x), r1(z)]);
    }
    let moved = false;
    const onMove = (ev: MouseEvent) => {
      if (!moved && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) <= CLICK) return;
      const g = this.groundAt({ x: ev.clientX, y: ev.clientY });
      if (!g) return;
      moved = true;
      move(g);
      this.overlayDirty = true;
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      if (moved || hd.kind === 'mid') this.changed(true);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  // --- Hearing a conversation ---------------------------------------------

  private startPreview(t: Talk): void {
    this.stopPreview();
    (document.activeElement as HTMLElement | null)?.blur();
    const radio = new RadioQueue({ ...config.story.radio, gap: 0.2 });
    const c = structuredClone(t);
    radio.enqueue({ id: c.name, lines: c.lines, choices: c.choices, many: c.many, inPerson: c.inPerson });
    this.preview = { radio, subs: new Subtitles(), quiet: 0 };
  }

  private stopPreview(): void {
    const p = this.preview;
    if (!p) return;
    p.subs.show(null);
    this.preview = null;
    setTimeout(() => p.subs.dispose(), 500);
  }
}

const r1 = (v: number) => Math.round(v * 10) / 10;
