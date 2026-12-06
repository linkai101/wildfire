/**
 * Prop type -> procedural builder + simplified collision. Each builder returns
 * a low-poly, vertex-coloured geometry; `clearRadius` keeps scatter away from
 * it; `collision` describes simple shapes in prop-local space (never the
 * render mesh).
 * (M2 adds .glb overrides from public/models/<type>.glb.)
 */
import { BufferAttribute, type BufferGeometry } from 'three';
import type { LinearPalette } from './fields';
import type { ColliderShape, PropCollision } from '../physics/shapes';
import { config } from '../config';
import {
  buildBridge, buildFireStation, buildHouse, buildLookoutTower, buildRangerStation, buildShop, buildStorefront, buildStreetLamp,
  footprintOf, storeysOf, wallHeightOf, type TownBuildingKind,
} from './props/buildings';
import { buildRock } from './props/rocks';
import { buildPlaceholder, placeholderSpec, placeholderTop } from './props/placeholders';
import { townModel } from './town/TownModels';
import { townModels } from './town/townManifest';
import { BoxGeometry } from 'three';

/** A loaded town model's geometry (a copy), or a small marker box before the models load. */
function townModelGeometry(params: Record<string, unknown>): BufferGeometry {
  const m = townModel(String(params.model));
  if (m) return m.geometry.clone();
  const g = new BoxGeometry(1, 1, 1).translate(0, 0.5, 0).toNonIndexed();
  const n = g.getAttribute('position').count;
  g.setAttribute('color', new BufferAttribute(new Float32Array(n * 3).fill(1), 3));
  g.deleteAttribute('uv');
  return g;
}

/** A town model's footprint box (model space), or a 1 m box before the models load. */
function townBox(params: Record<string, unknown>): { min: [number, number, number]; max: [number, number, number] } {
  return townModel(String(params.model)) ?? { min: [-0.5, 0, -0.5], max: [0.5, 1, 0.5] };
}

export interface PropDef {
  build(pal: LinearPalette, params: Record<string, unknown>): BufferGeometry;
  /** Keep scatter this far from the prop's origin (m), before its scale. */
  clearRadius: number | ((params: Record<string, unknown>) => number);
  castShadow: boolean;
  /** Static collision in prop-local space (geometry passed for hull shapes). */
  collision?(geo: BufferGeometry, params: Record<string, unknown>): PropCollision;
}

/** Convex hull points from a geometry (a simplified shape, not the triangles). */
export function hullFrom(geo: BufferGeometry, shrink = 0.95): ColliderShape {
  const p = geo.getAttribute('position');
  const pts: number[] = [];
  for (let i = 0; i < p.count; i++) pts.push(p.getX(i) * shrink, p.getY(i) * shrink, p.getZ(i) * shrink);
  return { kind: 'hull', points: pts };
}

/** A prop's scatter clearance for its params and scale. */
export function clearRadiusOf(def: PropDef, params: Record<string, unknown>, scale: number): number {
  return (typeof def.clearRadius === 'number' ? def.clearRadius : def.clearRadius(params)) * scale;
}

/** A town building: footprint-sized clearance and one box collider over walls and plinth. */
function townBuilding(kind: TownBuildingKind, build: PropDef['build'], porchDepth = 0): PropDef {
  return {
    build,
    clearRadius: (p) => {
      const [w, d] = footprintOf(kind, p);
      return Math.hypot(w, d) / 2 + config.buildings.overhang + 1;
    },
    castShadow: true,
    collision: (_geo, p) => {
      const [w, d] = footprintOf(kind, p);
      const h = wallHeightOf(kind, p) + config.buildings.plinthHeight;
      const bodyD = d - porchDepth;
      return { surface: 'wood', shapes: [{ kind: 'box', center: [0, h / 2, -porchDepth / 2], half: [w / 2, h / 2, bodyD / 2] }] };
    },
  };
}

