/**
 * The fire engine on the open map: its mesh, its kinematic body, and where it
 * stands. There is one engine, and it is not on the map until something puts
 * it there: at a `vehicleSpot` marker (`placeAtSpot`), anywhere (`placeAt`),
 * or away again (`remove`). For now the debug panel does this (?debug=1, the
 * Engine section, or G to put it where you look). Unlike level props (merged
 * into static chunks), the engine is its own mesh and body, so it can be moved
 * at any time.
 *
 * For later play:
 *   - driving (src/vehicles/DriveSystem.ts): `setPose(x, z, yaw)` each step
 *     (sits it on the ground, spins the wheels by the distance moved),
 *     `interpolate(alpha)` each frame, `setSteer(angle)`, `state.enter/exit`
 *   - hoses: `anchor(portId)` is where a line couples (world space), `state.connectLine`
 *   - water: `waterSource(portId)` finds a hydrant or water to draft from in reach of an intake
 */
import { Euler, Group, Mesh, Quaternion, Vector3, type BufferGeometry, type Scene } from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { config } from '../config';
import { createStylisedMaterial, type StylisedMaterialHandle } from '../art/StylisedMaterial';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { ColliderShape } from '../physics/shapes';
import type { World } from '../world/World';
import type { Level, LevelMarker } from '../world/levelTypes';
import { buildFireEngine, buildFireEngineWheel } from '../world/props/fireEngine';
import { fireEngineLayout, type FireEngineLayout } from './fireEngineLayout';
import { groundPose } from './groundPose';
import { VehicleState, type VehicleEmit } from './VehicleState';
import { CAPABILITIES } from './vehicleTypes';
import { draftSite, hydrantsOf, nearestHydrant, tankDraftSite, tanksOf, type DraftSite, type DraftTank, type Hydrant } from './waterSources';
import { dropTankSize } from '../world/props/training';

interface Model {
  layout: FireEngineLayout;
  body: BufferGeometry;
  wheel: BufferGeometry;
}

/** Named points besides the ports. */
export type VehicleAnchor = 'driverDoor' | 'driverEye';

export type WaterSource = { kind: 'hydrant'; hydrant: Hydrant; distance: number } | ({ kind: 'draft' } & DraftSite);

export class Vehicle {
  readonly group = new Group();
  readonly state: VehicleState;
  /** On this map in the current stage. */
  present = false;
  /** Where it stands: ground x, z and the way it faces (radians, 0 = +Z). */
  readonly pose = { x: 0, z: 0, yaw: 0 };
  private wheels: { pivot: Group; mesh: Mesh; radius: number }[] = [];
  private bodyMesh: Mesh;
  private rb: RAPIER.RigidBody;
  /** The last two steps' poses, for drawing between them (interpolate). */
  private prevPos = new Vector3();
  private prevQuat = new Quaternion();
  private currPos = new Vector3();
  private currQuat = new Quaternion();

  constructor(
    readonly id: string,
    readonly layout: FireEngineLayout,
    model: Model,
    mat: StylisedMaterialHandle,
    private physics: PhysicsWorld,
    private heightAt: (x: number, z: number) => number,
    emit: VehicleEmit,
  ) {
    const c = config.vehicles.fireEngine;
    this.group.name = `vehicle_${id}`;
    this.bodyMesh = new Mesh(model.body, mat.material);
    this.bodyMesh.customDepthMaterial = mat.depth;
    this.bodyMesh.castShadow = this.bodyMesh.receiveShadow = true;
    this.group.add(this.bodyMesh);
    for (const w of layout.wheels) {
      const pivot = new Group();
      pivot.position.set(...w.pos);
      const mesh = new Mesh(model.wheel, mat.material);
      mesh.customDepthMaterial = mat.depth;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.scale.x = w.widthScale;
      pivot.add(mesh);
      this.group.add(pivot);
      this.wheels.push({ pivot, mesh, radius: c.wheelRadius });
    }
    this.group.visible = false;
    this.state = new VehicleState({ id, ports: layout.ports, tankCapacity: c.tankCapacity, refillRate: c.refillRate, primeTime: c.primeTime, emit });
    const shapes: ColliderShape[] = layout.collision.map((b) => ({
      kind: 'box',
      center: [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2],
      half: [(b.max[0] - b.min[0]) / 2, (b.max[1] - b.min[1]) / 2, (b.max[2] - b.min[2]) / 2],
    }));
    this.rb = physics.addKinematicBody(shapes, 'rock');
    this.rb.setEnabled(false);
  }

  /** Show it at a spot (teleport), or hide it (null). */
  place(at: { x: number; z: number; yaw: number } | null): void {
    this.present = !!at;
    this.group.visible = !!at;
    this.rb.setEnabled(!!at);
    if (at) this.setPose(at.x, at.z, at.yaw, true);
  }

