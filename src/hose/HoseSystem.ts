/**
 * Hose play at the fire engine, the way a one-person wildland crew does it,
 * with each step one press of E at a part of the truck:
 *
 *   - The hose (its nozzle hangs at the back, on the tailboard; the reel is on
 *     top): take the booster hose out, or put it away. It lies
 *     where you walk (src/hose/hoseLay.ts), takes slack back when you walk back
 *     over it, and stops you at its length (config.hose.length). Taking it
 *     out turns the water to it on (the pump engages and pressure builds over
 *     `hose.chargeTime`); putting it away shuts it off.
 *   - Suction intake (back, low; only near water deep enough to draft from):
 *     fill the tank from the lake. One press couples the hard suction to a
 *     strainer in the water and primes the pump; after
 *     `vehicles.fireEngine.primeTime` the pump draws from the lake. Press again to stop.
 *
 * Holding the hose: hold the left mouse button to open the nozzle (water comes
 * from the tank at the pattern's flow); R or the right mouse button switches
 * straight stream (far, narrow) and fog (near, wide). Where the water lands it
 * puts fire out (FireDirector.extinguish).
 *
 * The engine's parts are interactables (src/core/interactions.ts) made each
 * frame from where the engine stands; the game picks and uses them like level
 * triggers; `areaOf` gives each part's box for the glow (PartHighlight).
 */
import { Matrix4, Mesh, Quaternion, Vector3, type PerspectiveCamera, type Scene } from 'three';
import { config } from '../config';
import { createStylisedMaterial } from '../art/StylisedMaterial';
import { hexToLinear } from '../art/color';
import type { Interactable } from '../core/interactions';
import type { FireDirector } from '../fire/FireDirector';
import type { Vehicles } from '../vehicles/Vehicles';
import type { World } from '../world/World';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { HoseHintState } from '../ui/HoseHint';
import type { PartArea } from '../vehicles/PartHighlight';
import { GeoBuilder, cyl } from '../world/props/geomKit';
import { HoseLay, type P2 } from './hoseLay';
import { smoothResample } from './smoothPath';
import { buildNozzle, NOZZLE_BACK, NOZZLE_TIP } from './nozzleModel';
import { nozzleElevation, rampPressure, streamImpact, type Impact, type StreamPhysics } from './stream';
import { StreamCore } from './StreamCore';
import { TubeMesh } from './TubeMesh';
import { WaterSpray } from './WaterSpray';

export type NozzlePattern = 'straight' | 'fog';
export type HoseTarget = 'engine:reel' | 'engine:intake';

/** The booster line's port on the engine (fireEngineLayout). */
const REEL = 'reel';
/** The suction intake on the pump panel. */
const INTAKE = 'intake-rear';
const LINE_ID = 'booster';
/** The reel drum's radius in the model (src/world/props/fireEngine.ts). */
const REEL_DRUM = 0.3;
/** The stowed nozzle's origin sits this high over the tailboard (its tip, 0.2 m below, just touches it). */
const STOW_DROP = 0.22;

export class HoseSystem {
  /** The laid line while the hose is off the reel (null: on the reel). */
  lay: HoseLay | null = null;
  pattern: NozzlePattern = 'straight';
  /** Line pressure at the nozzle, 0..1. */
  pressure = 0;
  /** How much water is flowing this step, 0..1 of the pattern's full flow. */
  strength = 0;
  /** Where the stream lands this step (null when shut or nothing in reach). */
  impact: Impact | null = null;
  /** Where the hard suction's strainer sits in the water, while connected. */
  suctionSite: { x: number; z: number; level: number; source: 'lake' | 'tank' } | null = null;

  private mat = createStylisedMaterial({});
  private hose = new TubeMesh(this.mat, config.hose.radius, config.hose.color);
  private suction = new TubeMesh(this.mat, config.hose.suction.radius, config.hose.suction.color);
  private strainer: Mesh;
  private nozzle: Mesh;
  /** The nozzle hanging on the tailboard while the hose is on the reel. */
  private stowed: Mesh;
  readonly spray = new WaterSpray(config.hose.water.spray, false, 4242);
  readonly mist = new WaterSpray(config.hose.water.mist, true, 977);
  private core = new StreamCore();
  /** The water in flight, one parcel per step (a ring, by sequence number). */
  private parcels: Parcel[] = Array.from({ length: PARCELS }, () => new Parcel());
  /** The next parcel's sequence number; skipped by one when the flow stops, so a stream's parcels run unbroken. */
  private seq = 0;
  private flowing = false;
  /** Seconds since the last fixed step (to draw the parcels where they are now). */
  private since = 0;
  /** The nozzle's smoothed aim. */
  private aimDir = new Vector3();
  private aimed = false;
  private corePts: number[] = [];
  private coreR: number[] = [];
  private coreA: number[] = [];
  private tip = new Vector3();
  private dir = new Vector3();
  private path: Vector3[] = [];
  /** Seconds left to show the no-water warning (after trying to spray). */
  private dryShow = 0;
  private dryReason = '';

