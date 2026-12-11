/**
 * Bearings (azimuths) as a lookout reads them off the fire finder: degrees
 * clockwise from north (-Z), 0 to 360. Pure: no Three.js, no DOM.
 * src/lookout/FireFinder.ts turns the sights and takes readings with it.
 */

/** A bearing into 0..360. */
export function wrapDeg(deg: number): number {
  const d = deg % 360;
  return d < 0 ? d + 360 : d || 0;
}

/** From one bearing to another the shorter way round: -180..180 (positive: clockwise). */
export function bearingDiff(from: number, to: number): number {
  const d = wrapDeg(to - from);
  return d > 180 ? d - 360 : d;
}

/** The bearing from (x, z) to (tx, tz). */
export function azimuth(x: number, z: number, tx: number, tz: number): number {
  return wrapDeg((Math.atan2(tx - x, -(tz - z)) * 180) / Math.PI);
}

/** A bearing as a lookout reads it: three whole degrees ("007", "325"; 360 reads "000"). */
export function formatBearing(deg: number): string {
  return String(Math.round(wrapDeg(deg)) % 360).padStart(3, '0');
}

const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;

/** The nearest of the eight compass points (N, NE, E, … NW), each 45° wide and centered on its bearing. */
export function compassPoint(deg: number): (typeof POINTS)[number] {
  return POINTS[Math.round(wrapDeg(deg) / 45) % 8];
}

/** The player's yaw (radians; 0 looks along -Z, turning left is positive) as a bearing, and back. */
export function yawToBearing(yaw: number): number {
  return wrapDeg((-yaw * 180) / Math.PI);
}

export function bearingToYaw(deg: number): number {
  return (-wrapDeg(deg) * Math.PI) / 180;
}

/** Turning the view by `dyaw` radians (the player's convention) turns a bearing by this many degrees (clockwise +). */
export function turnDegrees(dyaw: number): number {
  return (-dyaw * 180) / Math.PI;
}

/** A reading is on a target when it is within `within` degrees of the bearing to it. */
export function onTarget(reading: number, target: number, within: number): boolean {
  return Math.abs(bearingDiff(target, reading)) <= within;
}
