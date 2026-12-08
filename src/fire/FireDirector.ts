/**
 * The fire API for stages, sequences and (later) tools. Holds the current
 * fire scene (areas, smoke columns, wind, haze) and the two fire grids:
 *  - `near`: fine, over the loaded map's square; flames, embers, wisps and
 *    suppression happen here
 *  - `far`: coarse, over the whole world; fires on other maps show from afar
 *
 * Nothing spreads on its own. A stage sets what burns:
 *   fire.loadScene('hill-fire', { transition: 8 })
 *   fire.setArea({ id: 'east-flank', shape, state: 'burning', intensity: 0.9 }, { transition: 20 })
 *   fire.setState('east-flank', 'smouldering', { transition: 60 })
 *   fire.addSpotFire(x, z, { radius: 2 })
 * and a tool puts fire out:
 *   fire.extinguish(x, z, radius, amount)  // only `extinguishable` areas respond
 *
 * Events (through `emit`): fire:scene, fire:area, fire:spot, fire:suppressed, fire:out.
 *
 * Pure: no Three.js.
 */
import { FireField, type FireFieldOptions, type FireHit, type SuppressResult } from './FireField';
import type { Bounds } from './fireShape';
import { boundsOverlap, shapeBounds, shapeCentroid, shapeDistance } from './fireShape';
import { validateFireScene, type FireArea, type FireScene, type FireState, type FireWind, type SmokeColumn } from './fireTypes';

export type FireEvents = {
  /** A scene was loaded (or cleared: id null). */
  'fire:scene': { id: string | null };
  /** An area was added, changed or removed (state null). */
  'fire:area': { id: string; state: FireState | null };
  'fire:spot': { id: string; x: number; z: number };
  /** Suppression touched fire. */
  'fire:suppressed': { x: number; z: number; affected: number; blocked: number; cellsOut: number };
  /** An area was put out completely. */
  'fire:out': { id: string };
};

export type FireEmit = <K extends keyof FireEvents>(type: K, payload: FireEvents[K]) => void;

export interface FireDirectorOptions {
  /** The loaded map's square (the fine grid covers it plus `margin`). */
  mapRect: Bounds;
  /** The whole world (the coarse grid). */
  worldRect: Bounds;
  margin: number;
  farCell: number;
  /** Grid options (cell = the fine grid's). */
  field: FireFieldOptions;
  defaultWind: FireWind;
  defaultTransition: number;
}

export interface ChangeOptions {
  /** Seconds to ease in (default config.fire.transition). */
  transition?: number;
}

let spotCounter = 0;

export class FireDirector {
  readonly near: FireField;
  readonly far: FireField;
  sceneId: string | null = null;
  wind: FireWind;
  /** Scene haze (the renderer adds automatic haze near fire). */
  haze = 0;
  private areas: FireArea[] = [];
  private columnList: SmokeColumn[] = [];
  /** Bumped when areas or columns change (renderers rebuild their emitters). */
  version = 0;

  constructor(
    private o: FireDirectorOptions,
    private emit: FireEmit = () => {},
  ) {
    const m = o.margin;
    const r = o.mapRect;
    this.near = new FireField({ minX: r.minX - m, minZ: r.minZ - m, maxX: r.maxX + m, maxZ: r.maxZ + m }, o.field);
    this.far = new FireField(o.worldRect, { ...o.field, cell: o.farCell, edgeNoise: o.field.edgeNoise * 1.5, seed: o.field.seed + 7 });
    this.wind = { ...o.defaultWind };
  }

  get areaList(): readonly FireArea[] {
    return this.areas;
  }

  get columns(): readonly SmokeColumn[] {
    return this.columnList;
  }

  area(id: string): FireArea | undefined {
    return this.areas.find((a) => a.id === id);
  }

  /** Replace everything with a scene. Throws on an invalid scene. */
  loadScene(scene: FireScene, opts: ChangeOptions = {}): void {
    const problems = validateFireScene(scene);
    if (problems.length) throw new Error(`Invalid fire scene: ${problems.join('; ')}`);
    this.sceneId = scene.id;
    this.areas = scene.areas.map((a) => structuredClone(a));
    this.columnList = (scene.columns ?? []).map((c) => structuredClone(c));
    this.wind = { ...(scene.wind ?? this.o.defaultWind) };
    this.haze = scene.haze ?? 0;
    this.apply(opts, new Set(this.areas.map((a) => a.id)), true);
    this.emit('fire:scene', { id: scene.id });
  }

  /** No fire anywhere. */
  clear(opts: ChangeOptions = {}): void {
    this.sceneId = null;
    this.areas = [];
    this.columnList = [];
    this.haze = 0;
    this.apply(opts, new Set(), true);
    this.emit('fire:scene', { id: null });
  }

  /** Add an area, or replace the one with the same id. */
  setArea(area: FireArea, opts: ChangeOptions = {}): void {
    const problems = validateFireScene({ id: 'setArea', areas: [area] });
    if (problems.length) throw new Error(problems.join('; '));
    const i = this.areas.findIndex((a) => a.id === area.id);
    if (i >= 0) this.areas[i] = structuredClone(area);
    else this.areas.push(structuredClone(area));
    this.apply(opts, new Set([area.id]));
    this.emit('fire:area', { id: area.id, state: area.state });
  }

  /** Change an area's state (and optionally its intensity). */
  setState(id: string, state: FireState, opts: ChangeOptions & { intensity?: number } = {}): void {
    const a = this.area(id);
    if (!a) throw new Error(`No fire area "${id}"`);
    a.state = state;
    if (opts.intensity !== undefined) a.intensity = opts.intensity;
    this.apply(opts, new Set([id]));
    this.emit('fire:area', { id, state });
  }