export const propTypes: Record<string, PropDef> = {
  /** An imported town model (src/world/town/townManifest.ts), by `params.model`. */
  model: {
    build: (_pal, p) => townModelGeometry(p),
    clearRadius: (p) => {
      const { min, max } = townBox(p);
      const kind = townModels[String(p.model)]?.kind;
      // Houses keep a yard clear of trees; street furniture only its own spot.
      const pad = kind === 'house' || kind === 'civic' || kind === 'store' ? config.town.yardClearance : 0.3;
      return Math.hypot(max[0] - min[0], max[2] - min[2]) / 2 + pad;
    },
    castShadow: true,
    collision: (_geo, p) => {
      const { min, max } = townBox(p);
      const kind = townModels[String(p.model)]?.kind ?? 'streetProp';
      const c: [number, number, number] = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
      const half: [number, number, number] = [(max[0] - min[0]) / 2, (max[1] - min[1]) / 2, (max[2] - min[2]) / 2];
      if (kind === 'streetProp') {
        // A post: lamps, hydrants and benches block only near their base.
        const r = Math.min(half[0], half[2], config.town.postRadius);
        return { surface: 'rock', shapes: [{ kind: 'cylinder', center: [c[0], half[1], c[2]], radius: Math.max(0.1, r), halfHeight: half[1] }] };
      }
      // Buildings and cars: their box, shrunk a little so eaves and mirrors do not catch the player.
      const k = config.town.colliderShrink;
      return { surface: kind === 'car' ? 'rock' : 'wood', shapes: [{ kind: 'box', center: c, half: [half[0] * k, half[1], half[2] * k] }] };
    },
  },
  /** A placeholder block for any building or structure (props/placeholders.ts). */
  structure: {
    build: buildPlaceholder,
    clearRadius: (p) => {
      const s = placeholderSpec(p);
      return Math.hypot(s.w, s.d) / 2 + 1.5;
    },
    castShadow: true,
    collision: (_geo, p) => {
      const s = placeholderSpec(p);
      const h = placeholderTop(s);
      const sink = config.placeholders.plinthDepth;
      // Docks and pads are walked on: their top is the surface.
      const surface = s.role === 'tank' || s.role === 'gate' ? 'rock' : 'wood';
      return { surface, shapes: [{ kind: 'box', center: [0, (h - sink) / 2, 0], half: [s.w / 2, (h + sink) / 2, s.d / 2] }] };
    },
  },
  house: townBuilding('house', buildHouse),
  shop: townBuilding('shop', buildShop),
  fireStation: townBuilding('fireStation', buildFireStation),
  rangerStation: townBuilding('rangerStation', buildRangerStation, config.buildings.rangerStation.porchDepth),
  storefront: {
    build: buildStorefront,
    clearRadius: (p) => {
      const [w, d] = footprintOf('storefront', p);
      return Math.hypot(w, d + config.buildings.storefront.sidewalkDepth) / 2 + 1;
    },
    castShadow: true,
    // The body, the sidewalk slab (walkable; autostep takes the kerb) and the veranda posts.
    collision: (_geo, p) => {
      const s = config.buildings.storefront;
      const [w, d] = footprintOf('storefront', p);
      const h = wallHeightOf('storefront', p) + s.sidewalkHeight;
      const sw = s.sidewalkDepth;
      const shapes: ColliderShape[] = [
        { kind: 'box', center: [0, h / 2, 0], half: [w / 2, h / 2, d / 2] },
        { kind: 'box', center: [0, (s.sidewalkHeight - 0.6) / 2, d / 2 + sw / 2], half: [w / 2, (s.sidewalkHeight + 0.6) / 2, sw / 2] },
      ];
      if (p.style === 'balcony' && storeysOf(p) >= 2) {
        const posts = Math.max(2, Math.round(w / 3) + 1);
        const ph = s.groundFloor + 3;
        for (let i = 0; i < posts; i++) shapes.push({ kind: 'box', center: [(i / (posts - 1) - 0.5) * (w - 0.3), s.sidewalkHeight + ph / 2, d / 2 + sw - 0.47], half: [0.08, ph / 2, 0.08] });
      }
      return { surface: 'paved', shapes };
    },
  },
  streetLamp: {
    build: buildStreetLamp,
    clearRadius: 1,
    castShadow: true,
    collision: () => ({ surface: 'rock', shapes: [{ kind: 'cylinder', center: [0, config.buildings.streetLamp.height / 2, 0], radius: 0.12, halfHeight: config.buildings.streetLamp.height / 2 }] }),
  },
  bridge: {
    build: buildBridge,
    clearRadius: (p) => Number(p.length ?? 14) / 2 + 2,
    castShadow: true,
    // The deck is level with the road, so only the railings block.
    collision: (_geo, p) => {
      const len = Number(p.length ?? 14);
      const wid = Number(p.width ?? 8);
      const h = config.buildings.bridge.railHeight;
      return {
        surface: 'wood',
        shapes: [-1, 1].map((sx) => ({ kind: 'box' as const, center: [sx * (wid / 2 - 0.15), h / 2, 0] as [number, number, number], half: [0.12, h / 2, len / 2] as [number, number, number] })),
      };
    },
  },
  rock: {
    build: (pal, p) => buildRock(pal, Number(p.variant ?? 0), 1),
    clearRadius: 2,
    castShadow: true,
    collision: (geo) => ({ shapes: [hullFrom(geo)], surface: 'rock' }),
  },
  boulder: {
    build: (pal, p) => buildRock(pal, Number(p.variant ?? 1), 2.6),
    clearRadius: 5,
    castShadow: true,
    collision: (geo) => ({ shapes: [hullFrom(geo)], surface: 'rock' }),
  },
  lookoutTower: {
    build: (pal) => buildLookoutTower(pal),
    clearRadius: 10,
    castShadow: true,
    // Scenery for now: legs, footings and the stair column block the player.
    collision: () => ({
      surface: 'wood',
      shapes: [
        ...[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sz]): ColliderShape => ({ kind: 'cylinder', center: [sx * 4.05, 1.6, sz * 4.05], radius: 0.45, halfHeight: 1.6 })),
        { kind: 'box', center: [0.9, 1.6, 0], half: [0.7, 1.6, 2.6] },
      ],
    }),
  },
};

/** Prop types that are drawn by the vegetation system instead (instanced trees). */
export const treePropTypes = new Set(['pine', 'oak']);
