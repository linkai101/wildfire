/**
 * The glow on the part of a vehicle the player is aimed at (the hose, the
 * pump panel, the driver's door...): a padded box, filled faintly and edged,
 * breathing slowly, fading in and out. Parts give their box in the
 * vehicle's model space.
 */
import { BoxGeometry, EdgesGeometry, Group, LineBasicMaterial, LineSegments, Matrix4, Mesh, MeshBasicMaterial, Vector3, type Scene } from 'three';
import { config } from '../config';
import type { Vehicle } from './Vehicles';

/** A part of a vehicle as a box in its model space (m). */
export interface PartArea {
  center: [number, number, number];
  size: [number, number, number];
}

const _m = new Matrix4();
const _s = new Vector3();

const keyOf = (a: PartArea) => `${a.center.join(',')}|${a.size.join(',')}`;

export class PartHighlight {
  private glow = new Group();
  private fill: MeshBasicMaterial;
  private edge: LineBasicMaterial;
  private clock = 0;
  /** What is lit now (kept while it fades out), and how lit, 0..1. */
  private shown: { vehicle: Vehicle; area: PartArea; key: string } | null = null;
  private level = 0;

  constructor(scene: Scene) {
    const hl = config.hose.highlight;
    this.fill = new MeshBasicMaterial({ color: hl.color, transparent: true, opacity: 0, depthWrite: false });
    this.edge = new LineBasicMaterial({ color: hl.color, transparent: true, opacity: 0, depthWrite: false });
    const box = new BoxGeometry(1, 1, 1);
    this.glow.add(new Mesh(box, this.fill), new LineSegments(new EdgesGeometry(box), this.edge));
    this.glow.matrixAutoUpdate = false;
    this.glow.visible = false;
    this.glow.name = 'partHighlight';
    scene.add(this.glow);
  }

  /**
   * Each frame: glow round `area` of `vehicle`, or nothing (null). It fades
   * in and out; aimed from one part to another, the old one fades out first.
   */
  update(dt: number, vehicle: Vehicle | null, area: PartArea | null): void {
    const hl = config.hose.highlight;
    this.clock += dt;
    const want = vehicle?.present && area ? { vehicle, area, key: keyOf(area) } : null;
    const same = !!want && !!this.shown && want.vehicle === this.shown.vehicle && want.key === this.shown.key;
    // Take the new part when nothing is lit (or the old one has faded out), or keep tracking the same one.
    if (want && (same || !this.shown || this.level <= 0)) this.shown = want;
    const step = hl.fade > 0 ? dt / hl.fade : 1;
    this.level = Math.max(0, Math.min(1, this.level + (want && this.shown === want ? step : -step)));
    if (this.level <= 0 && !want) this.shown = null;

    const s = this.shown;
    this.glow.visible = !!s && s.vehicle.present && this.level > 0;
    if (!this.glow.visible) return;
    const a = s!.area;
    _m.makeTranslation(a.center[0], a.center[1], a.center[2]).scale(_s.set(a.size[0] + 2 * hl.pad, a.size[1] + 2 * hl.pad, a.size[2] + 2 * hl.pad));
    this.glow.matrix.multiplyMatrices(s!.vehicle.group.matrixWorld, _m);
    this.glow.matrixWorld.copy(this.glow.matrix);
    const pulse = 1 - hl.pulseDepth * (0.5 + 0.5 * Math.sin(this.clock * hl.pulse * Math.PI * 2));
    // Ease the fade (smoothstep) so it settles in rather than ramps.
    const k = this.level * this.level * (3 - 2 * this.level);
    this.fill.opacity = hl.fill * pulse * k;
    this.edge.opacity = hl.edge * pulse * k;
  }
}
