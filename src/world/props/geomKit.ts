/**
 * Tiny toolkit for procedural low-poly, vertex-coloured meshes. Every builder
 * pushes primitives into a GeoBuilder and gets one merged BufferGeometry with
 * position, normal, color and aSway (wind weight) attributes.
 */
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  ConeGeometry,
  CylinderGeometry,
  IcosahedronGeometry,
  OctahedronGeometry,
  Matrix3,
  Matrix4,
  Quaternion,
  Vector3,
} from 'three';
import type { RGB } from '../../art/color';
import { hash2, mulberry32 } from '../noise';

export type ColorFn = (p: Vector3, n: Vector3) => RGB;

export interface AddOptions {
  color: RGB | ColorFn;
  matrix?: Matrix4;
  /** Constant or per-vertex wind weight (0 = rigid). */
  sway?: number | ((p: Vector3) => number);
  /** Use per-face normals (faceted rocks, buildings). */
  flat?: boolean;
  /** Blend normals toward "away from this point" (soft foliage volumes). */
  blobCenter?: Vector3;
  blobAmount?: number;
}

const _p = new Vector3();
const _n = new Vector3();
const _b = new Vector3();
const _nm = new Matrix3();

export class GeoBuilder {
  private pos: number[] = [];
  private nor: number[] = [];
  private col: number[] = [];
  private sway: number[] = [];

  add(source: BufferGeometry, o: AddOptions): this {
    let g = source.index ? source.toNonIndexed() : source.clone();
    if (o.matrix) g.applyMatrix4(o.matrix);
    if (o.flat) {
      g.deleteAttribute('normal');
      g.computeVertexNormals();
    } else if (!g.getAttribute('normal')) {
      g.computeVertexNormals();
    }
    const P = g.getAttribute('position');
    const N = g.getAttribute('normal');
    for (let i = 0; i < P.count; i++) {
      _p.fromBufferAttribute(P, i);
      _n.fromBufferAttribute(N, i);
      if (o.blobCenter && o.blobAmount) {
        _b.copy(_p).sub(o.blobCenter).normalize();
        _n.lerp(_b, o.blobAmount).normalize();
      }
      const c = typeof o.color === 'function' ? o.color(_p, _n) : o.color;
      const s = typeof o.sway === 'function' ? o.sway(_p) : (o.sway ?? 0);
      this.pos.push(_p.x, _p.y, _p.z);
      this.nor.push(_n.x, _n.y, _n.z);
      this.col.push(c[0], c[1], c[2]);
      this.sway.push(s);
    }
    g.dispose();
    return this;
  }

  /** Add raw triangles (flat, in the XY plane unless positions say otherwise). */
  addTriangles(positions: number[], color: RGB | ColorFn, normal: [number, number, number] = [0, 0, 1], sway: number | ((p: Vector3) => number) = 0): this {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
    const ns = new Float32Array(positions.length);
    for (let i = 0; i < ns.length; i += 3) ns.set(normal, i);
    g.setAttribute('normal', new BufferAttribute(ns, 3));
    this.add(g, { color, sway });
    g.dispose();
    return this;
  }

  get vertexCount(): number {
    return this.pos.length / 3;
  }

  build(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.nor), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(this.col), 3));
    g.setAttribute('aSway', new BufferAttribute(new Float32Array(this.sway), 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

// ---------- matrices and primitives ----------

const _q = new Quaternion();
const _s = new Vector3();
const _t = new Vector3();
const _up = new Vector3(0, 1, 0);

export function trs(x: number, y: number, z: number, rotY = 0, sx = 1, sy = sx, sz = sx): Matrix4 {
  _q.setFromAxisAngle(_up, rotY);
  return new Matrix4().compose(_t.set(x, y, z), _q, _s.set(sx, sy, sz));
}

/** A box whose long axis (Z) runs from a to b. */
export function beam(a: Vector3, b: Vector3, w: number, h: number): { geo: BufferGeometry; matrix: Matrix4 } {
  const len = a.distanceTo(b);
  const geo = new BoxGeometry(w, h, len);
  const mid = a.clone().add(b).multiplyScalar(0.5);
  const m = new Matrix4().lookAt(a, b, Math.abs(b.clone().sub(a).normalize().y) > 0.99 ? new Vector3(1, 0, 0) : _up);
  m.setPosition(mid);
  return { geo, matrix: m };
}

export const box = (w: number, h: number, d: number) => new BoxGeometry(w, h, d);
export const cyl = (rt: number, rb: number, h: number, seg = 6) => new CylinderGeometry(rt, rb, h, seg, 1);
export const cone = (r: number, h: number, seg = 7) => new ConeGeometry(r, h, seg, 1);

/** A rounded lump with deterministic jitter (rocks, foliage blobs). */
export function lump(radius: number, detail: number, jitter: number, seed: number, kind: 'ico' | 'oct' = 'ico'): BufferGeometry {
  const g = kind === 'oct' ? new OctahedronGeometry(radius, detail) : new IcosahedronGeometry(radius, detail);
  const P = g.getAttribute('position');
  const v = new Vector3();
  for (let i = 0; i < P.count; i++) {
    v.fromBufferAttribute(P, i);
    // Jitter keyed on position so shared corners move together.
    const key = hash2(Math.round(v.x * 1000), Math.round(v.y * 1000) * 31 + Math.round(v.z * 1000), seed);
    const r = mulberry32(key);
    v.multiplyScalar(1 + (r() * 2 - 1) * jitter);
    P.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

/** A thin open cylinder from a to b (branches). */
export function rod(a: Vector3, b: Vector3, r: number, seg = 3): BufferGeometry {
  const dir = b.clone().sub(a);
  const len = dir.length();
  const g = new CylinderGeometry(r * 0.6, r, len, seg, 1, true);
  g.translate(0, len / 2, 0);
  const q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), dir.normalize());
  g.applyMatrix4(new Matrix4().compose(a, q, new Vector3(1, 1, 1)));
  return g;
}

/** Jitter the bottom ring of a cone outward/downward for a ragged pine-tier edge. */
export function raggedCone(r: number, h: number, seg: number, droop: number, seed: number): BufferGeometry {
  const g = new ConeGeometry(r, h, seg, 1, false);
  const P = g.getAttribute('position');
  const v = new Vector3();
  for (let i = 0; i < P.count; i++) {
    v.fromBufferAttribute(P, i);
    if (v.y < -h / 2 + 1e-3 && v.x * v.x + v.z * v.z > 1e-6) {
      const a = Math.atan2(v.z, v.x);
      const k = Math.round(((a + Math.PI) / (Math.PI * 2)) * seg) % seg;
      const rnd = mulberry32(hash2(k, seg, seed));
      const rs = 1 + (rnd() * 2 - 1) * 0.2;
      v.x *= rs;
      v.z *= rs;
      v.y -= droop * (0.4 + rnd() * 0.6);
      P.setXYZ(i, v.x, v.y, v.z);
    }
  }
  g.computeVertexNormals();
  return g;
}

export function normalMatrixOf(m: Matrix4): Matrix3 {
  return _nm.getNormalMatrix(m);
}

export function mixRgb(a: RGB, b: RGB, t: number): RGB {
  const k = Math.min(1, Math.max(0, t));
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

export function scaleRgb(a: RGB, s: number): RGB {
  return [a[0] * s, a[1] * s, a[2] * s];
}