  constructor(
    scene: Scene,
    private world: World,
    private vehicles: Vehicles,
    private fire: FireDirector,
    private camera: PerspectiveCamera,
    private physics: PhysicsWorld,
  ) {
    this.nozzle = new Mesh(buildNozzle(), this.mat.material);
    this.nozzle.visible = false;
    this.nozzle.name = 'nozzle';
    this.stowed = new Mesh(this.nozzle.geometry, this.mat.material);
    this.stowed.matrixAutoUpdate = false;
    this.stowed.visible = false;
    this.stowed.name = 'nozzleStowed';
    const sb = new GeoBuilder();
    const g = cyl(0.11, 0.11, 0.3, 8);
    sb.add(g, { flat: true, color: hexToLinear(config.vehicles.fireEngine.colors.aluminium) });
    g.dispose();
    this.strainer = new Mesh(sb.build(), this.mat.material);
    this.strainer.visible = false;
    this.hose.mesh.name = 'hoseLine';
    this.suction.mesh.name = 'hardSuction';
    scene.add(this.hose.mesh, this.suction.mesh, this.strainer, this.nozzle, this.stowed, this.spray.points, this.mist.points, this.core.mesh);
  }


  get holding(): boolean {
    return this.lay !== null;
  }

  private get engine() {
    return this.vehicles.engine;
  }

  /** The top of the drawn ground, road or path. */
  private groundAt = (x: number, z: number): number => this.world.surfaceHeight(x, z);

  /** Where water stops falling: the ground, or the lake's surface over it. */
  private floorAt = (x: number, z: number): number => {
    const g = this.world.surfaceHeight(x, z);
    const s = this.world.sampler;
    return s.waterLevel !== null && s.waterDepth(x, z) > 0 ? Math.max(g, s.waterLevel) : g;
  };

  /** Something solid (a tree, a wall, the truck) across a step of the stream: how far along it, or null. */
  private blocked = (x: number, y: number, z: number, dx: number, dy: number, dz: number): number | null => this.physics.castSolid(x, y, z, dx, dy, dz);

  /** For PlayerController.leash: the hose end can go no further than the hose reaches. */
  readonly leash = (x: number, z: number): P2 => (this.lay ? this.lay.follow(x, z) : [x, z]);

  /** Drop all hose state (the engine moved or left). */
  reset(): void {
    this.lay = null;
    this.suctionSite = null;
    this.pressure = 0;
    this.strength = 0;
    this.impact = null;
  }

  /** Where the hose leaves the tailboard's back edge (engine model space). */
  private dropPoint(): [number, number, number] {
    const L = this.engine.layout;
    const lay = config.hose.lay;
    return [lay.dropX, 0, L.rear - 0.25 - lay.dropOut];
  }

