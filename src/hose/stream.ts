/**
 * A water stream from a nozzle: where it lands, and how pressure builds and
 * bleeds in the line. Pure: no Three.js.
 */
export type V3 = [number, number, number];

export interface StreamPhysics {
  /** Water speed leaving the tip (m/s). */
  speed: number;
  /** Linear drag (per second). */
  drag: number;
  /** Gravity (m/s², positive down). */
  gravity: number;
}

export interface Impact {
  x: number;
  y: number;
  z: number;
  /** Seconds in flight, and level distance from the nozzle (m). */
  t: number;
  distance: number;
  /** It hit something solid (a tree, a wall, the truck), not the ground. */
  solid?: boolean;
}

/**
 * March the centre of the stream from `origin` along unit `dir` until it
 * meets the ground (or `maxTime` passes: null). Same integration as the
 * drawn droplets, so the water lands where it is seen to. `blocked`, if
 * given, is asked about each step's segment (from x, y, z by dx, dy, dz) and
 * returns how far along it (0..1) something solid stops the water, or null.
 */
export type BlockedBy = (x: number, y: number, z: number, dx: number, dy: number, dz: number) => number | null;

export function streamImpact(origin: V3, dir: V3, s: StreamPhysics, groundAt: (x: number, z: number) => number, step = 0.03, maxTime = 4, blocked?: BlockedBy): Impact | null {
  let [x, y, z] = origin;
  let vx = dir[0] * s.speed, vy = dir[1] * s.speed, vz = dir[2] * s.speed;
  let prevY = y, prevG = groundAt(x, z);
  if (prevY <= prevG) return { x, y: prevG, z, t: 0, distance: 0 };
  for (let t = step; t <= maxTime; t += step) {
    const k = Math.max(0, 1 - s.drag * step);
    vx *= k;
    vz *= k;
    vy = vy * k - s.gravity * step;
    const nx = x + vx * step, ny = y + vy * step, nz = z + vz * step;
    const g = groundAt(nx, nz);
    const hit = blocked?.(x, y, z, nx - x, ny - y, nz - z);
    if (hit != null) {
      const ix = x + (nx - x) * hit, iz = z + (nz - z) * hit;
      return { x: ix, y: y + (ny - y) * hit, z: iz, t: t - step + step * hit, distance: Math.hypot(ix - origin[0], iz - origin[2]), solid: true };
    }
    if (ny <= g) {
      // Interpolate the crossing within the step.
      const a = prevY - prevG, b = ny - g;
      const f = a - b > 1e-9 ? a / (a - b) : 1;
      const ix = x + (nx - x) * f, iz = z + (nz - z) * f;
      return { x: ix, y: prevG + (g - prevG) * f, z: iz, t: t - step + step * f, distance: Math.hypot(ix - origin[0], iz - origin[2]) };
    }
    x = nx;
    y = ny;
    z = nz;
    prevY = ny;
    prevG = g;
  }
  return null;
}

/** Line pressure (0..1) toward `target`: it builds over `chargeTime` s and bleeds off over `bleedTime` s. */
export function rampPressure(current: number, target: number, dt: number, chargeTime: number, bleedTime: number): number {
  if (target > current) return Math.min(target, current + dt / Math.max(1e-3, chargeTime));
  return Math.max(target, current - dt / Math.max(1e-3, bleedTime));
}

/**
 * Points along the stream's centre from `origin` along unit `dir`, at `n + 1`
 * even times from 0 to `t1` seconds (into `out`, as x, y, z triples). Same
 * integration as streamImpact (its fixed `step`), so the drawn stream follows
 * the water.
 */
export function streamPoints(origin: V3, dir: V3, s: StreamPhysics, t1: number, n: number, out: number[], step = 0.01): number[] {
  out.length = 0;
  let [x, y, z] = origin;
  let vx = dir[0] * s.speed, vy = dir[1] * s.speed, vz = dir[2] * s.speed;
  out.push(x, y, z);
  let t = 0;
  for (let i = 1; i <= n; i++) {
    const until = (t1 * i) / n;
    while (t < until - 1e-9) {
      const h = Math.min(step, until - t);
      const k = Math.max(0, 1 - s.drag * h);
      vx *= k;
      vz *= k;
      vy = vy * k - s.gravity * h;
      x += vx * h;
      y += vy * h;
      z += vz * h;
      t += h;
    }
    out.push(x, y, z);
  }
  return out;
}

/**
 * The nozzle's elevation (radians) for a view pitch: the view lifted by
 * `lift`, kept within [minEl, maxEl]. One-to-one with the view, so the stream
 * moves as finely as the view does.
 */
export function nozzleElevation(pitch: number, lift: number, minEl: number, maxEl: number): number {
  return Math.min(maxEl, Math.max(minEl, pitch + lift));
}
