/**
 * A tube along a path of points (a hose lying on the ground), rebuilt in
 * place whenever the path changes: vertex-coloured, in the stylised material.
 */
import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Mesh, Vector3 } from 'three';
import { hexToLinear } from '../art/color';
import type { StylisedMaterialHandle } from '../art/StylisedMaterial';

const SIDES = 6;
const _t = new Vector3();
const _n = new Vector3();
const _b = new Vector3();
const _up = new Vector3(0, 1, 0);
const _side = new Vector3(1, 0, 0);

export class TubeMesh {
  readonly mesh: Mesh;
  private geo = new BufferGeometry();
  private cap = 0;
  private ring: Vector3[] = Array.from({ length: SIDES }, () => new Vector3());
  private ringN: Vector3[] = Array.from({ length: SIDES }, () => new Vector3());
  private prevRing: Vector3[] = Array.from({ length: SIDES }, () => new Vector3());
  private prevRingN: Vector3[] = Array.from({ length: SIDES }, () => new Vector3());

  constructor(
    mat: StylisedMaterialHandle,
    private radius: number,
    private color: string,
  ) {
    this.mesh = new Mesh(this.geo, mat.material);
    this.mesh.customDepthMaterial = mat.depth;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.ensure(64);
  }

  private ensure(points: number): void {
    if (points <= this.cap) return;
    this.cap = Math.max(points, this.cap * 2);
    const verts = (this.cap - 1) * SIDES * 6;
    for (const [name, size] of [['position', 3], ['normal', 3], ['color', 3], ['aSway', 1]] as const) {
      const a = new BufferAttribute(new Float32Array(verts * size), size);
      a.setUsage(DynamicDrawUsage);
      this.geo.setAttribute(name, a);
    }
    const c = hexToLinear(this.color);
    const col = this.geo.getAttribute('color') as BufferAttribute;
    for (let i = 0; i < verts; i++) col.setXYZ(i, c[0], c[1], c[2]);
  }

  /** Draw the tube through `pts` (world space); fewer than two points hides it. */
  setPath(pts: Vector3[]): void {
    if (pts.length < 2) {
      this.mesh.visible = false;
      return;
    }
    this.ensure(pts.length);
    const pos = this.geo.getAttribute('position') as BufferAttribute;
    const nor = this.geo.getAttribute('normal') as BufferAttribute;
    let v = 0;
    for (let i = 0; i < pts.length; i++) {
      // Tangent: along the path (averaged at inner points).
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      _t.subVectors(b, a);
      if (_t.lengthSq() < 1e-10) _t.set(0, 0, 1);
      _t.normalize();
      if (i === 0) _n.crossVectors(_t, Math.abs(_t.y) > 0.95 ? _side : _up).normalize();
      else {
        // Carry the last ring's side along the bend (parallel transport): the tube never twists,
        // even where the path turns straight down (over the back of the truck).
        _n.addScaledVector(_t, -_n.dot(_t));
        if (_n.lengthSq() < 1e-8) _n.crossVectors(_t, Math.abs(_t.y) > 0.95 ? _side : _up);
        _n.normalize();
      }
      _b.crossVectors(_t, _n).normalize();
      for (let k = 0; k < SIDES; k++) {
        const ang = (k / SIDES) * Math.PI * 2;
        this.ringN[k].copy(_n).multiplyScalar(Math.cos(ang)).addScaledVector(_b, Math.sin(ang));
        this.ring[k].copy(pts[i]).addScaledVector(this.ringN[k], this.radius);
      }
      if (i > 0) {
        for (let k = 0; k < SIDES; k++) {
          const k2 = (k + 1) % SIDES;
          const quad = [this.prevRing[k], this.ring[k], this.ring[k2], this.prevRing[k], this.ring[k2], this.prevRing[k2]];
          const qn = [this.prevRingN[k], this.ringN[k], this.ringN[k2], this.prevRingN[k], this.ringN[k2], this.prevRingN[k2]];
          for (let q = 0; q < 6; q++) {
            pos.setXYZ(v, quad[q].x, quad[q].y, quad[q].z);
            nor.setXYZ(v, qn[q].x, qn[q].y, qn[q].z);
            v++;
          }
        }
      }
      for (let k = 0; k < SIDES; k++) {
        this.prevRing[k].copy(this.ring[k]);
        this.prevRingN[k].copy(this.ringN[k]);
      }
    }
    pos.needsUpdate = true;
    nor.needsUpdate = true;
    this.geo.setDrawRange(0, v);
    this.mesh.visible = true;
  }

  dispose(): void {
    this.geo.dispose();
    this.mesh.removeFromParent();
  }
}
