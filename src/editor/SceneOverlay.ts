/**
 * What the scene editor draws over the world: the route through the
 * waypoints (each leg colored by how it is gone, walked or free; a cut has
 * no line), numbered waypoint pins, and the selected waypoint's
 * look target and bounds, with handles (DOM, projected each frame) to pick
 * and drag.
 */
import { BufferGeometry, Float32BufferAttribute, Group, Line, LineBasicMaterial, Vector3, type Camera, type Scene } from 'three';
import type { Route } from '../story/guide';
import type { Vec2 } from '../story/pathProgress';
import type { SceneFile, WaypointType } from '../story/sceneFile';
import { icon, type IconName } from './icons';
import { h } from './ui';

export type Handle =
  | { kind: 'wp'; index: number }
  | { kind: 'look'; index: number }
  | { kind: 'vertex'; index: number }
  | { kind: 'mid'; index: number };

export interface OverlayHost {
  height(x: number, z: number): number;
  /** A handle was pressed (to pick or start dragging it). */
  press(h: Handle, e: MouseEvent): void;
}

export const LEG_COLORS: Record<WaypointType, string> = { walk: '#8fe388', free: '#ffb45c', cut: '#ff6a5a', end: '#efe3d0' };
const COLORS = { bounds: '#ff9d4d', look: '#c59bff', sel: '#ffffff' };
/** Lines float this far over the ground (m). */
const LIFT = 0.25;

interface Pin {
  el: HTMLElement;
  pos: Vector3;
}

export class SceneOverlay {
  private group = new Group();
  private pins: Pin[] = [];
  private mats = new Map<string, LineBasicMaterial>();
  private _v = new Vector3();

  constructor(
    scene: Scene,
    private layer: HTMLElement,
    private host: OverlayHost,
  ) {
    this.group.name = 'scene_editor';
    this.group.renderOrder = 999;
    scene.add(this.group);
  }

  private ghostPin: Pin | null = null;

  /** While adding a waypoint: a pin where it would go (x, z), or null. */
  ghost(at: Vec2 | null, label = '+'): void {
    if (!at) {
      this.ghostPin?.el.remove();
      this.ghostPin = null;
      return;
    }
    if (!this.ghostPin) {
      this.ghostPin = { el: h('div', { class: 'se-pin wp ghost' }), pos: new Vector3() };
      this.layer.append(this.ghostPin.el);
    }
    this.ghostPin.el.textContent = label;
    this.ghostPin.pos.set(at[0], this.host.height(at[0], at[1]) + 2.4, at[1]);
  }

  setVisible(on: boolean): void {
    this.group.visible = on;
    this.layer.classList.toggle('se-hide', !on);
  }

  private mat(color: string, opacity = 0.95): LineBasicMaterial {
    const key = `${color}|${opacity}`;
    let m = this.mats.get(key);
    if (!m) {
      m = new LineBasicMaterial({ color, transparent: true, opacity, depthTest: false, depthWrite: false, fog: false });
      this.mats.set(key, m);
    }
    return m;
  }

