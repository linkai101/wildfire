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
  buildBridge, buildFireStation, buildHouse, buildLookoutGlass, buildLookoutInterior, buildLookoutTower, lookoutLights, buildRangerStation, buildShop, buildStorefront, buildStreetLamp,
  footprintOf, storeysOf, wallHeightOf, type TownBuildingKind,
} from './props/buildings';
import { buildRock } from './props/rocks';
import { buildDock, buildLakeGauge, dockSize, gaugeSize } from './props/lakeside';
import { cabFurnitureCollision, lookoutCollision, lookoutLayout } from './props/lookoutLayout';
import { buildPlaceholder, placeholderSpec, placeholderTop } from './props/placeholders';
import { buildFirehouse, paramsBays } from './props/firehouse';
import { firehouseColliders, firehouseLayout, type Box } from './props/firehouseLayout';
import {
  buildCone, buildContainer, buildDrillTower, buildDropTank, buildDrum, buildFlagpole, buildHoseRack, buildPallets, buildPropHouse, buildRailFence, buildStationSign,
  drillTowerSize, dropTankSize, palletStack,
} from './props/training';
import { townModel } from './town/TownModels';
import { townModels } from './town/townManifest';
import { cabinColliders } from './town/cabinCollider';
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
  /** Keep scatter this far from the prop's origin (m), before its scale (or from `clearCenter`). */
  clearRadius: number | ((params: Record<string, unknown>) => number);
  /** Where that clearance is centred (prop-local x, z, before scale), for a prop that reaches out from its origin (the dock). */
  clearCenter?(params: Record<string, unknown>): [number, number];
  castShadow: boolean;
  /** Static collision in prop-local space (geometry passed for hull shapes). */
  collision?(geo: BufferGeometry, params: Record<string, unknown>): PropCollision;
  /**
   * Points (prop-local x, z, before scale) that must stand on the ground, such
   * as a tower's footings: the prop is set at the lowest ground under them, so
   * none hangs in the air (the footings reach down to hide the rest).
   */
  footings?(params: Record<string, unknown>): [number, number][];
  /** See-through parts (window glass) in prop-local space: World draws them with a glass material, without shadows. */
  glass?(params: Record<string, unknown>): BufferGeometry | null;
  /** Local lights in prop-local space (see art.localLights). */
  lights?(params: Record<string, unknown>): PropLight[];
}

/** A small local light: position (prop-local), colour, strength, reach (m), and a glowing bulb and halo (radius, m). */
export interface PropLight {
  pos: [number, number, number];
  color: string;
  intensity: number;
  radius: number;
  bulb: number;
  halo: number;
}

/** Convex hull points from a geometry (a simplified shape, not the triangles). */
export function hullFrom(geo: BufferGeometry, shrink = 0.95): ColliderShape {
  const p = geo.getAttribute('position');
  const pts: number[] = [];
  for (let i = 0; i < p.count; i++) pts.push(p.getX(i) * shrink, p.getY(i) * shrink, p.getZ(i) * shrink);
  return { kind: 'hull', points: pts };
}

/** World (x, z) of a prop's footings, or just its origin. */
export function footingsOf(def: PropDef, params: Record<string, unknown>, pos: [number, number], rotY: number, scale: number): [number, number][] {
  const pts = def.footings?.(params);
  if (!pts?.length) return [pos];
  const c = Math.cos(rotY), s = Math.sin(rotY);
  // Three.js rotation about +Y, as transformShape.
  return pts.map(([x, z]) => [pos[0] + (x * c + z * s) * scale, pos[1] + (-x * s + z * c) * scale]);
}

