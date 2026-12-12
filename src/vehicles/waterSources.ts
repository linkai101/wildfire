/**
 * Water a fire engine can take: hydrants (the town's `firehydrant` models) and
 * water it can draft from (the lake, and the portable tanks, `dropTank` props,
 * on the training ground). Pure: no Three.js; the ground and the water come in
 * as functions.
 */

export interface Hydrant {
  id: string;
  x: number;
  z: number;
}

/** The hydrants among a level's props. */
export function hydrantsOf(props: { id: string; type: string; position: number[]; params?: Record<string, unknown> }[]): Hydrant[] {
  return props.filter((p) => p.type === 'model' && p.params?.model === 'firehydrant').map((p) => ({ id: p.id, x: p.position[0], z: p.position[2] }));
}

/** The nearest hydrant within `reach` m of (x, z), or null. */
export function nearestHydrant(list: Hydrant[], x: number, z: number, reach: number): { hydrant: Hydrant; distance: number } | null {
  let best: Hydrant | null = null;
  let bd = reach;
  for (const h of list) {
    const d = Math.hypot(h.x - x, h.z - z);
    if (d <= bd) {
      best = h;
      bd = d;
    }
  }
  return best ? { hydrant: best, distance: bd } : null;
}

export interface DraftTuning {
  /** Hard suction hose length (m, level distance). */
  suctionLength: number;
  /** Most the intake may stand above the water surface (m). */
  maxLift: number;
  /** Least water depth for the strainer (m). */
  minDepth: number;
  /** Sampling step (m). */
  searchStep: number;
}

export interface WaterQuery {
  /** Water surface height, or null when there is no water. */
  level: number | null;
  /** Water depth at (x, z): negative on dry ground. */
  depthAt(x: number, z: number): number;
}

/** Where the strainer goes: the point in the water, how far (level) from the intake, the lift, the water's surface, and what water it is. */
export interface DraftSite {
  x: number;
  z: number;
  distance: number;
  lift: number;
  level: number;
  source: 'lake' | 'tank';
}

/**
 * Where a hard suction hose from an intake at `intake` (world x, y, z) can
 * reach water deep enough to draft: the nearest such point within the hose's
 * length, or null (no water, too far, or the intake too high above it).
 */
export function draftSite(intake: [number, number, number], water: WaterQuery, t: DraftTuning): DraftSite | null {
  if (water.level === null) return null;
  const lift = intake[1] - water.level;
  if (lift > t.maxLift) return null;
  const step = Math.max(0.05, t.searchStep);
  const n = Math.ceil(t.suctionLength / step);
  let best: DraftSite | null = null;
  for (let i = -n; i <= n; i++) {
    for (let j = -n; j <= n; j++) {
      const dx = i * step, dz = j * step;
      const d = Math.hypot(dx, dz);
      if (d > t.suctionLength || (best && d >= best.distance)) continue;
      const x = intake[0] + dx, z = intake[2] + dz;
      if (water.depthAt(x, z) >= t.minDepth) best = { x, z, distance: d, lift, level: water.level, source: 'lake' };
    }
  }
  return best;
}

/** A portable tank to draft from: its centre, turn (about +Y, as props), half sizes, the ground under it and how deep its water is. */
export interface DraftTank {
  id: string;
  x: number;
  z: number;
  rotY: number;
  halfW: number;
  halfD: number;
  ground: number;
  water: number;
}

/** The tanks among a level's props (`dropTank`), sized by `size` and set on the ground by `groundAt`. */
export function tanksOf(
  props: { id: string; type: string; position: number[]; rotationY?: number; params?: Record<string, unknown> }[],
  size: (params: Record<string, unknown>) => { w: number; d: number; water: number },
  groundAt: (x: number, z: number) => number,
): DraftTank[] {
  return props
    .filter((p) => p.type === 'dropTank')
    .map((p) => {
      const s = size(p.params ?? {});
      const [x, , z] = p.position;
      return { id: p.id, x, z, rotY: p.rotationY ?? 0, halfW: s.w / 2, halfD: s.d / 2, ground: groundAt(x, z) + (p.position[1] ?? 0), water: s.water };
    });
}

/** The strainer keeps this far (m) inside a tank's walls. */
export const TANK_WALL_GAP = 0.35;

/**
 * Where a hard suction from `intake` reaches into one of the tanks: the
 * nearest point of its water (inside its walls by TANK_WALL_GAP) within the
 * hose's length, if the water is deep enough and the lift low enough; or null.
 */
export function tankDraftSite(intake: [number, number, number], tanks: DraftTank[], t: DraftTuning): DraftSite | null {
  let best: DraftSite | null = null;
  for (const k of tanks) {
    if (k.water < t.minDepth) continue;
    const level = k.ground + k.water;
    const lift = intake[1] - level;
    if (lift > t.maxLift) continue;
    // Into the tank's frame (props turn about +Y as three.js does), clamp, and back.
    const c = Math.cos(k.rotY), s = Math.sin(k.rotY);
    const dx = intake[0] - k.x, dz = intake[2] - k.z;
    const lx = dx * c - dz * s, lz = dx * s + dz * c;
    const hw = Math.max(0, k.halfW - TANK_WALL_GAP), hd = Math.max(0, k.halfD - TANK_WALL_GAP);
    const px = Math.max(-hw, Math.min(hw, lx)), pz = Math.max(-hd, Math.min(hd, lz));
    const x = k.x + px * c + pz * s, z = k.z - px * s + pz * c;
    const distance = Math.hypot(x - intake[0], z - intake[2]);
    if (distance > t.suctionLength || (best && distance >= best.distance)) continue;
    best = { x, z, distance, lift, level, source: 'tank' };
  }
  return best;
}