  /**
   * Stand it at (x, z) facing `yaw`, sitting on the ground (and roads) under
   * its wheels. `teleport` snaps the body; otherwise it is moved over the next
   * physics step (pushing the player aside), as driving would. The wheels turn
   * by the distance moved along its heading.
   */
  setPose(x: number, z: number, yaw: number, teleport = false): void {
    if (!teleport) {
      const along = (x - this.pose.x) * Math.sin(yaw) + (z - this.pose.z) * Math.cos(yaw);
      for (const w of this.wheels) w.mesh.rotation.x += along / w.radius;
    }
    this.pose.x = x;
    this.pose.z = z;
    this.pose.yaw = yaw;
    this.prevPos.copy(this.currPos);
    this.prevQuat.copy(this.currQuat);
    this.poseAt(x, z, yaw, this.currPos, this.currQuat);
    if (teleport) {
      this.prevPos.copy(this.currPos);
      this.prevQuat.copy(this.currQuat);
    }
    this.group.position.copy(this.currPos);
    this.group.quaternion.copy(this.currQuat);
    this.group.updateMatrixWorld(true);
    const t = { x: this.currPos.x, y: this.currPos.y, z: this.currPos.z };
    const q = this.currQuat;
    const r = { x: q.x, y: q.y, z: q.z, w: q.w };
    if (teleport) {
      this.rb.setTranslation(t, true);
      this.rb.setRotation(r, true);
    } else {
      this.rb.setNextKinematicTranslation(t);
      this.rb.setNextKinematicRotation(r);
    }
  }

  /** Where the body would stand at (x, z) facing `yaw`, on the ground under its wheels (into `pos`, `quat`). */
  poseAt(x: number, z: number, yaw: number, pos: Vector3, quat: Quaternion): void {
    const c = config.vehicles.fireEngine;
    const g = groundPose(x, z, yaw, c.frontAxle, c.rearAxle, c.track, this.heightAt);
    pos.set(x, g.y, z);
    quat.setFromEuler(_e.set(g.pitch, yaw, g.roll, 'YXZ'));
  }

  /** Draw it `alpha` of the way from the last step's pose to this step's (each frame while it moves). */
  interpolate(alpha: number): void {
    this.group.position.lerpVectors(this.prevPos, this.currPos, alpha);
    this.group.quaternion.slerpQuaternions(this.prevQuat, this.currQuat, alpha);
    this.group.updateMatrixWorld(true);
  }

  /** Stop drawing between poses (parked: the last pose is where it is). */
  settle(): void {
    this.prevPos.copy(this.currPos);
    this.prevQuat.copy(this.currQuat);
    this.interpolate(1);
  }

  /** Its rigid body (to leave out of its own obstacle tests). */
  get body(): RAPIER.RigidBody {
    return this.rb;
  }

  /** Turn the steered wheels (radians, positive to the left). */
  setSteer(angle: number): void {
    this.wheels.forEach((w, i) => {
      if (this.layout.wheels[i].steer) w.pivot.rotation.y = angle;
    });
  }

  /** A port or named point in world space (into `out`). */
  anchor(name: string | VehicleAnchor, out = new Vector3()): Vector3 | null {
    const L = this.layout;
    const local = name === 'driverDoor' ? L.driverDoor : name === 'driverEye' ? L.driverEye : L.ports.find((p) => p.id === name)?.pos;
    if (!local) return null;
    return out.set(...local).applyMatrix4(this.group.matrixWorld);
  }

  /** The way a port faces, in world space (unit). */
  anchorDirection(portId: string, out = new Vector3()): Vector3 | null {
    const p = this.layout.ports.find((k) => k.id === portId);
    if (!p) return null;
    return out.set(...p.dir).applyQuaternion(this.group.quaternion).normalize();
  }

  dispose(): void {
    this.physics.removeBody(this.rb);
    this.group.removeFromParent();
  }
}

/** Where the engine is: at a spot (its marker id), placed by hand, or not on the map. */
export type EnginePlace = { kind: 'spot'; spot: string } | { kind: 'hand' } | { kind: 'none' };

export class Vehicles {
  /** The one fire engine (hidden until placed). */
  readonly engine: Vehicle;
  place: EnginePlace = { kind: 'none' };
  /** The map's `vehicleSpot` markers. */
  readonly spots: LevelMarker[];
  private mat = createStylisedMaterial({});
  private hydrants: Hydrant[];
  /** Portable tanks to draft from (the training ground's). */
  private tanks: DraftTank[];
  readonly root = new Group();

