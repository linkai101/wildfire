/**
 * Rapier world at a fixed 60 Hz. Holds the terrain heightfield over the
 * bounds (from the same HeightSampler as the mesh), walls on the bounds' edges,
 * the lake blocker (wading only), static prop colliders for the whole world,
 * and trunk/rock colliders streamed around the player. The bounds' parts are
 * rebuilt when the bounds change (`loadBounds`). Collision groups: world,
 * player, trigger.
 */
import RAPIER from '@dimforge/rapier3d-compat';
import { BufferAttribute, BufferGeometry, LineBasicMaterial, LineSegments, Quaternion, Vector3 } from 'three';
import { config } from '../config';
import type { World } from '../world/World';
import type { CollisionSource } from '../world/Vegetation';
import { buildHeightfield, transformShape, type ColliderShape, type Surface } from './shapes';
import { hullFrom } from '../world/PropRegistry';
import { pointInPolygon } from '../world/playArea';

export const Group = { WORLD: 1, PLAYER: 2, TRIGGER: 8 } as const;
/** Rapier interaction groups: membership in the high 16 bits, filter in the low 16. */
export const groups = (member: number, filter: number) => ((member & 0xffff) << 16) | (filter & 0xffff);

export const WORLD_GROUPS = groups(Group.WORLD, Group.PLAYER);
export const PLAYER_GROUPS = groups(Group.PLAYER, Group.WORLD | Group.TRIGGER);

const _q = new Quaternion();

export class PhysicsWorld {
  static async create(): Promise<PhysicsWorld> {
    await RAPIER.init();
    return new PhysicsWorld();
  }

  readonly R = RAPIER;
  world: RAPIER.World;
  private surfaces = new Map<number, Surface>();
  /** Colliders the hose's water goes through (`passWater` boxes: a doorway). */
  private passWater = new Set<number>();
  terrainHandle = -1;
  private sources: CollisionSource[] = [];
  private streamed = new Map<number, RAPIER.Collider>();
  private hullCache = new Map<string, number[]>();
  private lastStream = { x: Infinity, z: Infinity };
  /** What loadBounds made (removed when the bounds change). */
  private boundsColliders: RAPIER.Collider[] = [];
  /** The terrain heightfield and the rectangle it covers: kept while new bounds fit inside it (a scene's small bounds, then the barrier again). */
  private terrain: { collider: RAPIER.Collider; minX: number; minZ: number; maxX: number; maxZ: number } | null = null;
  readonly debugLines: LineSegments;

