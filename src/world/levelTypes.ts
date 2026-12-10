/** Level data schema (src/data/level.json). Pure types, no Three.js. */

export type Vec2 = [number, number];
export type Vec3 = [number, number, number];

export type Patch =
  /**
   * Blend ground toward a fixed height (or the natural height at the centre).
   * `overPaths`: a building pad, levelled after the paths, so a trail or road
   * ending beside it cannot tilt it.
   */
  | { kind: 'flatten'; center: Vec2; radius: number; height?: number; falloff?: number; overPaths?: boolean }
  /** Add (or with a negative amount, remove) a smooth mound. */
  | { kind: 'raise'; center: Vec2; radius: number; amount: number };

/** A lake: shoreline control points (a closed loop, smoothed into a spline). */
export interface LakeDef {
  outline: Vec2[];
}

/** What a path is made of: a worn dirt trail, a gravel street or a paved road. */
export type PathSurface = 'dirt' | 'gravel' | 'paved';
export const PATH_SURFACES: readonly PathSurface[] = ['dirt', 'gravel', 'paved'];

export interface LevelPath {
  id: string;
  points: Vec2[];
  width: number;
  /** Default 'dirt'. */
  surface?: PathSurface;
  /** Paved only: draw lane markings (default true). Off for parking lots and pads. */
  markings?: boolean;
  /**
   * Paved roads only: `false` draws it in plain asphalt, without edge or
   * centre lines, keeping its junctions (a parking lot's entrance).
   */
  lines?: boolean;
  /**
   * Paved only: a raised sidewalk this wide (m) on each side, behind a curb
   * (town streets). The ground is level under it and nothing grows on it.
   */
  sidewalk?: number;
  /** Paved only: a concrete driveway (no shoulders or markings); sidewalks run on across its mouth. */
  driveway?: boolean;
  /**
   * Paved only: a round turnaround (cul-de-sac) centred on the first point,
   * `width` across (plus `sidewalk` around it). Give a second point a few
   * centimetres away; the street ends at the centre.
   */
  culdesac?: boolean;
  /**
   * Dirt or gravel only: draw it as an unpaved road from the "Modular Roads -
   * Dirt roads" pack, in this look (config.roads.dirt.looks: `stony`,
   * `grassy`, or `yard`, a plain pad with no ruts). Without a look the path
   * stays painted into the ground (a trail). `width` is edge to edge. A path
   * whose first and last points meet is a loop (a turnaround).
   */
  look?: string;
  /**
   * Paved only: a parking lot. An aisle `aisle` m wide runs down the path,
   * with a row of 90-degree stalls (`stall`: width along the aisle and depth,
   * m) on each side; `width` is the whole lot. Defaults from
   * config.roads.parking (the aisle: what the stalls leave).
   */
  parking?: { aisle?: number; stall?: [number, number] };
  /**
   * Even out the road's long profile over about this many metres: it cuts
   * through rises and fills dips instead of following every bump. Off when
   * absent; for roads, not trails.
   */
  smooth?: number;
}

export interface LevelZone {
  id: string;
  polygon: Vec2[];
  species: Record<string, number>;
  density: number;
  /** How much the biome's organic clearings open this zone: 1 (default) fully, 0 not at all. */
  clearings?: number;
  seed: number;
}

export interface LevelProp {
  id: string;
  type: string;
  position: Vec3;
  rotationY: number;
  scale: number;
  params?: Record<string, unknown>;
}

/**
 * `arrival`: where an interaction puts the player (y is the feet's height above the ground).
 * `vehicleSpot`: a place to park the fire engine (the debug panel lists them); y is ignored, and its front faces the way the marker does.
 */
export type MarkerKind = 'playerSpawn' | 'actorSpawn' | 'cameraPoint' | 'arrival' | 'vehicleSpot';

export interface LevelMarker {
  id: string;
  kind: MarkerKind;
  position: Vec3;
  rotationY?: number;
}

export interface LevelTrigger {
  id: string;
  shape: 'box' | 'sphere';
  position: Vec3;
  size: number[];
  tags: string[];
}

/**
 * One kind of kit dressing in an area: clusters of models (kit model or set
 * names, src/world/kit/manifest.ts). A set is chosen per cluster by weight;
 * each item picks a member of that set.
 */