  constructor(
    scene: Scene,
    private world: World,
    physics: PhysicsWorld,
    level: Level,
    private emit: VehicleEmit,
  ) {
    this.root.name = 'vehicles';
    scene.add(this.root);
    this.hydrants = hydrantsOf(level.props);
    this.tanks = tanksOf(level.props, dropTankSize, (x, z) => world.sampler.height(x, z));
    this.spots = level.markers.filter((m) => m.kind === 'vehicleSpot');
    const heightAt = (x: number, z: number) => Math.max(world.sampler.height(x, z), world.roads.heightAt(x, z) ?? -Infinity);
    const layout = fireEngineLayout(config.vehicles.fireEngine);
    this.engine = new Vehicle('engine', layout, { layout, body: buildFireEngine(), wheel: buildFireEngineWheel() }, this.mat, physics, heightAt, emit);
    this.root.add(this.engine.group);
  }

  /** Park the engine at a `vehicleSpot` marker (markers face -Z at rotation 0, the model +Z). False if there is no such spot. */
  placeAtSpot(id: string): boolean {
    const m = this.spots.find((k) => k.id === id);
    if (!m) return false;
    this.put({ x: m.position[0], z: m.position[2], yaw: (m.rotationY ?? 0) + Math.PI }, { kind: 'spot', spot: id });
    return true;
  }

  /** Put the engine at (x, z) facing `yaw` (radians, 0 = +Z). Moves it if it is already out. */
  placeAt(x: number, z: number, yaw: number): void {
    this.put({ x, z, yaw }, { kind: 'hand' });
  }

  /** Take the engine off the map. */
  remove(): void {
    this.put(null, { kind: 'none' });
  }

  private put(at: { x: number; z: number; yaw: number } | null, place: EnginePlace): void {
    const e = this.engine;
    // Moving it takes everything off: hose lines in, the suction off, the driver out.
    e.state.uncoupleAll();
    e.place(at);
    this.place = place;
    // Out on the map it can do everything (later play gates this); away, nothing.
    e.state.setCapabilities(at ? CAPABILITIES : []);
    this.emit('vehicle:placed', { vehicle: e.id, at, spot: place.kind === 'spot' ? place.spot : null });
  }

  /**
   * Water in reach of an intake: a hydrant within `vehicles.water.hydrantReach`,
   * else (suction intakes) water to draft from. Null when there is none, or
   * the engine is not on the map.
   */
  waterSource(portId: string, v: Vehicle = this.engine): WaterSource | null {
    const port = v.layout.ports.find((p) => p.id === portId);
    if (!v.present || port?.kind !== 'intake') return null;
    const w = config.vehicles.water;
    const at = v.anchor(portId, _v)!;
    const h = nearestHydrant(this.hydrants, at.x, at.z, w.hydrantReach);
    if (h) return { kind: 'hydrant', ...h };
    if (!port.suction) return null;
    const site = this.draftSource(portId, v);
    return site ? { kind: 'draft', ...site } : null;
  }

  /**
   * Water to draft from in reach of a suction intake (the hard suction's
   * length and lift), or null. Hydrants do not count here.
   */
  draftSource(portId: string, v: Vehicle = this.engine): DraftSite | null {
    const port = v.layout.ports.find((p) => p.id === portId);
    if (!v.present || port?.kind !== 'intake' || !port.suction) return null;
    const at = v.anchor(portId, _v)!;
    const s = this.world.sampler;
    const w = config.vehicles.water;
    const intake: [number, number, number] = [at.x, at.y, at.z];
    // The nearer of the lake and a portable tank.
    const tank = tankDraftSite(intake, this.tanks, w);
    const lake = draftSite(intake, { level: s.waterLevel, depthAt: (x, z) => s.waterDepth(x, z) }, w);
    return lake && (!tank || lake.distance < tank.distance) ? lake : tank;
  }

  /** A fixed simulation step. */
  update(dt: number): void {
    if (this.engine.present) this.engine.state.update(dt);
  }

  /** One line for the debug overlay. */
  describe(): string {
    const e = this.engine;
    if (!e.present) return 'engine -';
    const where = this.place.kind === 'spot' ? this.place.spot : `${e.pose.x.toFixed(0)},${e.pose.z.toFixed(0)}`;
    const pump = e.state.pumpEngaged ? `pump on${e.state.prime.kind === 'priming' ? ' (priming)' : e.state.onSupply ? ` (${e.state.supply.kind})` : ''}` : 'pump off';
    return `engine ${where}  tank ${e.state.tank.toFixed(0)} L  ${pump}  lines ${[...e.state.lines.keys()].map((k) => (e.state.charged.has(k) ? `${k}*` : k)).join(' ') || '-'}`;
  }

  dispose(): void {
    this.engine.dispose();
    this.root.removeFromParent();
  }
}

const _e = new Euler();
const _v = new Vector3();
