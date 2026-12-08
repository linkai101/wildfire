/**
 * Water a fire engine can take: hydrants (the town's `firehydrant` models) and
 * open water it can draft from (the lake). Pure: no Three.js; the ground and
 * the water come in as functions.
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

/**
 * Where a hard suction hose from an intake at `intake` (world x, y, z) can
 * reach water deep enough to draft: the nearest such point within the hose's
 * length, or null (no water, too far, or the intake too high above it).
 */
export function draftSite(intake: [number, number, number], water: WaterQuery, t: DraftTuning): { x: number; z: number; distance: number; lift: number } | null {
  if (water.level === null) return null;
  const lift = intake[1] - water.level;
  if (lift > t.maxLift) return null;
  const step = Math.max(0.05, t.searchStep);
  const n = Math.ceil(t.suctionLength / step);
  let best: { x: number; z: number; distance: number; lift: number } | null = null;
  for (let i = -n; i <= n; i++) {
    for (let j = -n; j <= n; j++) {
      const dx = i * step, dz = j * step;
      const d = Math.hypot(dx, dz);
      if (d > t.suctionLength || (best && d >= best.distance)) continue;
      const x = intake[0] + dx, z = intake[2] + dz;
      if (water.depthAt(x, z) >= t.minDepth) best = { x, z, distance: d, lift };
    }
  }
  return best;
}
