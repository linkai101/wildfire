/**
 * The walking player: a capsule driven by Rapier's kinematic character
 * controller at a fixed 60 Hz. Smooth acceleration, sprint ramp, slope-aware
 * speed, ground following (no sliding on slopes), gravity with snap-to-ground,
 * autostep, landing detection and stride-based footstep events with surface
 * tags. There is no jumping.
 */
import RAPIER from '@dimforge/rapier3d-compat';
import { Vector3 } from 'three';
import { config } from '../config';
import type { EventBus, GameEvents } from '../core/EventBus';
import type { Input } from '../core/Input';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import { PLAYER_GROUPS } from '../physics/PhysicsWorld';
import type { Surface } from '../physics/shapes';
import type { WorldFields } from '../world/fields';
import { clampToPolygon } from '../world/playArea';
import { approach, onTerrain, slopeFactor, smoothVelocity, targetVelocity, uphillRampScale } from './movement';

export class PlayerController {
  /** Capsule centre at the last two fixed steps (render interpolates). */
  readonly prev = new Vector3();
  readonly curr = new Vector3();
  yaw = 0;
  pitch = 0;
  /** Limits where a step may take the player (feet x, z in, allowed x, z out), e.g. a hose's length. Null: free. */
  leash: ((x: number, z: number) => [number, number]) | null = null;
  /**
   * A scripted walk (a scene leading the player along a trail): the way to go
   * (unit x, z) and the pace (m/s, before the slope's effect). The player's own
   * moves are ignored meanwhile. Null: the player walks.
   */
  guide: { x: number; z: number; speed: number } | null = null;
  grounded = false;
  /** 0 walk .. 1 sprint (ramps). */
  sprintT = 0;
  /** Horizontal speed actually achieved (m/s). */
  speed = 0;
  /** Sideways speed relative to facing (m/s, + right), for camera roll. */
  lateral = 0;
  /** Advances by pi per footstep; drives head-bob. */
  stridePhase = 0;
  surface: Surface = 'grass';
  /** Smoothed grade along the direction of travel (rise / run). */
  grade = 0;
  private vel = { x: 0, z: 0 };
  private vy = 0;
  private clock = 0;
  private body!: RAPIER.RigidBody;
  private collider!: RAPIER.Collider;
  private controller!: RAPIER.KinematicCharacterController;
  private ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });

  constructor(
    private physics: PhysicsWorld,
    private input: Input,
    private events: EventBus<GameEvents>,
    private fields: WorldFields,
  ) {}

  private get halfHeight(): number {
    const p = config.player;
    return Math.max(0.05, (p.height - 2 * p.capsuleRadius) / 2);
  }

  /** Offset from the capsule centre to the eyes. */
  get eyeOffset(): number {
    return config.player.eyeHeight - config.player.height / 2;
  }

  /** Create (or recreate after a physics reload) the body, collider and controller. */
  attach(physics: PhysicsWorld, fields: WorldFields, footX: number, footY: number, footZ: number): void {
    this.physics = physics;
    this.fields = fields;
    const p = config.player;
    const w = physics.world;
    const y = footY + p.height / 2 + 0.05;
    this.body = w.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(footX, y, footZ));
    this.collider = w.createCollider(RAPIER.ColliderDesc.capsule(this.halfHeight, p.capsuleRadius).setCollisionGroups(PLAYER_GROUPS), this.body);
    this.controller = w.createCharacterController(p.skinOffset);
    this.applyControllerConfig();
    this.curr.set(footX, y, footZ);
    this.prev.copy(this.curr);
    this.vel = { x: 0, z: 0 };
    this.vy = 0;
  }

  applyControllerConfig(): void {
    const p = config.player;
    const c = this.controller;
    c.setUp({ x: 0, y: 1, z: 0 });
    c.setOffset(p.skinOffset);
    c.enableAutostep(p.autostepHeight, p.autostepMinWidth, false);
    c.setMaxSlopeClimbAngle((p.maxSlopeClimbDeg * Math.PI) / 180);
    c.setMinSlopeSlideAngle((p.minSlopeSlideDeg * Math.PI) / 180);
    c.enableSnapToGround(p.snapToGround);
    c.setSlideEnabled(true);
  }

  /**
   * Riding in a vehicle: the capsule stops colliding (it travels inside the
   * vehicle, moved by teleport) until the player gets out.
   */
  setRiding(on: boolean): void {
    this.collider.setEnabled(!on);
  }

  /** Teleport feet to a point (spawn, arrivals). */
  teleport(x: number, footY: number, z: number, yaw?: number): void {
    const y = footY + config.player.height / 2 + 0.05;
    this.body.setTranslation({ x, y, z }, true);
    this.body.setNextKinematicTranslation({ x, y, z });
    this.curr.set(x, y, z);
    this.prev.copy(this.curr);
    this.vel = { x: 0, z: 0 };
    this.vy = 0;
    if (yaw !== undefined) this.yaw = yaw;
  }

  /** One fixed step: compute desired motion and hand it to the controller. Call before world.step(). */
  fixedUpdate(dt: number, active: boolean): void {
    this.prev.copy(this.curr);
    this.clock += dt;
    const own = active && !this.guide;
    const move = own ? this.input.moveAxis() : { x: 0, y: 0 };
    const desired = this.walkStep(dt, move, active);
    this.move(desired);
    if (this.caughtOnGround(desired)) this.move({ x: desired.x, y: Math.max(0, desired.y), z: desired.z });
    const m = this.controller.computedMovement();
    const wasGrounded = this.grounded;
    const fallSpeed = -this.vy;
    this.grounded = this.controller.computedGrounded();

    const t = this.body.translation();
    const next = { x: t.x + m.x, y: t.y + m.y, z: t.z + m.z };
    // Never past the play area's edge, whatever the colliders let through.
    [next.x, next.z] = clampToPolygon(this.fields.bounds, next.x, next.z, config.physics.boundsInset);
    // Held back by whatever the player is tied to (the hose line's length).
    if (this.leash) [next.x, next.z] = this.leash(next.x, next.z);
    this.body.setNextKinematicTranslation(next);
    this.curr.set(next.x, next.y, next.z);

    // Respond to what actually happened (walls stop us).
    const moved = Math.hypot(m.x, m.z);
    this.speed = moved / dt;
    if (moved < Math.hypot(desired.x, desired.z) * 0.5) {
      this.vel.x = m.x / dt;
      this.vel.z = m.z / dt;
    }
    this.lateral = (m.x * Math.cos(this.yaw) - m.z * Math.sin(this.yaw)) / dt;
    if (this.grounded) {
      if (!wasGrounded && fallSpeed > 0) this.events.emit('player:landed', { speed: fallSpeed });
      this.vy = Math.min(this.vy, 0);
    }

    this.advanceStride(moved);

    // Fell out of the world somehow: put the player back on the ground.
    if (this.curr.y < -500) this.teleport(this.curr.x, this.fields.sampler.height(this.curr.x, this.curr.z) + 1, this.curr.z);
  }

  /** Walking: slope-aware speed, sprint ramp, gravity and ground following. */
  private walkStep(dt: number, move: { x: number; y: number }, active: boolean): { x: number; y: number; z: number } {
    const p = config.player;
    const s = this.fields.sampler;

    // Grade along the intended direction of travel, from the height field, smoothed.
    // On a structure above the terrain (a deck, the lookout) the floor is level: the hill under it does not count.
    const terrain = onTerrain(this.curr.y - p.height / 2, s.height(this.curr.x, this.curr.z), p);
    const g = this.guide;
    const tv0 = g ? { x: g.x * g.speed, z: g.z * g.speed } : targetVelocity(move.x, move.y, this.yaw, this.sprintT, 0, p);
    let rawGrade = 0;
    const tl = Math.hypot(tv0.x, tv0.z);
    if (tl > 1e-3 && this.grounded && terrain) {
      const dx = (tv0.x / tl) * p.gradeProbe;
      const dz = (tv0.z / tl) * p.gradeProbe;
      rawGrade = (s.height(this.curr.x + dx, this.curr.z + dz) - s.height(this.curr.x - dx, this.curr.z - dz)) / (2 * p.gradeProbe);
    }
    this.grade += (rawGrade - this.grade) * approach(dt, p.gradeSmoothing);

    // Sprint ramps in and out; only when heading forward-ish. Ramping up is quicker uphill.
    const wantSprint = active && !g && this.input.down('sprint') && move.y > 0;
    const climb = uphillRampScale(this.grade, p);
    const rampTime = wantSprint ? p.sprintRampTime * climb : p.sprintRampTime;
    this.sprintT += ((wantSprint ? 1 : 0) - this.sprintT) * approach(dt, rampTime);

    const target = g ? { x: g.x * g.speed * slopeFactor(this.grade, p), z: g.z * g.speed * slopeFactor(this.grade, p) } : targetVelocity(move.x, move.y, this.yaw, this.sprintT, this.grade, p);
    this.vel = smoothVelocity(this.vel, target, dt, p, climb);

    if (this.grounded && this.vy <= 0) {
      this.vy = 0;
    } else {
      this.vy = Math.max(-p.maxFallSpeed, this.vy - p.gravity * dt);
    }

    const hx = this.vel.x * dt;
    const hz = this.vel.z * dt;
    let dy = this.vy * dt;
    if (this.grounded && this.vy <= 0) {
      // Follow the ground along the move, so the controller neither has to
      // climb (which eats speed on steep ground) nor slides us downhill.
      // On a structure, no vertical move at all: the controller's snap-to-ground and autostep keep us on
      // its floor, and pressing into a flat floor makes the controller catch (a stutter in the walk).
      dy = terrain ? s.height(this.curr.x + hx, this.curr.z + hz) - s.height(this.curr.x, this.curr.z) - p.groundStick : 0;
    }
    return { x: hx, y: dy, z: hz };
  }

  private move(d: { x: number; y: number; z: number }): void {
    this.controller.computeColliderMovement(this.collider, d, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, PLAYER_GROUPS);
  }

  /**
   * Rapier's controller now and then all but stops a step that presses down onto the ground (a catch on the
   * terrain's triangles, nothing in the way): the last move gave much less than asked while touching only the
   * ground. The step is then taken again without the press (snap-to-ground keeps the player on the ground).
   */
  private caughtOnGround(d: { x: number; y: number; z: number }): boolean {
    const p = config.player;
    const want = Math.hypot(d.x, d.z);
    if (d.y >= 0 || want < 1e-4) return false;
    const m = this.controller.computedMovement();
    if (Math.hypot(m.x, m.z) >= want * p.catchShare) return false;
    const n = this.controller.numComputedCollisions();
    for (let i = 0; i < n; i++) {
      const c = this.controller.computedCollision(i);
      if (!c || c.normal1.y < p.catchGroundNormal) return false;
    }
    return n > 0;
  }

  private advanceStride(moved: number): void {
    if (!this.grounded || moved < 1e-5) return;
    const f = config.feel;
    const stride = f.strideWalk + (f.strideSprint - f.strideWalk) * this.sprintT;
    const before = Math.floor(this.stridePhase / Math.PI);
    this.stridePhase += (moved / stride) * Math.PI;
    if (Math.floor(this.stridePhase / Math.PI) !== before) {
      this.surface = this.probeSurface();
      this.events.emit('footstep', { surface: this.surface, speed: this.speed, sprint: this.sprintT > 0.5 });
    }
  }

  /** What is underfoot: a tagged collider, or the terrain classified by its fields. */
  probeSurface(): Surface {
    this.ray.origin = { x: this.curr.x + 0.01, y: this.curr.y, z: this.curr.z + 0.01 };
    const hit = this.physics.world.castRay(this.ray, config.player.height, true, undefined, undefined, this.collider);
    if (hit && hit.collider.handle !== this.physics.terrainHandle) return this.physics.surfaceOf(hit.collider.handle) ?? 'wood';
    const { x, z } = this.curr;
    const s = this.fields.sampler;
    const h = s.height(x, z);
    if (s.waterLevel !== null && h < s.waterLevel + 0.05) return 'water';
    const path = s.nearestPath(x, z);
    if (s.pathCover(path) > 0.4) return path!.surface;
    const n = s.normal(x, z);
    if (1 - n[1] > 0.3) return 'rock';
    if (this.fields.forestDensity(x, z) > 0.45) return 'dirt';
    return 'grass';
  }
}
