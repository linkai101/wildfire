/**
 * Placeholder structures (`structure` props): plain blocks standing in for
 * buildings and other man-made things until real models replace them. A box
 * on a plinth with a gable, flat or no roof, or a lying tank. Coloured by
 * role (config.placeholders.roles) so the town reads at a distance: houses,
 * shops, civic buildings, the barn. Origin at base centre, +Z the front.
 *
 * Params:
 *   role       key of config.placeholders.roles (colour, default roof and height)
 *   footprint  [width along X, depth along Z] (m)
 *   height     wall height (m)
 *   roof       'gable' | 'flat' | 'none'
 *   shape      'block' (default) | 'tank' (a cylinder lying along X)
 *   awning     a striped awning over the front (shops)
 *   variant    seeds a small colour shift
 *   label      what it stands for (a note in the data; not drawn)
 */
import { BufferAttribute, BufferGeometry } from 'three';
import { config } from '../../config';
import { hexToLinear, type RGB } from '../../art/color';
import type { LinearPalette } from '../fields';
import { mulberry32 } from '../noise';
import { GeoBuilder, box, cyl, scaleRgb, trs } from './geomKit';

export type PlaceholderRoof = 'gable' | 'flat' | 'none';

export interface PlaceholderSpec {
  role: string;
  w: number;
  d: number;
  height: number;
  roof: PlaceholderRoof;
  shape: 'block' | 'tank';
  awning: boolean;
  variant: number;
}

const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : fallback);

/** Params read with the role's defaults filled in. */
export function placeholderSpec(params: Record<string, unknown>): PlaceholderSpec {
  const c = config.placeholders;
  const role = typeof params.role === 'string' && params.role in c.roles ? params.role : 'house';
  const r = c.roles[role];
  const f = params.footprint;
  const [w, d] = Array.isArray(f) && f.length === 2 ? [num(f[0], r.footprint[0]), num(f[1], r.footprint[1])] : r.footprint;
  const roof = params.roof === 'gable' || params.roof === 'flat' || params.roof === 'none' ? params.roof : r.roof;
  return {
    role,
    w,
    d,
    height: num(params.height, r.height),
    roof,
    shape: params.shape === 'tank' ? 'tank' : 'block',
    awning: params.awning === true,
    variant: Number(params.variant ?? 0) || 0,
  };
}

/** Top of the walls above the base (the collider height). */
export function placeholderTop(s: PlaceholderSpec): number {
  return s.shape === 'tank' ? s.d : config.placeholders.plinthHeight + s.height;
}

function prism(w: number, d: number, h: number): BufferGeometry {
  const x = w / 2;
  const z = d / 2;
  const A = [-x, 0, z], B = [x, 0, z], C = [x, 0, -z], D = [-x, 0, -z], R1 = [-x, h, 0], R2 = [x, h, 0];
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array([A, B, R2, A, R2, R1, C, D, R1, C, R1, R2, D, A, R1, B, C, R2].flat()), 3));
  return g;
}

export function buildPlaceholder(_pal: LinearPalette, params: Record<string, unknown>): BufferGeometry {
  const c = config.placeholders;
  const s = placeholderSpec(params);
  const role = c.roles[s.role];
  const rnd = mulberry32(s.variant * 7919 + 101);
  const shade = 1 + (rnd() - 0.5) * 2 * c.colorJitter;
  const wall: RGB = scaleRgb(hexToLinear(role.walls[Math.floor(rnd() * role.walls.length) % role.walls.length]), shade);
  const roof: RGB = scaleRgb(hexToLinear(role.roofColor), 1 + (rnd() - 0.5) * 2 * c.colorJitter);
  const trim = hexToLinear(c.plinth);
  const b = new GeoBuilder();

  if (s.shape === 'tank') {
    // A cylinder lying along X on two saddles; footprint is [length, diameter].
    const r = s.d / 2;
    const body = cyl(r, r, s.w, 12);
    body.rotateZ(Math.PI / 2);
    b.add(body, { flat: true, color: wall, matrix: trs(0, r + 0.2, 0) });
    body.dispose();
    for (const sx of [-0.3, 0.3]) b.add(box(0.3, 0.5, s.d * 0.8), { flat: true, color: trim, matrix: trs(sx * s.w, 0.2, 0) });
    return b.build();
  }

  const ph = c.plinthHeight;
  const sink = c.plinthDepth;
  b.add(box(s.w + 0.2, ph + sink, s.d + 0.2), { flat: true, color: trim, matrix: trs(0, ph - (ph + sink) / 2, 0) });
  b.add(box(s.w, s.height, s.d), { flat: true, color: wall, matrix: trs(0, ph + s.height / 2, 0) });
  const eave = ph + s.height;
  if (s.roof === 'gable') {
    const o = c.overhang;
    // The ridge runs along the longer side.
    const along = s.w >= s.d;
    const rw = (along ? s.w : s.d) + o * 2;
    const rd = (along ? s.d : s.w) + o * 2;
    const g = prism(rw, rd, (rd - o * 2) * c.roofPitch);
    if (!along) g.rotateY(Math.PI / 2);
    b.add(g, { flat: true, color: roof, matrix: trs(0, eave, 0) });
    g.dispose();
  } else if (s.roof === 'flat') {
    b.add(box(s.w + 0.3, c.flatRoof, s.d + 0.3), { flat: true, color: roof, matrix: trs(0, eave + c.flatRoof / 2, 0) });
  }
  if (s.awning) {
    // A striped slab over the front wall.
    const a = c.awning;
    const n = Math.max(3, Math.round(s.w / a.stripe));
    const sw = (s.w - 0.4) / n;
    for (let i = 0; i < n; i++) {
      const col = hexToLinear(i % 2 ? a.colorB : a.colorA);
      b.add(box(sw, 0.12, a.depth), { flat: true, color: col, matrix: trs(-s.w / 2 + 0.2 + (i + 0.5) * sw, ph + a.height, s.d / 2 + a.depth / 2) });
    }
  }
  return b.build();
}
