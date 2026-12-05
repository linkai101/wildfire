/**
 * What grows at a point: blends of four habitats (forest floor, open meadow,
 * lake shore, trail edge) and a dryness value. Both the ground colour and the
 * ground-cover scatter read it, so plants match the ground they stand on.
 * Pure: no Three.js.
 */
import { clamp, smoothstep } from './noise';

export type HabitatName = 'forestFloor' | 'meadow' | 'shore' | 'trailEdge';

export interface HabitatInputs {
  /** Tree cover 0..1 (WorldFields.forestDensity). */
  forest: number;
  /** Signed distance to the lake shore (m, negative = in the water); Infinity without a lake. */
  shore: number;
  /** Distance beyond the nearest trail edge (m, negative = on the trail); Infinity away from trails. */
  trailEdge: number;
  /** Ground height minus the mean height around it (m): negative in hollows, positive on knolls. */
  relief: number;
  /** Slope aspect toward the dry direction, -1..1, already scaled by steepness. */
  aspect: number;
  /** Large-scale noise 0..1 for patchy variation. */
  patch: number;
}

export interface HabitatRules {
  /** Forest floor ramps in over this range of tree cover. */
  forestFrom: number;
  forestTo: number;
  /** Width (m) of the shore band and of the trampled band beside trails. */
  shoreWidth: number;
  trailEdgeWidth: number;
  /** Base dryness, and how much patch noise, sunny aspect and hollows move it. */
  dryness: number;
  patchGain: number;
  aspectGain: number;
  /** Dryness lost per metre of hollow (gained per metre of knoll). */
  reliefGain: number;
}

export interface Habitat {
  /** Weights 0..1 that sum to 1. */
  forestFloor: number;
  meadow: number;
  shore: number;
  trailEdge: number;
  /** 0 lush green .. 1 dry gold. */
  dryness: number;
}

export function habitatAt(i: HabitatInputs, r: HabitatRules, out: Habitat): Habitat {
  // Shore wins, then the trail edge, then forest vs meadow share the rest.
  const shore = i.shore >= 0 ? 1 - smoothstep(0, r.shoreWidth, i.shore) : 0;
  const edge = i.trailEdge >= 0 ? (1 - smoothstep(0, r.trailEdgeWidth, i.trailEdge)) * (1 - shore) : 0;
  const rest = 1 - shore - edge;
  const forest = smoothstep(r.forestFrom, r.forestTo, i.forest) * rest;
  out.shore = shore;
  out.trailEdge = edge;
  out.forestFloor = forest;
  out.meadow = rest - forest;
  let dry = r.dryness + (i.patch - 0.5) * r.patchGain + i.aspect * r.aspectGain + i.relief * r.reliefGain;
  // Water and shade keep ground green.
  dry -= shore * 0.6 + forest * 0.3;
  out.dryness = clamp(dry, 0, 1);
  return out;
}

/** Pick a habitat from its weights with a uniform random number. */
export function pickHabitat(h: Habitat, u: number): HabitatName {
  let t = u;
  if ((t -= h.shore) < 0) return 'shore';
  if ((t -= h.trailEdge) < 0) return 'trailEdge';
  if ((t -= h.forestFloor) < 0) return 'forestFloor';
  return 'meadow';
}
