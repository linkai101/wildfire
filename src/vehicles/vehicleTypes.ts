/**
 * Shapes the vehicle code shares. Pure: no Three.js, no Rapier.
 */

export type Vec3 = [number, number, number];

/** What a vehicle allows: driving it, connecting hose lines, taking water from a hydrant, drafting from open water. */
export type Capability = 'drive' | 'hoses' | 'hydrant' | 'draft';
export const CAPABILITIES: readonly Capability[] = ['drive', 'hoses', 'hydrant', 'draft'];

/**
 * A connection point on a vehicle, in model space (+Z forward, +X left):
 *   discharge  an outlet an attack hose line couples to
 *   reel       the booster reel (a hose line that is always coupled, pulled off the reel)
 *   intake     where water comes in: a supply line from a hydrant, or (if `suction`) a hard suction hose for drafting
 */
export interface PortDef {
  id: string;
  kind: 'discharge' | 'reel' | 'intake';
  /** Takes a hard suction hose (drafting). */
  suction?: boolean;
  pos: Vec3;
  /** Unit vector the coupling faces (model space). */
  dir: Vec3;
}

/** An axis-aligned box in model space (collision). */
export interface LocalBox {
  min: Vec3;
  max: Vec3;
}
