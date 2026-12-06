/**
 * Paved roads as draped ribbons over the terrain, after the "Modular Roads"
 * pack's look (asphalt, a yellow line inset from each edge, a dashed white
 * centre line), built procedurally along each paved path's spline instead of
 * from tiles. Vertex-coloured, no textures, a few centimetres above the
 * ground (the player walks on the terrain underneath). Gravel and dirt paths
 * stay painted into the ground colour.
 *
 * Markings stop where they run onto another paved road, so junctions read.
 * `markings: false` on a path (parking lots, pads) draws asphalt only.
 */
import { BufferAttribute, BufferGeometry, Group, Mesh, type Material } from 'three';
import { config } from '../config';
import { hexToLinear, type RGB } from '../art/color';
import { resampleSpline, type HeightSampler } from './HeightSampler';
import type { LevelPath, Rect, Vec2 } from './levelTypes';
import { inRect } from './levelTypes';

interface Line {
  id: string;
  pts: Vec2[];
  half: number;
}

class RibbonBuilder {
  pos: number[] = [];
  col: number[] = [];
  idx: number[] = [];

  /** A strip between lateral offsets a..b along samples [i0, i1], at `lift` above the ground. */
  strip(s: HeightSampler, pts: Vec2[], nrm: Vec2[], i0: number, i1: number, a: number, b: number, lift: number, c: RGB): void {
    if (i1 <= i0) return;
    const base = this.pos.length / 3;
    for (let i = i0; i <= i1; i++) {
      const [x, z] = pts[i];
      const [nx, nz] = nrm[i];
      for (const o of [a, b]) {
        const px = x + nx * o;
        const pz = z + nz * o;
        this.pos.push(px, s.height(px, pz) + lift, pz);
        this.col.push(c[0], c[1], c[2]);
      }
    }
    for (let k = 0; k < i1 - i0; k++) {
      const v = base + k * 2;
      this.idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
    }
  }

  build(): BufferGeometry | null {
    if (!this.idx.length) return null;
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(this.col), 3));
    const n = new Float32Array(this.pos.length);
    for (let i = 1; i < n.length; i += 3) n[i] = 1;
    g.setAttribute('normal', new BufferAttribute(n, 3));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

export class Roads {
  readonly group = new Group();

  /** `paths`: the paved roads among these get ribbons, clipped to `bounds`. */
  constructor(sampler: HeightSampler, paths: LevelPath[], material: Material, bounds: Rect) {
    this.group.name = 'roads';
    const c = config.roads;
    const paved = paths.filter((p) => p.surface === 'paved');
    const lines: Line[] = paved.map((p) => ({ id: p.id, pts: resampleSpline(p.points, c.step), half: p.width / 2 }));
    const asphalt = hexToLinear(c.asphalt);
    const edge = hexToLinear(c.edgeLine);
    const centre = hexToLinear(c.centreLine);
    const shoulder = hexToLinear(c.shoulder);

    /** Inside another paved road (plus a margin)? */
    const onOther = (self: string, x: number, z: number, margin: number) => {
      for (const l of lines) {
        if (l.id === self) continue;
        for (let i = 0; i < l.pts.length - 1; i++) {
          const [ax, az] = l.pts[i];
          const [bx, bz] = l.pts[i + 1];
          const dx = bx - ax, dz = bz - az;
          const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1e-9)));
          if (Math.hypot(x - ax - dx * t, z - az - dz * t) < l.half + margin) return true;
        }
      }
      return false;
    };

    paved.forEach((path, n) => {
      const line = lines[n];
      const pts = line.pts.filter(([x, z]) => inRect(bounds, x, z, -c.step));
      if (pts.length < 2) return;
      const nrm: Vec2[] = pts.map((_, i) => {
        const [ax, az] = pts[Math.max(0, i - 1)];
        const [bx, bz] = pts[Math.min(pts.length - 1, i + 1)];
        const len = Math.hypot(bx - ax, bz - az) || 1;
        return [-(bz - az) / len, (bx - ax) / len];
      });
      const cum = [0];
      for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      const h = line.half;
      const rb = new RibbonBuilder();
      // Wider roads sit a hair higher, so they win where two overlap.
      const lift = c.lift + h * c.liftPerMetre;
      rb.strip(sampler, pts, nrm, 0, pts.length - 1, -h - c.shoulderWidth, -h + 0.02, lift - c.markLift, shoulder);
      rb.strip(sampler, pts, nrm, 0, pts.length - 1, h - 0.02, h + c.shoulderWidth, lift - c.markLift, shoulder);
      rb.strip(sampler, pts, nrm, 0, pts.length - 1, -h, h, lift, asphalt);
      if (path.markings !== false) {
        // Runs of samples where markings are drawn (not on another road).
        const free = pts.map(([x, z]) => !onOther(path.id, x, z, c.junctionMargin));
        const runs = (ok: (i: number) => boolean, draw: (i0: number, i1: number) => void) => {
          let start = -1;
          for (let i = 0; i <= pts.length; i++) {
            const on = i < pts.length && ok(i);
            if (on && start < 0) start = i;
            if (!on && start >= 0) {
              draw(start, i - 1);
              start = -1;
            }
          }
        };
        const inset = h - c.edgeInset;
        if (inset > c.lineWidth * 2) {
          for (const side of [-1, 1]) {
            runs((i) => free[i], (i0, i1) => rb.strip(sampler, pts, nrm, i0, i1, side * inset - c.lineWidth / 2, side * inset + c.lineWidth / 2, lift + c.markLift, edge));
          }
        }
        if (h * 2 >= c.centreMinWidth) {
          const period = c.dashLength + c.dashGap;
          runs((i) => free[i] && cum[i] % period < c.dashLength, (i0, i1) => rb.strip(sampler, pts, nrm, i0, i1, -c.lineWidth / 2, c.lineWidth / 2, lift + c.markLift, centre));
        }
      }
      const g = rb.build();
      if (!g) return;
      const mesh = new Mesh(g, material);
      mesh.name = `road_${path.id}`;
      mesh.receiveShadow = true;
      this.group.add(mesh);
    });
  }

  dispose(): void {
    for (const m of this.group.children) if (m instanceof Mesh) m.geometry.dispose();
  }
}