/** Where a prop's scatter clearance is centred in the world: its origin, or its `clearCenter` placed as the prop is. */
export function clearCenterOf(def: PropDef, params: Record<string, unknown>, pos: [number, number], rotY: number, scale: number): [number, number] {
  const p = def.clearCenter?.(params);
  if (!p) return pos;
  const c = Math.cos(rotY), s = Math.sin(rotY);
  return [pos[0] + (p[0] * c + p[1] * s) * scale, pos[1] + (-p[0] * s + p[1] * c) * scale];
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

/** A layout box as a collider. */
const boxShape = (b: Box): ColliderShape => ({
  kind: 'box',
  center: [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2],
  half: [(b.max[0] - b.min[0]) / 2, (b.max[1] - b.min[1]) / 2, (b.max[2] - b.min[2]) / 2],
});
/** A box collider standing on the ground: w x h x d, centred on (x, z). */
const standing = (w: number, h: number, d: number, x = 0, z = 0): ColliderShape => ({ kind: 'box', center: [x, h / 2, z], half: [w / 2, h / 2, d / 2] });
/** A post or round thing standing on the ground. */
const post = (r: number, h: number): ColliderShape => ({ kind: 'cylinder', center: [0, h / 2, 0], radius: r, halfHeight: h / 2 });

/** The tower's pier corners: it stands on the lowest ground under them. */
function towerFootings(): [number, number][] {
  return lookoutLayout(config.buildings.lookout).piers.flatMap((p) => [[p.min[0], p.min[2]], [p.max[0], p.max[2]], [p.min[0], p.max[2]], [p.max[0], p.min[2]]] as [number, number][]);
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
      // Things on a desk or a cabinet top never block.
      if (kind === 'tabletop') return { surface: 'wood', shapes: [] };
      if (kind === 'streetProp' || kind === 'sign') {
        // A post: lamps, hydrants and benches block only near their base. A sign's post stands at its origin, behind the plate.
        const r = Math.min(half[0], half[2], config.town.postRadius);
        const [px, pz] = kind === 'sign' ? [0, 0] : [c[0], c[2]];
        return { surface: 'rock', shapes: [{ kind: 'cylinder', center: [px, half[1], pz], radius: Math.max(0.1, r), halfHeight: half[1] }] };
      }
      // The log cabin: its walls round the doorway, which the hose's water goes through when the door is open.
      if (townModels[String(p.model)]?.pack === 'cabin' && townModel(String(p.model))) {
        const c = config.town.logCabin;
        return { surface: 'wood', shapes: cabinColliders(c.collider, c.scale, c.grow, c.door !== 'shut') };
      }
      // Buildings, cars and furniture: their box, shrunk a little so eaves and mirrors do not catch the player.
      const k = config.town.colliderShrink;
      if (kind === 'furniture' && p.interior) {
        // In the lookout cab, too tall to jump onto (a table, a counter, the desk).
        const top = Math.max(max[1], config.buildings.lookout.interior.blockHeight);
        return { surface: 'wood', shapes: [{ kind: 'box', center: [c[0], (min[1] + top) / 2, c[2]], half: [half[0] * k, (top - min[1]) / 2, half[2] * k] }] };
      }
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
  // Left high and dry by the lake's drop.
  dock: {
    build: (_pal, p) => buildDock(p),
    // Round its middle: the deck runs out along local +z from its shore end.
    clearRadius: (p) => dockSize(p).length / 2 + 1,
    clearCenter: (p) => [0, dockSize(p).length / 2],
    castShadow: true,
    // The deck to walk on (the piles are thin).
    collision: (_geo, p) => {
      const d = dockSize(p);
      return { surface: 'wood', shapes: [{ kind: 'box', center: [0, d.deck - 0.06, d.length / 2], half: [d.width / 2, 0.06, d.length / 2] }] };
    },
  },
  lakeGauge: {
    build: (_pal, p) => buildLakeGauge(p),
    clearRadius: 1,
    castShadow: true,
    collision: (_geo, p) => {
      const h = gaugeSize(p).height;
      return { surface: 'wood', shapes: [{ kind: 'box', center: [0, h / 2, 0], half: [0.08, h / 2, 0.08] }] };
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
    build: buildLookoutTower,
    clearRadius: 10,
    castShadow: true,
    // Every frame member, the stair (gated at its foot), landings, catwalk, rails, and the cab's walls and open door.
    collision: () => ({ surface: 'wood', shapes: lookoutCollision(lookoutLayout(config.buildings.lookout), { catwalk: config.buildings.lookout.catwalkBlock, furniture: config.buildings.lookout.interior.blockHeight }) }),
    footings: towerFootings,
    glass: () => buildLookoutGlass(),
  },
  /**
   * The town's fire station (props/firehouse.ts): the apparatus hall (walkable inside), the quarters and the hose
   * tower. `params.doors` ([true, false]) opens or shuts each bay door.
   */
  firehouse: {
    build: buildFirehouse,
    clearRadius: () => Math.hypot(...config.buildings.firehouse.footprint) / 2 + 1,
    castShadow: true,
    collision: (_geo, p) => {
      const c = config.buildings.firehouse;
      return { surface: 'paved', shapes: firehouseColliders(firehouseLayout(paramsBays(c, p)), c.blockHeight).map(boxShape) };
    },
  },
  // The training ground (props/training.ts).
  drillTower: {
    build: buildDrillTower,
    clearRadius: (p) => {
      const s = drillTowerSize(p);
      return Math.hypot(s.w + s.stair * 2, s.d) / 2 + 1;
    },
    castShadow: true,
    collision: (_geo, p) => {
      const s = drillTowerSize(p);
      const h = s.height + config.buildings.training.drillTower.parapet;
      return { surface: 'rock', shapes: [standing(s.w, h, s.d), standing(s.stair, h, s.d, s.w / 2 + s.stair / 2)] };
    },
  },
  /** A portable tank of water to draft from (vehicles/waterSources.ts finds it). */
  dropTank: {
    build: buildDropTank,
    clearRadius: (p) => Math.hypot(dropTankSize(p).w, dropTankSize(p).d) / 2 + 1,
    castShadow: true,
    collision: (_geo, p) => {
      const s = dropTankSize(p);
      return { surface: 'rock', shapes: [standing(s.w + 0.1, s.height, s.d + 0.1)] };
    },
  },
  trafficCone: {
    build: () => buildCone(),
    clearRadius: 0.4,
    castShadow: true,
    collision: () => ({ surface: 'rock', shapes: [post(config.buildings.training.cone.base / 2, config.buildings.training.cone.height)] }),
  },
  drum: {
    build: buildDrum,
    clearRadius: 0.5,
    castShadow: true,
    collision: () => ({ surface: 'rock', shapes: [post(config.buildings.training.drum.radius, config.buildings.training.drum.height)] }),
  },
  pallets: {
    build: buildPallets,
    clearRadius: 1,
    castShadow: true,
    collision: (_geo, p) => {
      const s = palletStack(p);
      return { surface: 'wood', shapes: [standing(s.w, Math.max(s.h, config.buildings.firehouse.blockHeight), s.d)] };
    },
  },
  hoseRack: {
    build: buildHoseRack,
    clearRadius: 2.5,
    castShadow: true,
    collision: () => {
      const c = config.buildings.training.hoseRack;
      return { surface: 'wood', shapes: [standing(c.length, c.height, c.spread * 0.6)] };
    },
  },
  flagpole: {
    build: buildFlagpole,
    clearRadius: 1,
    castShadow: true,
    collision: () => ({ surface: 'rock', shapes: [post(0.12, config.buildings.training.flagpole.height)] }),
  },
  /** A straight run of post-and-rail fence, `params.length` m along local X. */
  railFence: {
    build: buildRailFence,
    clearRadius: 0.5,
    castShadow: true,
    collision: (_geo, p) => ({ surface: 'wood', shapes: [standing(Number(p.length ?? 10), config.buildings.training.fence.height, 0.25)] }),
  },
  container: {
    build: buildContainer,
    clearRadius: 4,
    castShadow: true,
    collision: () => {
      const [l, h, w] = config.buildings.training.container.size;
      return { surface: 'rock', shapes: [standing(l, h, w)] };
    },
  },
  propHouse: {
    build: buildPropHouse,
    clearRadius: 3,
    castShadow: true,
    collision: () => {
      const c = config.buildings.training.propHouse;
      return { surface: 'wood', shapes: [standing(c.footprint[0], c.height, c.footprint[1])] };
    },
  },
  stationSign: {
    build: buildStationSign,
    clearRadius: 2.5,
    castShadow: true,
    collision: () => {
      const c = config.buildings.training.sign;
      return { surface: 'rock', shapes: [standing(c.width + 0.6, c.base + c.height, 0.6)] };
    },
  },
  /** The cab's furniture and its desk lamp's light: placed with the tower (same position and rotation), so a scene can swap it. */
  lookoutInterior: {
    build: (pal) => buildLookoutInterior(pal),
    clearRadius: 0,
    castShadow: true,
    collision: () => ({ surface: 'wood', shapes: cabFurnitureCollision(config.buildings.lookout) }),
    lights: () => lookoutLights(),
    // Grounded exactly as the tower is.
    footings: towerFootings,
  },
};

/** Prop types that are drawn by the vegetation system instead (instanced trees). */
export const treePropTypes = new Set(['pine', 'oak']);
