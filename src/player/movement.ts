/**
 * Movement maths for the walking player. Pure: no Three.js, no Rapier.
 */
import type { Config } from '../config';

type PlayerCfg = Config['player'];

/**
 * Whether the feet are on the terrain (so its slope applies) rather than on
 * a structure above it: feet within `structureClearance` of the terrain height.
 */
export const onTerrain = (feetY: number, terrainY: number, cfg: Pick<PlayerCfg, 'structureClearance'>) => feetY - terrainY <= cfg.structureClearance;

/** Exponential approach factor for a time constant (frame-rate independent). */
export const approach = (dt: number, tau: number) => (tau <= 0 ? 1 : 1 - Math.exp(-dt / tau));

/**
 * Speed multiplier for direction of travel relative to facing:
 * full forward, a little slower sideways, clearly slower backwards.
 */
export function directionFactor(x: number, y: number, cfg: PlayerCfg): number {
  const len = Math.hypot(x, y);
  if (len < 1e-6) return 0;
  const side = Math.abs(x) / len;
  let f = 1 + (cfg.strafeFactor - 1) * side;
  if (y < 0) f *= cfg.backwardFactor + (1 - cfg.backwardFactor) * side;
  return f;
}

/**
 * Uphill costs speed, downhill gives a little back. `grade` = rise / run
 * along the move. Uphill falls off exponentially, like hiking-speed models
 * (gentler, so a run up a hill is slower but never a crawl).
 */
export function slopeFactor(grade: number, cfg: PlayerCfg): number {
  const f = grade > 0 ? Math.exp(-grade * cfg.uphillSlowdown) : 1 + -grade * cfg.downhillSpeedup;
  return Math.min(cfg.maxSlopeFactor, Math.max(cfg.minSlopeFactor, f));
}

/**
 * Target horizontal velocity (world X/Z) for a move intent (x right, y
 * forward, -1..1) and yaw (radians, Three.js convention: forward is -Z at 0).
 */
export function targetVelocity(
  moveX: number,
  moveY: number,
  yaw: number,
  sprintT: number,
  grade: number,
  cfg: PlayerCfg,
): { x: number; z: number } {
  let mx = moveX;
  let my = moveY;
  const len = Math.hypot(mx, my);
  if (len < 1e-6) return { x: 0, z: 0 };
  if (len > 1) {
    mx /= len;
    my /= len;
  }
  const speed = (cfg.walkSpeed + (cfg.sprintSpeed - cfg.walkSpeed) * sprintT) * directionFactor(mx, my, cfg) * slopeFactor(grade, cfg);
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const rx = Math.cos(yaw);
  const rz = -Math.sin(yaw);
  const dx = fx * my + rx * mx;
  const dz = fz * my + rz * mx;
  const dl = Math.hypot(dx, dz) || 1;
  const mag = Math.min(1, Math.hypot(mx, my));
  return { x: (dx / dl) * speed * mag, z: (dz / dl) * speed * mag };
}

/**
 * Multiplier (<= 1) on ramp-up times when climbing: digging in to get up to
 * speed on a slope is quicker than on the flat. `grade` = rise / run.
 */
export function uphillRampScale(grade: number, cfg: PlayerCfg): number {
  const g = Math.min(Math.max(grade, 0), cfg.uphillRampMaxGrade);
  return 1 / (1 + g * cfg.uphillRampBoost);
}

/**
 * Smooth current velocity toward target: accelerate with accelTime (times
 * `accelScale`), slow with decelTime.
 */
export function smoothVelocity(
  cur: { x: number; z: number },
  target: { x: number; z: number },
  dt: number,
  cfg: PlayerCfg,
  accelScale = 1,
): { x: number; z: number } {
  const speeding = Math.hypot(target.x, target.z) >= Math.hypot(cur.x, cur.z);
  const k = approach(dt, speeding ? cfg.accelTime * accelScale : cfg.decelTime);
  return { x: cur.x + (target.x - cur.x) * k, z: cur.z + (target.z - cur.z) * k };
}

/** Landing dip depth (metres) for an impact speed (m/s, positive down). */
export function landingDip(impactSpeed: number, feel: Config['feel']): number {
  if (impactSpeed < feel.landingMinSpeed) return 0;
  return Math.min(feel.landingDipMax, (impactSpeed - feel.landingMinSpeed * 0.5) * feel.landingDipPerSpeed);
}

type BobCfg = Pick<Config['feel'], 'bobVertical' | 'bobLateral' | 'bobSprintVertical' | 'bobSprintLateral' | 'bobWalkCusp' | 'bobSprintCusp' | 'bobPitchDeg'>;

/**
 * Head-bob offsets for a stride phase (π per footstep; a footstep lands at each multiple of π), the speed (m/s),
 * how far into a sprint (0 to 1), and the walk speed. `y` is up (m), `x` to the right (m), `sway` the side-to-side
 * share (-1 to 1, times the amount) for the step roll, `pitch` the nod (radians, + up). Slower than a walk it fades with speed; a sprint does not
 * grow it (the steps come faster instead): the vertical stays near the walk's and the sway narrows.
 */
export function headBob(phase: number, speed: number, sprintT: number, walkSpeed: number, cfg: BobCfg): { y: number; x: number; sway: number; pitch: number } {
  const fade = Math.min(1, Math.max(0, speed / walkSpeed));
  const t = Math.min(1, Math.max(0, sprintT));
  const vAmp = cfg.bobVertical * fade * (1 + (cfg.bobSprintVertical - 1) * t);
  const sAmp = fade * (1 + (cfg.bobSprintLateral - 1) * t);
  // Lowest as a foot lands (phase kπ), highest mid-step: crisp vaulting arcs at a walk, rounder at a run.
  const arc = Math.abs(Math.sin(phase)) * 2 - 1;
  const wave = -Math.cos(2 * phase);
  const cusp = cfg.bobWalkCusp + (cfg.bobSprintCusp - cfg.bobWalkCusp) * t;
  const sway = Math.sin(phase) * sAmp;
  const shape = arc * cusp + wave * (1 - cusp);
  const nod = ((cfg.bobPitchDeg * Math.PI) / 180) * (vAmp / cfg.bobVertical || 0) * shape;
  return { y: vAmp * shape, x: cfg.bobLateral * sway, sway, pitch: nod };
}