export interface DressingLayer {
  models: Record<string, number>;
  clusters: number;
  /** Items per cluster, inclusive. */
  perCluster: [number, number];
  /** Cluster radius (m). */
  spread: number;
  scale: [number, number];
  /** Minimum distance between items of this layer (m). */
  spacing?: number;
  /** Extra clearance from trail edges (m); negative lets items onto the trail. Default 0.5. */
  pathMargin?: number;
  /** Steepest ground allowed, 0 flat .. 1 vertical. Default 0.6. */
  maxSlope?: number;
  /** Metres pushed into the ground per unit scale. */
  sink?: number;
  /** Largest random lean (radians). */
  tilt?: number;
  /** Cluster centres fall in this band of the radius (fractions). Default [0, 1]. */
  ring?: [number, number];
}

export interface DressingArea {
  id: string;
  center: Vec2;
  radius: number;
  seed: number;
  /** Keep the procedural tree scatter out of this circle. */
  clearVegetation?: boolean;
  layers: DressingLayer[];
}

/** Models along a level path, between fractions `from` and `to` of its length. */
export interface PathDressing {
  id: string;
  /** A level path id, or "@lake" for the lake shoreline (offsets then run outward from the water). */
  path: string;
  seed: number;
  from: number;
  to: number;
  /** Mean distance between items along the path (m). */
  spacing: number;
  /** Lateral offset from the centreline (m): [min, max]. */
  offset: [number, number];
  sides?: 'both' | 'left' | 'right' | 'center';
  models: Record<string, number>;
  scale: [number, number];
  /** Spacing jitter as a fraction. Default 0.25. */
  jitter?: number;
  /** Probability that each step places an item. */
  chance?: number;
  sink?: number;
  pathMargin?: number;
  maxSlope?: number;
}

export interface Level {
  version: 1;
  biome: 'pineMeadow' | 'californiaFoothills';
  /**
   * The map's square: `size` metres, centred on `center` (default [0, 0]),
   * built in detail. `playArea` is the ground the player may walk, a closed
   * polygon inside the square (default: the whole square); detail thins out
   * past it (src/world/playArea.ts). Maps of one world (src/data/world.json)
   * share coordinates and the seed.
   */
  terrain: { size: number; center?: Vec2; playArea?: Vec2[]; seed: number; patches: Patch[]; lake?: LakeDef };
  paths: LevelPath[];
  zones: LevelZone[];
  props: LevelProp[];
  /** Kit-model dressing (areas and trail edges). */
  dressing?: { areas: DressingArea[]; paths: PathDressing[] };
  markers: LevelMarker[];
  triggers: LevelTrigger[];
  defaultArtPreset: string;
}

/** An axis-aligned rectangle in world x/z. */
export interface Rect {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
}

/** The map's square (the play area lies inside it). */
export function playableRect(level: Pick<Level, 'terrain'>): Rect {
  const [cx, cz] = level.terrain.center ?? [0, 0];
  const h = level.terrain.size / 2;
  return { minX: cx - h, minZ: cz - h, maxX: cx + h, maxZ: cz + h };
}

export function inRect(r: Rect, x: number, z: number, margin = 0): boolean {
  return x >= r.minX - margin && x <= r.maxX + margin && z >= r.minZ - margin && z <= r.maxZ + margin;
}

/** `r` grown by `by` on every side. */
export function growRect(r: Rect, by: number): Rect {
  return { minX: r.minX - by, minZ: r.minZ - by, maxX: r.maxX + by, maxZ: r.maxZ + by };
}

/** The rectangle's corners as a polygon (counter-clockwise seen from above, -Z north). */
export function rectPolygon(r: Rect): Vec2[] {
  return [
    [r.minX, r.minZ],
    [r.minX, r.maxZ],
    [r.maxX, r.maxZ],
    [r.maxX, r.minZ],
  ];
}

/** Distance from a point to a rectangle (0 inside). */
export function rectDistance(r: Rect, x: number, z: number): number {
  const dx = Math.max(r.minX - x, 0, x - r.maxX);
  const dz = Math.max(r.minZ - z, 0, z - r.maxZ);
  return Math.hypot(dx, dz);
}