  /**
   * The hose's run on the truck (engine model space): off the back of the
   * reel drum, along the top of the body, over the back edge, down the pump
   * panel beside the suction intake, and over the tailboard's edge.
   */
  private truckRun(stowed: boolean): [number, number, number][] {
    const L = this.engine.layout;
    const c = config.vehicles.fireEngine;
    const r = config.hose.radius;
    const x = config.hose.lay.dropX;
    const [, ry, rz] = L.ports.find((p) => p.id === REEL)!.pos;
    const top = c.body.top + r + 0.01;
    const tail = c.frameTop - 0.24 + r; // the tailboard's top
    // Just off the pump panel and tail light (their fronts 5 cm behind the body), whatever the hose's thickness.
    const face = hoseFace(L.rear, r);
    // Round the body's top back edge at the hose's radius and a little.
    const bend = r + 0.015;
    const tailEnd = L.rear - 0.25;
    const run: [number, number, number][] = [
      // Off the drum's right end, then over the front end of the ladder to the lane outside it.
      [REEL_DRUM, ry - 0.1, rz - REEL_DRUM - r],
      [(REEL_DRUM + x) / 2, top + 0.1, rz - REEL_DRUM - 0.12],
      [x, top + 0.12, rz - REEL_DRUM - 0.3],
      [x, top, rz - REEL_DRUM - 0.6],
      [x, top, L.rear + 0.08],
      [x, c.body.top + bend * Math.SQRT1_2, L.rear - bend * Math.SQRT1_2],
      [x, c.body.top - 0.14, face],
    ];
    // Stowed: down to the nozzle hanging on the tailboard. Out: over the tailboard's edge.
    if (stowed) run.push([x, tail + STOW_DROP + 0.12, face]);
    else run.push([x, tail + 0.1, face], [x, tail + 0.02, face - 0.04], [x, tail, tailEnd + 0.04], [x, tail - 0.04, tailEnd - r]);
    return run;
  }

  /** Where the stowed nozzle hangs (engine model space): tip down, resting on the tailboard. */
  private stowPose(out: Matrix4): Matrix4 {
    const L = this.engine.layout;
    const c = config.vehicles.fireEngine;
    _m2.makeRotationX(-Math.PI / 2).setPosition(config.hose.lay.dropX, c.frameTop - 0.24 + STOW_DROP, hoseFace(L.rear, config.hose.radius));
    return out.multiplyMatrices(this.engine.group.matrixWorld, _m2);
  }

  /** A point in engine model space, in the world. */
  private local(x: number, y: number, z: number, out: Vector3): Vector3 {
    return out.set(x, y, z).applyMatrix4(this.engine.group.matrixWorld);
  }

  // ------------------------------------------------------------ interactions