  private line(points: Vector3[], color: string, opacity?: number): void {
    if (points.length < 2) return;
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(points.flatMap((p) => [p.x, p.y, p.z]), 3));
    const l = new Line(g, this.mat(color, opacity));
    l.renderOrder = 999;
    l.frustumCulled = false;
    this.group.add(l);
  }

  /** A polyline on the ground, each segment split every `step` m so it follows the ground. */
  private ground(pts: Vec2[], closed: boolean, color: string, opacity?: number, step = 2): void {
    const out: Vector3[] = [];
    const all = closed ? [...pts, pts[0]] : pts;
    for (let i = 0; i < all.length - 1; i++) {
      const [ax, az] = all[i], [bx, bz] = all[i + 1];
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step));
      for (let k = 0; k < n; k++) {
        const x = ax + ((bx - ax) * k) / n, z = az + ((bz - az) * k) / n;
        out.push(new Vector3(x, this.host.height(x, z) + LIFT, z));
      }
    }
    const [lx, lz] = all[all.length - 1];
    out.push(new Vector3(lx, this.host.height(lx, lz) + LIFT, lz));
    this.line(out, color, opacity);
  }

  private pin(cls: string, text: string, pos: Vector3, handle: Handle | null, title?: string, icons: IconName[] = []): void {
    const el = h('div', { class: cls, text, title });
    for (const n of icons) el.append(icon(n));
    // Only the left button: a right-drag that starts on a pin still looks round.
    if (handle) el.addEventListener('mousedown', (e) => e.button === 0 && (e.stopPropagation(), e.preventDefault(), this.host.press(handle, e)));
    this.layer.append(el);
    this.pins.push({ el, pos });
  }

  /** Draw everything again (after an edit). `selected`: the waypoint picked, or -1. */
  rebuild(f: SceneFile, route: Route, selected: number): void {
    for (const c of [...this.group.children]) {
      c.removeFromParent();
      (c as Line).geometry.dispose();
    }
    this.layer.replaceChildren();
    if (this.ghostPin) this.layer.append(this.ghostPin.el);
    this.pins = [];
    const H = this.host;
    const at = (x: number, z: number, up = 0) => new Vector3(x, H.height(x, z) + up, z);
    const wps = f.waypoints;

    // A cut is no way the player goes: only the legs they walk are drawn.
    for (let i = 0; i + 1 < wps.length; i++) {
      if (wps[i].type === 'cut') continue;
      const pts = route.track.slice(route.at[i], route.at[i + 1], 1);
      this.ground(pts, false, LEG_COLORS[wps[i].type], i === selected ? 1 : 0.8);
    }

    wps.forEach((w, i) => {
      const sel = i === selected;
      const [x, z] = w.at;
      const marks: IconName[] = [];
      if (w.talk?.length) marks.push('talk');
      if (w.wait) marks.push('wait');
      if (w.look) marks.push('eye');
      this.line([at(x, z), at(x, z, 2.2)], sel ? COLORS.sel : LEG_COLORS[w.type]);
      this.pin(`se-pin wp ${w.type} ${sel ? 'sel' : ''}`, `${i + 1}`, at(x, z, 2.4), { kind: 'wp', index: i }, 'Click to pick; drag to move', marks);
    });

    const w = wps[selected];
    if (!w) return;
    if (w.look) {
      const [lx, up, lz] = w.look;
      const target = at(lx, lz, up);
      this.line([at(w.at[0], w.at[1], 1.6), target], COLORS.look, 0.7);
      this.line([at(lx, lz), target], COLORS.look, 0.5);
      this.pin('se-pin look', 'look', target, { kind: 'look', index: selected }, 'Drag to move what the view turns to', ['eye']);
    }
    if (w.bounds) {
      const b = w.bounds, n = b.length;
      this.ground(b, true, COLORS.bounds);
      b.forEach(([x, z], i) => this.pin('se-dot', '', at(x, z, LIFT), { kind: 'vertex', index: i }, 'Drag to move; Alt-click to remove'));
      for (let i = 0; i < n; i++) {
        const [ax, az] = b[i], [bx, bz] = b[(i + 1) % n];
        this.pin('se-dot mid', '', at((ax + bx) / 2, (az + bz) / 2, LIFT), { kind: 'mid', index: i }, 'Drag to add a corner here');
      }
    }
  }

  /** Place the pins over the view (after the camera has moved). */
  frame(camera: Camera): void {
    const W = window.innerWidth, Hh = window.innerHeight;
    for (const p of this.ghostPin ? [...this.pins, this.ghostPin] : this.pins) {
      const v = this._v.copy(p.pos).project(camera);
      const off = v.z > 1 || v.x < -1.2 || v.x > 1.2 || v.y < -1.2 || v.y > 1.2;
      p.el.style.display = off ? 'none' : '';
      if (!off) {
        p.el.style.left = `${((v.x + 1) / 2) * W}px`;
        p.el.style.top = `${((1 - v.y) / 2) * Hh}px`;
      }
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const c of this.group.children) (c as Line).geometry.dispose();
    for (const m of this.mats.values()) m.dispose();
    this.layer.remove();
  }
}