  removeArea(id: string, opts: ChangeOptions = {}): void {
    const n = this.areas.length;
    this.areas = this.areas.filter((a) => a.id !== id);
    if (this.areas.length === n) return;
    this.apply(opts, new Set());
    this.emit('fire:area', { id, state: null });
  }

  /** A small fire the player can put out. Returns its id. */
  addSpotFire(x: number, z: number, opts: { id?: string; radius?: number; intensity?: number; transition?: number; resistance?: number } = {}): string {
    const id = opts.id ?? `spot-${++spotCounter}`;
    this.setArea(
      {
        id,
        shape: { kind: 'circle', center: [x, z], radius: opts.radius ?? 2.5 },
        state: 'burning',
        intensity: opts.intensity ?? 0.6,
        extinguishable: true,
        resistance: opts.resistance ?? 1,
        edge: Math.min(this.o.field.edgeNoise, (opts.radius ?? 2.5) * 0.6),
        fringe: (opts.radius ?? 2.5) * 1.5,
        smoke: 0.25,
      },
      { transition: opts.transition ?? 1.5 },
    );
    this.emit('fire:spot', { id, x, z });
    return id;
  }

  setColumn(c: SmokeColumn): void {
    const i = this.columnList.findIndex((q) => q.id === c.id);
    if (i >= 0) this.columnList[i] = { ...c };
    else this.columnList.push({ ...c });
    this.version++;
  }

  removeColumn(id: string): void {
    this.columnList = this.columnList.filter((c) => c.id !== id);
    this.version++;
  }

  setWind(direction: number, speed: number): void {
    this.wind = { direction, speed };
  }

  setHaze(amount: number): void {
    this.haze = Math.max(0, Math.min(1, amount));
  }

  /**
   * Put fire out around (x, z) on the loaded map. `amount` is how much one
   * call takes away (1 puts out an unresisting cell at the centre); a tool
   * calls this every step with amount × dt. Areas that go out become
   * `burned` and send `fire:out`.
   */
  extinguish(x: number, z: number, radius: number, amount: number): SuppressResult {
    return this.afterSuppress(x, z, this.near.extinguish(x, z, radius, amount));
  }

  /**
   * Put a whole extinguishable area out at once (a scripted beat, a crew
   * finishing it). Areas that are not extinguishable are left burning.
   */
  putOut(id: string): SuppressResult {
    const a = this.area(id);
    const [x, z] = a ? shapeCentroid(a.shape) : [0, 0];
    return this.afterSuppress(x, z, this.near.extinguishArea(id));
  }

  private afterSuppress(x: number, z: number, r: SuppressResult): SuppressResult {
    if (r.affected || r.blocked) this.emit('fire:suppressed', { x, z, affected: r.affected, blocked: r.blocked, cellsOut: r.cellsOut });
    for (const id of r.areasOut) {
      const a = this.area(id);
      if (a) {
        a.state = 'burned';
        // The near grid already shows it out; the coarse grid follows.
        this.far.setAreas(this.areas, { transition: 2 });
        this.version++;
      }
      this.emit('fire:out', { id });
    }
    return r;
  }

  /** The extinguishable area still burning nearest (x, z), within `maxDistance` of its outline, or null. */
  nearestSuppressible(x: number, z: number, maxDistance: number): string | null {
    let best: string | null = null;
    let bestD = maxDistance;
    for (const a of this.areaList) {
      if (!a.extinguishable || this.near.isOut(a.id) || (a.state !== 'burning' && a.state !== 'smouldering')) continue;
      const d = Math.max(0, shapeDistance(a.shape, x, z));
      if (d <= bestD) {
        bestD = d;
        best = a.id;
      }
    }
    return best;
  }

  /** There is fire at (x, z) that the player could put out. */
  canSuppress(x: number, z: number): boolean {
    return this.near.canSuppress(x, z);
  }

  heatAt(x: number, z: number): number {
    return this.near.index(x, z) >= 0 ? this.near.heatAt(x, z) : this.far.heatAt(x, z);
  }

  burnAt(x: number, z: number): number {
    return this.near.index(x, z) >= 0 ? this.near.burnAt(x, z) : this.far.burnAt(x, z);
  }

  nearestFire(x: number, z: number, maxDistance: number): FireHit | null {
    return this.near.nearestFire(x, z, maxDistance);
  }

  /** Whether an area reaches the loaded map's fine grid. */
  isNear(a: FireArea): boolean {
    return boundsOverlap(shapeBounds(a.shape), this.near.bounds);
  }

  /** Whether an area lies wholly inside the fine grid. */
  isWhollyNear(a: FireArea): boolean {
    const b = shapeBounds(a.shape);
    const n = this.near.bounds;
    return b.minX >= n.minX && b.maxX <= n.maxX && b.minZ >= n.minZ && b.maxZ <= n.maxZ;
  }

  /** Advance transitions; true if either grid changed. */
  update(dt: number): boolean {
    const a = this.near.update(dt);
    const b = this.far.update(dt);
    return a || b;
  }

  private apply(opts: ChangeOptions, changed: Set<string>, reset = false): void {
    const transition = opts.transition ?? this.o.defaultTransition;
    this.near.setAreas(this.areas, { transition, changed, reset });
    this.far.setAreas(this.areas, { transition, changed, reset });
    this.version++;
  }
}