  /**
   * Each part of the truck you can use, as a box in engine model space (the
   * interactable sits at its centre; the glow fills it).
   */
  private area(id: HoseTarget): PartArea {
    const L = this.engine.layout;
    const c = config.vehicles.fireEngine;
    const [ix, iy, iz] = L.ports.find((p) => p.id === INTAKE)!.pos;
    if (id === 'engine:reel') {
      // The hose hanging down the back on the driver's side, and its nozzle on the tailboard. The glow
      // pads the box by `pad` each way: keep it clear of the tailboard under it, the pump panel in front of
      // it and the tail light beside it.
      const x = config.hose.lay.dropX;
      const pad = config.hose.highlight.pad;
      const y0 = c.frameTop - 0.24 + pad + 0.005, y1 = c.body.top - 0.4;
      const z0 = L.rear - 0.2 + pad, z1 = L.rear - 0.045 - pad;
      const x0 = x - 0.15 + pad, x1 = Math.min(x + 0.15, c.bodyWidth / 2 - 0.2) - pad;
      return { center: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], size: [x1 - x0, y1 - y0, z1 - z0] };
    }
    return { center: [ix, iy, iz + 0.02], size: [0.42, 0.36, 0.36] };
  }

  /** The box of an engine part this system owns (for the glow), or null for anything else or a part not offered now. */
  areaOf(id: string | null): PartArea | null {
    if (!this.engine.present) return null;
    if (id === 'engine:reel') return this.area(id);
    if (id === 'engine:intake' && (this.suctionSite || this.vehicles.draftSource(INTAKE))) return this.area(id);
    return null;
  }

  /** The engine's interactables, where it stands now (none when it is not on the map). */
  interactables(): Interactable[] {
    const e = this.engine;
    if (!e.present || !e.state.can('hoses')) return [];
    const r = config.hose.reach;
    const make = (id: HoseTarget, reach: number): Interactable => {
      const v = this.local(...this.area(id).center, _a);
      return { id, center: [v.x, v.y, v.z], shape: 'sphere', size: [reach], goto: null, use: null, prompt: this.prompt(id) };
    };
    const list = [make('engine:reel', r.reel)];
    // The suction intake only matters where there is water to draft from (or while drafting).
    if (this.suctionSite || this.vehicles.draftSource(INTAKE)) list.push(make('engine:intake', r.intake));
    return list;
  }

  /** What E does at a target now, in plain words (also shown as its prompt). */
  prompt(id: HoseTarget): string {
    if (id === 'engine:reel') return this.holding ? 'Stow hose' : 'Deploy hose';
    const from = (this.suctionSite ?? this.vehicles.draftSource(INTAKE))?.source === 'tank' ? 'the drafting tank' : 'lake';
    return this.suctionSite ? `Stop filling from ${from}` : `Fill tank from ${from}`;
  }

  /** E at a target. */
  use(id: string): void {
    const st = this.engine.state;
    if (id === 'engine:reel') {
      if (this.holding) {
        // Back on the reel, and the water to it shut off.
        this.lay = null;
        st.shutLine(REEL);
      } else if (st.lines.has(REEL) || st.connectLine(REEL, LINE_ID).ok) {
        // Out with the water on: the hose is ready to spray (pressure builds over `hose.chargeTime`).
        const [x, , z] = this.dropPoint();
        const s = this.local(x, 0, z, _a);
        this.lay = new HoseLay([s.x, s.z], config.hose);
        st.chargeLine(REEL);
      }
    } else if (id === 'engine:intake') {
      if (this.suctionSite) {
        st.endSupply();
        this.suctionSite = null;
      } else {
        // One step: the hard suction into the water, then prime the pump.
        const site = this.vehicles.draftSource(INTAKE);
        if (site && st.startDraft(INTAKE).ok) {
          this.suctionSite = { x: site.x, z: site.z, level: site.level, source: site.source };
          st.startPriming();
        }
      }
    }
  }

  /**
   * The on-screen hint: the controls while holding the hose, the water tank
   * while the hose is out with the water on or while filling from the lake,
   * and why no water comes when you try to spray without any (null when there
   * is nothing to show).
   */
  hint(): HoseHintState | null {
    if (!config.hose.hint || !this.engine.present) return null;
    const st = this.engine.state;
    const showTank = this.holding || st.supply.kind === 'draft';
    const tank = showTank ? `${Math.round(st.tank).toLocaleString('en-US')} / ${st.tankCapacity.toLocaleString('en-US')} L` : null;
    const warning = this.holding && this.dryShow > 0 ? this.dryReason : null;
    const controls: HoseHintState['controls'] = this.holding
      ? [
          [['mouse-left'], 'Spray'],
          [['R'], this.pattern === 'straight' ? 'Switch to wide fog' : 'Switch to straight stream'],
        ]
      : [];
    if (!controls.length && !tank && !warning) return null;
    return { controls, tank, warning };
  }

  // ------------------------------------------------------------ simulation

  /** One fixed step: pressure, flow from the engine, where the water lands, and fire put out there. */
  fixedUpdate(dt: number, sprayHeld: boolean, patternPressed: boolean): void {
    const e = this.engine;
    const st = e.state;
    // The engine moved or left (everything was uncoupled): let go of what no longer exists.
    if (!e.present && (this.lay || this.suctionSite)) this.reset();
    if (this.lay && !st.lines.has(REEL)) this.lay = null;
    // The hose out always has water to it (if something shut it).
    if (this.lay && !st.charged.has(REEL)) st.chargeLine(REEL);
    if (this.suctionSite && st.supply.kind !== 'draft') this.suctionSite = null;
    if (patternPressed && this.holding) this.pattern = this.pattern === 'straight' ? 'fog' : 'straight';

    const h = config.hose;
    const water = st.onSupply || st.tank > 0;
    const target = this.holding && st.pumpEngaged && st.charged.has(REEL) && water ? 1 : 0;
    this.pressure = rampPressure(this.pressure, target, dt, h.chargeTime, h.bleedTime);
    this.strength = 0;
    this.impact = null;
    // A warning shows (for a while) when you try to spray with no water coming.
    const linger = h.hintLinger;
    this.dryShow = Math.max(0, this.dryShow - dt);
    if (this.holding && sprayHeld) {
      const why = !water ? 'The water tank is empty' : null;
      if (why) {
        this.dryShow = linger;
        this.dryReason = why;
      }
    }
    this.since = 0;
    this.flyParcels(dt);
    const wasFlowing = this.flowing;
    this.flowing = false;
    // The nozzle in hand is aimed all the time (you see where it will throw the water before you open it).
    if (this.holding) this.aim(dt);
    else this.aimed = false;
    if (!this.holding || !sprayHeld || this.pressure < 0.02) return this.stopFlow(wasFlowing);

    const n = h.nozzle[this.pattern];
    const want = n.flow * this.pressure * dt;
    const got = st.flow(REEL, want);
    this.strength = want > 0 ? (this.pressure * got) / want : 0;
    if (this.strength < 0.01) return this.stopFlow(wasFlowing);
    const speed = n.speed * Math.sqrt(this.strength);
    const phys: StreamPhysics = { speed, drag: h.nozzle.drag, gravity: h.nozzle.gravity };
    this.flowing = true;

    // This step's water leaves the tip as one parcel, along its own path: it keeps the way it was
    // aimed (sweep the nozzle and the stream bends after it) and lands, or meets something solid,
    // where its path does.
    const hit = streamImpact([this.tip.x, this.tip.y, this.tip.z], [this.dir.x, this.dir.y, this.dir.z], phys, this.floorAt, h.aim.flightStep, h.aim.maxFlight, this.blocked);
    const w = h.water;
    const straight = this.pattern === 'straight';
    const p = this.parcels[this.seq % PARCELS];
    p.launch(this.seq++, this.pattern, this.tip, this.dir, speed, dt, this.strength, hit, h.aim.maxFlight);
    p.breakAt = straight ? Math.min(w.core.maxTime, w.core.breakup * p.life) : w.core.fogTime;
    if (straight) {
      // Droplets leave with the water, in a thin cone around it, and show where the core breaks up.
      this.spray.emit(dt, w.spray.rate, this.tip, this.dir, speed, n.spread, this.strength, p.floor, p.breakAt * 0.8, p.life + 0.05);
    } else {
      // Fog: the cone of droplets opens at the tip; mist where it opens.
      this.spray.emit(dt, w.spray.rate, this.tip, this.dir, speed, n.spread, this.strength, p.floor, 0.04, p.life * 1.4);
      _g.copy(this.tip).addScaledVector(this.dir, w.mist.fogOut);
      this.mist.emit(dt, w.mist.rate * 1.5, _g, this.dir, speed * 0.3, n.spread * 1.2, this.strength, p.floor);
    }
  }

  /** The flow stopped this step: the next parcel starts a new stream (the water in the air flies on). */
  private stopFlow(wasFlowing: boolean): void {
    this.strength = 0;
    if (wasFlowing) this.seq++;
  }

  /**
   * Each parcel in the air flies on: a straight stream's breaks into droplets
   * and mist when it has flown `breakAt`; one that has flown its life lands
   * there (or on what was in its way), puts fire out and splashes.
   */
  private flyParcels(dt: number): void {
    const h = config.hose;
    const w = h.water;
    const k = Math.max(0, 1 - h.nozzle.drag * dt);
    for (const p of this.parcels) {
      if (!p.alive) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.alive = false;
        if (!p.hit) continue;
        const n = h.nozzle[p.pattern];
        const { x, y, z } = p.hit;
        this.impact = p.hit;
        this.fire.extinguish(x, z, n.radius, n.rate * p.strength * p.dt);
        _g.set(x, y + 0.1, z);
        this.mist.emit(p.dt, w.mist.impactRate, _g, _upY, 1.4, 70, p.strength, y);
        continue;
      }
      p.vel.multiplyScalar(k);
      p.vel.y -= h.nozzle.gravity * dt;
      p.pos.addScaledVector(p.vel, dt);
      if (p.pattern === 'straight' && !p.broke && p.age >= p.breakAt * 0.8) {
        // The rope of water breaks up: a puff of mist.
        p.broke = true;
        const sp = p.vel.length();
        _h.copy(p.vel).divideScalar(Math.max(1e-6, sp));
        this.mist.emit(p.dt, w.mist.rate, p.pos, _h, sp * 0.35, 30, p.strength, p.floor);
      }
    }
  }

  /**
   * The nozzle tip, and the way the water leaves it: where you look, lifted
   * `aim.lift` (as a nozzle is held a little high to carry the water), the
   * same for every bit of the view's movement so the aim is easy to fine-tune;
   * kept between `aim.minElevation` and `aim.maxElevation`. The nozzle follows
   * over `aim.smooth` s.
   */
  private aim(dt: number): void {
    const a = config.hose.aim;
    const view = this.camera.getWorldDirection(_h);
    const ll = Math.hypot(view.x, view.z);
    // Straight up or down: keep the way it was heading.
    const ax = ll > 1e-4 ? view.x / ll : this.aimed ? this.aimDir.x / (Math.hypot(this.aimDir.x, this.aimDir.z) || 1) : 0;
    const az = ll > 1e-4 ? view.z / ll : this.aimed ? this.aimDir.z / (Math.hypot(this.aimDir.x, this.aimDir.z) || 1) : -1;
    const pitch = Math.asin(Math.max(-1, Math.min(1, view.y)));
    const el = nozzleElevation(pitch, a.lift, a.minElevation, a.maxElevation);
    const c = Math.cos(el);
    _i.set(ax * c, Math.sin(el), az * c);
    if (!this.aimed) this.aimDir.copy(_i);
    else this.aimDir.lerp(_i, 1 - Math.exp(-dt / Math.max(1e-3, a.smooth))).normalize();
    this.aimed = true;
    this.dir.copy(this.aimDir);
    this.nozzlePoint(NOZZLE_TIP, this.tip);
  }

  /** The nozzle in hand: at the grip, its tip (-Z) along the aim, upright to the view. */
  private nozzlePose(): Quaternion {
    const grip = this.gripAt(_j);
    if (!this.aimed) return _q.copy(this.camera.quaternion);
    _up.setFromMatrixColumn(this.camera.matrixWorld, 1);
    _m2.lookAt(grip, _k.copy(grip).add(this.aimDir), _up);
    return _q.setFromRotationMatrix(_m2);
  }

  /** The grip of the nozzle in hand, in the world. */
  private gripAt(out: Vector3): Vector3 {
    const o = config.hose.hand.offset;
    return out.set(o[0], o[1], -o[2]).applyMatrix4(this.camera.matrixWorld);
  }

  /** A point of the nozzle model (NOZZLE_TIP, NOZZLE_BACK) as held now, in the world. */
  private nozzlePoint(local: Vector3, out: Vector3): Vector3 {
    const q = this.nozzlePose();
    return out.copy(local).applyQuaternion(q).add(this.gripAt(_j));
  }

  // ------------------------------------------------------------ drawing

  /**
   * Each frame: the nozzle in hand, the laid hose from the reel to the hand,
   * the hard suction to its strainer, and the droplets.
   */
  render(dt: number, feet: Vector3, showNozzle: boolean, viewportHeightPx: number): void {
    const h = config.hose;
    const o = h.hand.offset;
    this.nozzle.visible = this.holding && showNozzle;
    if (this.nozzle.visible) {
      this.gripAt(this.nozzle.position);
      this.nozzle.quaternion.copy(this.nozzlePose());
    }

    if (this.lay && this.engine.present) {
      const pts: Vector3[] = [];
      let k = 0;
      const push = (v: Vector3) => {
        pts.push((this.path[k++] ??= new Vector3()).copy(v));
      };
      // On the truck: off the reel, over the top, down the back, over the tailboard.
      for (const [x, y, z] of this.truckRun(false)) push(this.local(x, y, z, _a));
      const edge = _b.copy(pts[pts.length - 1]);

      // On the ground: the laid points and the feet, smoothed and resampled so the
      // tube follows the drawn ground (and roads) between them.
      const ground: P2[] = [...this.lay.points, [feet.x, feet.z]];
      const lift = h.radius + h.lay.lift;
      const curve = smoothResample(ground, h.lay.sample);

      // Off the tailboard: the hose hangs and curves onto the ground at the first laid point.
      const [g0x, g0z] = curve[0];
      const gy = this.groundAt(g0x, g0z) + lift;
      const drop = Math.max(2, Math.ceil((edge.y - gy) / 0.12));
      for (let i = 1; i < drop; i++) {
        const t = i / drop;
        // A quadratic from the edge, its control straight under the edge at ground height: it falls, then lies down.
        const u = 1 - t;
        const x = u * u * edge.x + 2 * u * t * (edge.x * 0.85 + g0x * 0.15) + t * t * g0x;
        const z = u * u * edge.z + 2 * u * t * (edge.z * 0.85 + g0z * 0.15) + t * t * g0z;
        const y = u * u * edge.y + 2 * u * t * gy + t * t * gy;
        push(_c.set(x, Math.max(y, this.groundAt(x, z) + lift), z));
      }
      for (const [x, z] of curve) push(_c.set(x, this.groundAt(x, z) + lift, z));

      if (this.nozzle.visible) {
        // Up from the ground at the feet, under the arm, and forward into the coupling behind the
        // nozzle: behind and below the eye, so it never hangs in view ahead.
        const back = this.nozzlePoint(NOZZLE_BACK, _d);
        const fwd = this.aimed ? _e.copy(this.aimDir) : this.camera.getWorldDirection(_e);
        const fl = Math.hypot(fwd.x, fwd.z) || 1;
        const fx = fwd.x / fl, fz = fwd.z / fl;
        const eye = this.camera.position;
        // Under the arm: below the eye, on the nozzle's side, a little behind.
        const hx = eye.x - fz * o[0] - fx * h.hand.carryBack, hz = eye.z + fx * o[0] - fz * h.hand.carryBack;
        const hy = Math.max(eye.y - h.hand.carry, this.groundAt(hx, hz) + 0.3);
        const fy = this.groundAt(feet.x, feet.z) + lift;
        const quad = (ax: number, ay: number, az: number, cx: number, cy: number, cz: number, bx: number, by: number, bz: number, n: number) => {
          for (let i = 1; i <= n; i++) {
            const t = i / n, u = 1 - t;
            push(_c.set(u * u * ax + 2 * u * t * cx + t * t * bx, u * u * ay + 2 * u * t * cy + t * t * by, u * u * az + 2 * u * t * cz + t * t * bz));
          }
        };
        // Up off the ground, nearly straight under the arm.
        quad(feet.x, fy, feet.z, hx, fy + 0.15, hz, hx, hy, hz, 5);
        // Then forward and up into the coupling, along the nozzle's axis.
        const ax2 = back.x - fwd.x * 0.3, ay2 = back.y - fwd.y * 0.3, az2 = back.z - fwd.z * 0.3;
        quad(hx, hy, hz, ax2, Math.min(ay2, hy + 0.2), az2, back.x, back.y, back.z, 6);
      }
      this.hose.setPath(pts);
    } else if (this.engine.present) {
      // On the reel: over the top and down the back to the nozzle hanging there.
      const pts: Vector3[] = [];
      let k = 0;
      for (const [x, y, z] of this.truckRun(true)) pts.push((this.path[k++] ??= new Vector3()).copy(this.local(x, y, z, _a)));
      this.hose.setPath(pts);
    } else {
      this.hose.setPath([]);
    }
    this.stowed.visible = !this.lay && this.engine.present;
    if (this.stowed.visible) {
      this.stowPose(this.stowed.matrix);
      this.stowed.matrixWorld.copy(this.stowed.matrix);
    }

    if (this.suctionSite && this.engine.present) {
      const intake = this.engine.anchor(INTAKE, _a)!;
      const out = this.engine.anchorDirection(INTAKE, _b)!;
      const level = this.suctionSite.level;
      const end = _c.set(this.suctionSite.x, level - 0.45, this.suctionSite.z);
      const p1 = _d.copy(intake).addScaledVector(out, 0.35);
      const midX = (p1.x + end.x) / 2, midZ = (p1.z + end.z) / 2;
      const p2 = _e.set(midX, Math.max(this.groundAt(midX, midZ), level) + h.suction.radius, midZ);
      const p3 = _f.set(end.x * 0.8 + p2.x * 0.2, Math.max(level - 0.1, this.groundAt(end.x, end.z) + 0.1), end.z * 0.8 + p2.z * 0.2);
      this.suction.setPath([intake, p1, p2, p3, end]);
      this.strainer.visible = true;
      this.strainer.position.copy(end);
    } else {
      this.suction.setPath([]);
      this.strainer.visible = false;
    }

    // The stream's core through the parcels in flight, newest first, from the nozzle as drawn this
    // frame while it flows; a straight stream's holds together until it breaks up, fog's opens out.
    this.since += dt;
    const pts = this.corePts, R = this.coreR, A = this.coreA;
    pts.length = R.length = A.length = 0;
    const w = h.water;
    const c = w.core;
    let along = 0;
    let lastPattern: NozzlePattern | null = null;
    const point = (x: number, y: number, z: number, age: number, limit: number, pattern: NozzlePattern, strength: number) => {
      const n = pts.length;
      if (n) along += Math.hypot(x - pts[n - 3], y - pts[n - 2], z - pts[n - 1]);
      pts.push(x, y, z);
      const u = Math.min(1, age / limit);
      if (pattern === 'straight') {
        R.push(c.r0 + (c.r1 - c.r0) * u);
        // Solid from the tip, thinning out over its last 45% as it breaks into drops.
        A.push(c.alpha * strength * (u < 0.55 ? 1 : Math.max(0, 1 - (u - 0.55) / 0.45)));
      } else {
        R.push(c.fogR0 + Math.tan((h.nozzle.fog.spread * Math.PI) / 180) * along);
        A.push(c.fogAlpha * strength * Math.pow(1 - u, 1.3));
      }
    };
    if (this.flowing && this.holding && this.nozzle.visible) {
      const tip = this.nozzlePoint(NOZZLE_TIP, _a);
      point(tip.x, tip.y, tip.z, 0, 1, this.pattern, this.strength);
      lastPattern = this.pattern;
    }
    for (let q = this.seq - 1; q >= 0 && q > this.seq - PARCELS; q--) {
      const p = this.parcels[q % PARCELS];
      if (!p.alive || p.seq !== q || (lastPattern && p.pattern !== lastPattern)) break;
      const age = p.age + this.since;
      if (age > p.breakAt) {
        // The end of the core, cut where it breaks up.
        const back = age - p.breakAt;
        point(p.pos.x + p.vel.x * (this.since - back), p.pos.y + p.vel.y * (this.since - back), p.pos.z + p.vel.z * (this.since - back), p.breakAt, p.breakAt, p.pattern, p.strength);
        break;
      }
      point(p.pos.x + p.vel.x * this.since, p.pos.y + p.vel.y * this.since, p.pos.z + p.vel.z * this.since, age, p.breakAt, p.pattern, p.strength);
      lastPattern = p.pattern;
    }
    if (pts.length >= 6) this.core.set(pts, R, A, dt);
    else this.core.hide();

    this.spray.setView(this.camera, viewportHeightPx);
    this.spray.update(dt, h.nozzle.drag, h.nozzle.gravity);
    this.mist.setView(this.camera, viewportHeightPx);
    this.mist.update(dt, h.water.mist.drag, h.water.mist.gravity);
  }

  dispose(): void {
    this.hose.dispose();
    this.suction.dispose();
    this.spray.dispose();
    this.mist.dispose();
    this.core.dispose();
    this.nozzle.geometry.dispose();
    this.strainer.geometry.dispose();
    this.nozzle.removeFromParent();
    this.strainer.removeFromParent();
  }
}

