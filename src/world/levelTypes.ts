/** Level data schema (src/data/level.json). Pure types, no Three.js. */

export type Vec2 = [number, number];
export type Vec3 = [number, number, number];

export type Patch =
  /** Blend ground toward a fixed height (or the natural height at the centre). */
  | { kind: 'flatten'; center: Vec2; radius: number; height?: number; falloff?: number }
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

export type MarkerKind = 'playerSpawn' | 'vantage' | 'actorSpawn' | 'cameraPoint';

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
  terrain: { size: number; seed: number; patches: Patch[]; lake?: LakeDef };
  paths: LevelPath[];
  zones: LevelZone[];
  props: LevelProp[];
  /** Kit-model dressing (areas and trail edges). */
  dressing?: { areas: DressingArea[]; paths: PathDressing[] };
  markers: LevelMarker[];
  triggers: LevelTrigger[];
  defaultArtPreset: string;
}