  private constructor() {
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.world.timestep = 1 / 60;
    this.debugLines = new LineSegments(new BufferGeometry(), new LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.6, depthTest: true }));
    this.debugLines.frustumCulled = false;
    this.debugLines.visible = false;
    this.debugLines.name = 'physicsDebug';
  }

  /** (Re)build every world collider from the environment. Keeps nothing from before. */
  load(world: World, hullSource: (key: string) => BufferGeometry | null): void {
    this.world.free();
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.world.timestep = 1 / 60;
    this.surfaces.clear();
    this.passWater.clear();
    this.streamed.clear();
    this.boundsColliders = [];
    this.terrain = null;
    this.hullSource = hullSource;

    this.addLakeBlocker(world);
    for (const c of world.staticCollision) for (const s of c.shapes) this.addShape(s, c.surface);
    this.loadBounds(world);
  }

  /**
   * The colliders that follow the bounds (world.fields.bounds): the terrain
   * heightfield over them (whole chunks of the world grid, so it lines up with
   * the near terrain mesh; kept when the new bounds fit inside it), the walls
   * on their edges, and the trees and rocks that may collide. Replaces the last
   * bounds' ones.
   */
  loadBounds(world: World): void {
    for (const c of this.boundsColliders) {
      this.surfaces.delete(c.handle);
      this.world.removeCollider(c, false);
    }
    this.boundsColliders = [];
    for (const [, c] of this.streamed) {
      this.surfaces.delete(c.handle);
      this.world.removeCollider(c, false);
    }
    this.streamed.clear();
    this.lastStream = { x: Infinity, z: Infinity };

    const area = world.fields.bounds;
    const w = config.world;
    const m = config.physics.boundsTerrainMargin;
    const xs = area.map((p) => p[0]), zs = area.map((p) => p[1]);
    const snap = (v: number, f: (n: number) => number) => f(v / w.chunkSize) * w.chunkSize;
    const minX = snap(Math.min(...xs) - m, Math.floor), minZ = snap(Math.min(...zs) - m, Math.floor);
    const sx = snap(Math.max(...xs) + m, Math.ceil) - minX;
    const sz = snap(Math.max(...zs) + m, Math.ceil) - minZ;
    const [cx, cz] = [minX + sx / 2, minZ + sz / 2];
    const t = this.terrain;
    if (!t || minX < t.minX || minZ < t.minZ || minX + sx > t.maxX || minZ + sz > t.maxZ) {
      if (t) this.world.removeCollider(t.collider, false);
      // Terrain heightfield: same spacing, grid and diagonal as the near terrain mesh (laid out turned: see buildHeightfield).
      const hf = buildHeightfield(world.sampler, [sx, sz], w.nearRes, [cx, cz]);
      const collider = this.world.createCollider(
        RAPIER.ColliderDesc.heightfield(hf.nrows, hf.ncols, hf.heights, hf.scale).setTranslation(cx, 0, cz).setRotation(hf.rotation).setCollisionGroups(WORLD_GROUPS).setFriction(config.physics.groundFriction),
      );
      this.terrainHandle = collider.handle;
      this.terrain = { collider, minX, minZ, maxX: minX + sx, maxZ: minZ + sz };
    }

    // Invisible walls on the bounds' edges, standing just outside them.
    const wallH = 400;
    const wallT = 1;
    for (let i = 0; i < area.length; i++) {
      const [ax, az] = area[i];
      const [bx, bz] = area[(i + 1) % area.length];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 1e-6) continue;
      // Outward is away from the polygon's inside: test a point just off the edge's middle.
      let ox = (bz - az) / len, oz = -(bx - ax) / len;
      if (pointInPolygon((ax + bx) / 2 + ox * 0.5, (az + bz) / 2 + oz * 0.5, area)) [ox, oz] = [-ox, -oz];
      const yaw = Math.atan2(-(bz - az), bx - ax);
      const desc = RAPIER.ColliderDesc.cuboid(len / 2 + wallT, wallH, wallT)
        .setTranslation((ax + bx) / 2 + ox * wallT, 0, (az + bz) / 2 + oz * wallT)
        .setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) })
        .setCollisionGroups(WORLD_GROUPS);
      this.boundsColliders.push(this.world.createCollider(desc));
    }

    this.sources = world.vegetation.collisionSources((x, z) => Math.abs(x - cx) < sx / 2 && Math.abs(z - cz) < sz / 2 && world.fields.boundsDistance(x, z) <= w.detailMargin);
  }

  private hullSource: (key: string) => BufferGeometry | null = () => null;

  /**
   * Blocks over the part of the lake deeper than wading depth: one box per
   * run of too-deep cells along each grid row (the lake need not be convex).
   */
  private addLakeBlocker(world: World): void {
    const s = world.sampler;
    if (!s.lake || s.waterLevel === null) return;
    const wade = config.physics.lakeWadeDepth;
    const cell = config.physics.lakeBlockerCell;
    const lk = s.lake;
    const x0 = lk.minX + lk.margin;
    const x1 = lk.maxX - lk.margin;
    const top = s.waterLevel + 3;
    const bottom = s.waterLevel - 8;
    for (let z = lk.minZ + lk.margin + cell / 2; z < lk.maxZ - lk.margin; z += cell) {
      let runStart: number | null = null;
      for (let x = x0 + cell / 2; x < x1 + cell; x += cell) {
        const deep = x < x1 && s.waterDepth(x, z) > wade;
        if (deep && runStart === null) runStart = x - cell / 2;
        if (!deep && runStart !== null) {
          const runEnd = x - cell / 2;
          const desc = RAPIER.ColliderDesc.cuboid((runEnd - runStart) / 2, (top - bottom) / 2, cell / 2)
            .setTranslation((runStart + runEnd) / 2, (top + bottom) / 2, z)
            .setCollisionGroups(WORLD_GROUPS);
          this.surfaces.set(this.world.createCollider(desc).handle, 'water');
          runStart = null;
        }
      }
    }
  }

  addShape(s: ColliderShape, surface: Surface, collisionGroups = WORLD_GROUPS, parent?: RAPIER.RigidBody): RAPIER.Collider | null {
    let desc: RAPIER.ColliderDesc | null = null;
    switch (s.kind) {
      case 'box':
        desc = RAPIER.ColliderDesc.cuboid(s.half[0], s.half[1], s.half[2]).setTranslation(...s.center);
        if (s.rotY) desc.setRotation(_q.setFromAxisAngle(new Vector3(0, 1, 0), s.rotY));
        break;
      case 'cylinder':
        desc = RAPIER.ColliderDesc.cylinder(s.halfHeight, s.radius).setTranslation(...s.center);
        break;
      case 'ball':
        desc = RAPIER.ColliderDesc.ball(s.radius).setTranslation(...s.center);
        break;
      case 'hull':
        desc = RAPIER.ColliderDesc.convexHull(new Float32Array(s.points));
        break;
    }
    if (!desc) return null;
    const c = this.world.createCollider(desc.setCollisionGroups(collisionGroups), parent);
    this.surfaces.set(c.handle, surface);
    if (s.kind === 'box' && s.passWater) this.passWater.add(c.handle);
    return c;
  }

  /**
   * A kinematic body (a vehicle): shapes in body-local space. Teleport it
   * with setTranslation/setRotation, or move it smoothly (pushing the player
   * aside) with setNextKinematicTranslation/Rotation before a step.
   */
  addKinematicBody(shapes: ColliderShape[], surface: Surface): RAPIER.RigidBody {
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
    for (const s of shapes) this.addShape(s, surface, WORLD_GROUPS, body);
    return body;
  }

  removeBody(body: RAPIER.RigidBody): void {
    for (let i = 0; i < body.numColliders(); i++) this.surfaces.delete(body.collider(i).handle);
    this.world.removeRigidBody(body);
  }

  /**
   * Does a box (centre, half extents, rotation) overlap anything solid the
   * player would bump into: trees, rocks, buildings, the lake's deep-water
   * blocker? The ground itself (heightfields) does not count, nor `exclude`
   * (a vehicle's own body). Returns the surface hit, or null.
   */
  overlapsBox(center: { x: number; y: number; z: number }, half: { x: number; y: number; z: number }, rot: { x: number; y: number; z: number; w: number }, exclude?: RAPIER.RigidBody): Surface | null {
    const hit = this.world.intersectionWithShape(
      center,
      rot,
      new RAPIER.Cuboid(half.x, half.y, half.z),
      RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
      groups(Group.PLAYER, Group.WORLD),
      undefined,
      exclude,
      (c) => c.shape.type !== RAPIER.ShapeType.HeightField,
    );
    return hit ? (this.surfaces.get(hit.handle) ?? 'rock') : null;
  }

  /**
   * How far along the segment from (x, y, z) by (dx, dy, dz), 0..1, the first
   * solid thing the eye can see is (a tree, rock, building, the truck), or
   * null. The ground (heightfields), the lake's blocker and the invisible
   * boundary walls do not count.
   */
  castSolid(x: number, y: number, z: number, dx: number, dy: number, dz: number): number | null {
    _ray.origin = { x, y, z };
    _ray.dir = { x: dx, y: dy, z: dz };
    const hit = this.world.castRay(
      _ray,
      1,
      true,
      RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
      groups(Group.PLAYER, Group.WORLD),
      undefined,
      undefined,
      (c) => c.shape.type !== RAPIER.ShapeType.HeightField && this.surfaces.has(c.handle) && this.surfaces.get(c.handle) !== 'water' && !this.passWater.has(c.handle),
    );
    return hit ? hit.timeOfImpact : null;
  }

  /** Add colliders for trees/rocks near (x, z), drop the far ones. */
  updateStreaming(x: number, z: number, force = false): void {
    const p = config.physics;
    if (!force && Math.hypot(x - this.lastStream.x, z - this.lastStream.z) < p.streamRefreshDistance) return;
    this.lastStream = { x, z };
    const r2 = p.streamRadius * p.streamRadius;
    const keep = new Set<number>();
    for (let i = 0; i < this.sources.length; i++) {
      const s = this.sources[i];
      const dx = s.x - x;
      const dz = s.z - z;
      if (dx * dx + dz * dz > r2) continue;
      keep.add(i);
      if (this.streamed.has(i)) continue;
      const c = s.kind === 'trunk' ? this.addTrunk(s) : this.addRock(s);
      if (c) this.streamed.set(i, c);
    }
    for (const [i, c] of this.streamed) {
      if (keep.has(i)) continue;
      this.surfaces.delete(c.handle);
      this.world.removeCollider(c, false);
      this.streamed.delete(i);
    }
  }

  private addTrunk(s: CollisionSource): RAPIER.Collider | null {
    const h = config.physics.trunkHeight / 2;
    return this.addShape({ kind: 'cylinder', center: [s.x, s.y + h - 0.5, s.z], radius: s.radius, halfHeight: h }, 'wood');
  }

  private addRock(s: CollisionSource): RAPIER.Collider | null {
    if (!s.hullKey) return null;
    let local = this.hullCache.get(s.hullKey);
    if (!local) {
      const g = this.hullSource(s.hullKey);
      if (!g) return null;
      const h = hullFrom(g);
      local = h.kind === 'hull' ? h.points : [];
      this.hullCache.set(s.hullKey, local);
    }
    return this.addShape(transformShape({ kind: 'hull', points: local }, [s.x, s.y, s.z], s.rotY, s.scale), 'rock');
  }

  surfaceOf(handle: number): Surface | null {
    return this.surfaces.get(handle) ?? null;
  }

  get streamedCount(): number {
    return this.streamed.size;
  }

  get bodyCount(): number {
    return this.world.bodies.len();
  }

  step(): void {
    this.world.step();
  }

  updateDebug(): void {
    if (!this.debugLines.visible) return;
    // Skip the terrain heightfield (hundreds of thousands of lines); draw everything else.
    const { vertices, colors } = this.world.debugRender(undefined, (c) => c.handle !== this.terrainHandle);
    const g = this.debugLines.geometry;
    g.setAttribute('position', new BufferAttribute(vertices, 3));
    g.setAttribute('color', new BufferAttribute(colors, 4));
  }
}

const _ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 });