const _a = new Vector3();
const _b = new Vector3();
const _c = new Vector3();
const _d = new Vector3();
const _e = new Vector3();
const _f = new Vector3();
const _g = new Vector3();
const _h = new Vector3();
const _j = new Vector3();
const _k = new Vector3();
const _up = new Vector3();
const _q = new Quaternion();
const _i = new Vector3();
const _upY = new Vector3(0, 1, 0);

/** How far back of the body (engine model space z) the hose hangs down the back: clear of the panel and tail light. */
function hoseFace(rear: number, r: number): number {
  return rear - 0.05 - r - 0.012;
}

/** Parcels kept in flight: enough for the longest flight at 60 steps a second. */
const PARCELS = 300;

/** One step's water in flight: where it is, and where (and when) it lands. */
class Parcel {
  alive = false;
  seq = -1;
  pattern: NozzlePattern = 'straight';
  pos = new Vector3();
  vel = new Vector3();
  age = 0;
  /** Seconds until it lands (or the most it flies). */
  life = 0;
  /** When a straight stream's core breaks up (s), and whether it has. */
  breakAt = 0;
  broke = false;
  hit: Impact | null = null;
  /** Height where its droplets stop. */
  floor = 0;
  /** The step's length and flow (0..1): how much water it carries. */
  dt = 0;
  strength = 0;

  launch(seq: number, pattern: NozzlePattern, tip: Vector3, dir: Vector3, speed: number, dt: number, strength: number, hit: Impact | null, maxFlight: number): void {
    this.alive = true;
    this.seq = seq;
    this.pattern = pattern;
    this.pos.copy(tip);
    this.vel.copy(dir).multiplyScalar(speed);
    this.age = 0;
    this.life = hit ? hit.t : maxFlight;
    this.broke = false;
    this.hit = hit;
    this.floor = hit ? hit.y : tip.y - 50;
    this.dt = dt;
    this.strength = strength;
  }
}
const _m2 = new Matrix4();

