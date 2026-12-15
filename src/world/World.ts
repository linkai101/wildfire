/**
 * Builds the environment from the whole world (worldDoc.worldLevel): terrain,
 * lake, ridgelines, vegetation, grass, roads, props and kit dressing.
 * `rebuild()` tears it down and builds again (palette or terrain edits in the
 * tuning panel).
 *
 * Every area's square is detailed (worldDef.WorldSite), and what is near the
 * camera is drawn in detail (LODs). The player is held inside the barrier,
 * the walkable world, unless an activity sets other bounds (`setBounds`).
 */
import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, DataTexture, Group, LinearFilter, Matrix4, Mesh, MeshBasicMaterial, Quaternion, SphereGeometry, Sprite, SpriteMaterial, Vector3, type Scene, type Texture, type WebGLRenderer } from 'three';
import { config } from '../config';
import { biomes, type BiomeName } from '../art/palette';
import { createStylisedMaterial, type StylisedMaterialHandle } from '../art/StylisedMaterial';
import { artUniforms, LOCAL_LIGHTS } from '../art/uniforms';
import { HeightSampler } from './HeightSampler';
import { WorldFields } from './fields';
import type { Vec2 } from './levelTypes';
import { growRect } from './levelTypes';
import { polygonDistance } from './playArea';
import type { WorldSite } from './worldDef';
import { areaOf, type WorldLevel } from './worldDoc';
import { Roads } from './Roads';
import { roadKit } from './RoadKitAssets';
import { Terrain } from './Terrain';
import type { TerrainRequest, TerrainResult } from './terrainWorker';
import { Water } from './Water';
import { Ridgelines } from './Ridgelines';
import { Vegetation, type Clearance } from './Vegetation';
import { Grass } from './Grass';
import { GroundCover } from './GroundCover';
import { clearCenterOf, clearRadiusOf, footingsOf, propTypes, treePropTypes } from './PropRegistry';
import type { ScatterInstance } from './scatter';
import { transformShape, type PropCollision } from '../physics/shapes';
import { resampleSpline } from './HeightSampler';
import { dressArea, dressPath, type DressingEnv, type DressingItem } from './dressing';
import { KitDressing, type PlacedKitItem } from './kit/KitDressing';
import { KitStyles } from './kit/KitStyles';
import type { KitLibrary } from './kit/KitLibrary';
import { kitPropModel } from './kit/manifest';
import { townAtlas } from './town/TownModels';
import type { ShadowRect } from './vegLod';

export interface WorldOptions {
  /** Where the world is detailed (every area's square and play area) and the barrier. */
  site: WorldSite;
}

export class World {
  sampler!: HeightSampler;
  fields!: WorldFields;
  terrain!: Terrain;
  water!: Water;
  ridges!: Ridgelines;
  vegetation!: Vegetation;
  grass!: Grass;
  groundCover!: GroundCover;
  dressing!: KitDressing;
  roads!: Roads;
  private kitStyles!: KitStyles;
  readonly root = new Group();
  private props = new Group();
  private propMat: StylisedMaterialHandle;
  /** Textured town models (signs, the trailhead's fixtures): the town atlas. Made on first use. */
  private texturedMat: StylisedMaterialHandle | null = null;
  /** See-through surfaces (window glass): PropDef.glass. */
  private glassMat: StylisedMaterialHandle;
  private terrainMat: StylisedMaterialHandle;
  /** One road material per kit texture. */
  private roadMats = new Map<Texture, StylisedMaterialHandle>();
  biomeName: BiomeName;
  /** Static collision for props, already in world space. */
  staticCollision: PropCollision[] = [];
  /** Builds near-LOD terrain off the main thread (none where workers are missing: Terrain builds them itself). */
  private terrainWorker: Worker | null = null;
  /** Bumped on every build; the worker's answers for an older one are dropped. */
  private terrainGen = 0;

  constructor(
    private scene: Scene,
    public level: WorldLevel,
    biomeOverride: string | null | undefined,
    private kit: KitLibrary,
    private renderer: WebGLRenderer,
    private opts: WorldOptions,
  ) {
    this.root.name = 'world';
    this.biomeName = (biomeOverride && biomeOverride in biomes ? biomeOverride : level.biome) as BiomeName;
    this.propMat = createStylisedMaterial({});
    this.glassMat = createStylisedMaterial({ opacity: config.buildings.lookout.glass.opacity });
    this.terrainMat = createStylisedMaterial({});
    this.scene.add(this.root);
    if (typeof Worker !== 'undefined') {
      this.terrainWorker = new Worker(new URL('./terrainWorker.ts', import.meta.url), { type: 'module' });
      this.terrainWorker.onmessage = (e: MessageEvent<TerrainResult>) => {
        if (e.data.gen === this.terrainGen) this.terrain.receive(e.data.key, e.data.arrays);
      };
      this.terrainWorker.onerror = (e) => console.error('Terrain worker failed:', e.message);
    }
    this.build();
  }

  private build(): void {
    const t0 = performance.now();
    const level = this.level;
    const biome = biomes[this.biomeName];
    const site = this.opts.site;
    const bounds = this.fields?.bounds;
    this.sampler = new HeightSampler(level, config.height, site.basin);
    this.fields = new WorldFields(this.sampler, level.zones, biome, config.vegetation, { squares: site.areas.map((a) => a.square), playAreas: site.areas.map((a) => a.playArea), walkable: site.barrier }, level.terrain.seed, bounds);

    const gen = ++this.terrainGen;
    const worker = this.terrainWorker;
    if (worker) {
      const init: TerrainRequest = {
        kind: 'init', gen, level, squares: this.fields.squares, playAreas: this.fields.playAreas, walkable: this.fields.walkable, basin: site.basin, biome: this.biomeName,
        config: { height: config.height, world: config.world, habitat: config.habitat, vegetation: config.vegetation },
      };
      worker.postMessage(init);
    }
    const near = worker ? { request: (key: string, x0: number, z0: number) => worker.postMessage({ kind: 'build', gen, key, x0, z0 } satisfies TerrainRequest) } : null;
    this.terrain = new Terrain(this.fields, this.terrainMat.material, this.terrainMat.depth, near);
    this.root.add(this.terrain.group);

    this.water = new Water(this.fields);
    if (this.water.mesh) this.root.add(this.water.mesh);

    const roadMaterial = (map: Texture) => {
      let h = this.roadMats.get(map);
      if (!h) {
        h = createStylisedMaterial({ depthPull: config.roads.depthPull, map });
        h.material.polygonOffset = true;
        this.roadMats.set(map, h);
      }
      h.material.polygonOffsetFactor = config.roads.polygonOffset;
      h.material.polygonOffsetUnits = config.roads.polygonOffset;
      h.depthPull.value = config.roads.depthPull;
      return h.material;
    };
    this.roads = new Roads(this.sampler, level.paths, roadKit(), roadMaterial, growRect(this.terrain.extent, config.world.roadReach));
    this.root.add(this.roads.group);

    this.ridges = new Ridgelines();
    this.root.add(this.ridges.group);

    // Props: buildings/rocks as meshes, trees routed to the instanced vegetation.
    this.props = new Group();
    this.props.name = 'props';
    this.staticCollision = [];
    const clearances: Clearance[] = [];
    const extraTrees: ScatterInstance[] = [];
    const chunks = new Map<string, { castShadow: boolean; parts: BufferGeometry[] }>();
    const glassParts: BufferGeometry[] = [];
    const lights: { pos: Vector3; color: string; intensity: number; radius: number; bulb: number; halo: number }[] = [];
    for (const p of level.props) {
      const [x, y, z] = p.position;
      // On a road or sidewalk, the ground is its surface.
      const ground = Math.max(this.sampler.height(x, z), this.roads.heightAt(x, z) ?? -Infinity);
      if (treePropTypes.has(p.type)) {
        extraTrees.push({ species: p.type, x, y: ground, z, rotY: p.rotationY, scale: p.scale, tint: 1, variant: Number(p.params?.variant ?? 0) });
        continue;
      }
      if (p.type === 'kit') continue; // drawn by KitDressing
      const def = propTypes[p.type];
      if (!def) {
        console.warn(`Unknown prop type "${p.type}" (${p.id})`);
        continue;
      }
      const geo = def.build(this.fields.pal, p.params ?? {});
      // y in level data is an offset above the ground at (x, z), or under the lowest footing.
      const feet = def.footings ? Math.min(...footingsOf(def, p.params ?? {}, [x, z], p.rotationY, p.scale).map(([fx, fz]) => this.sampler.height(fx, fz))) : ground;
      const pos: [number, number, number] = [x, Math.min(ground, feet) + y, z];
      const [cx, cz] = clearCenterOf(def, p.params ?? {}, [x, z], p.rotationY, p.scale);
      clearances.push({ x: cx, z: cz, r: clearRadiusOf(def, p.params ?? {}, p.scale) });
      if (def.collision) {
        const c = def.collision(geo, p.params ?? {});
        this.staticCollision.push({ surface: c.surface, shapes: c.shapes.map((s) => transformShape(s, pos, p.rotationY, p.scale)) });
      }
      geo.applyMatrix4(_m.compose(_v.set(...pos), _q.setFromAxisAngle(_up, p.rotationY), _s.setScalar(p.scale)));
      const glass = def.glass?.(p.params ?? {});
      if (glass) glassParts.push(glass.applyMatrix4(_m));
      for (const l of def.lights?.(p.params ?? {}) ?? []) lights.push({ ...l, pos: new Vector3(...l.pos).applyMatrix4(_m) });
      // One merged mesh per chunk (and shadow casting and attribute set): a town is a few draw calls.
      const k = config.town.propChunk;
      const key = `${Math.floor(x / k)},${Math.floor(z / k)},${def.castShadow},${Object.keys(geo.attributes).sort().join('+')}`;
      let bucket = chunks.get(key);
      if (!bucket) chunks.set(key, (bucket = { castShadow: def.castShadow, parts: [] }));
      bucket.parts.push(geo);
    }
    for (const [key, b] of chunks) {
      const merged = mergeFlat(b.parts);
      for (const g of b.parts) g.dispose();
      if (!merged) continue;
      const mat = this.propMaterialFor(merged);
      const mesh = new Mesh(merged, mat.material);
      mesh.customDepthMaterial = mat.depth;
      mesh.castShadow = b.castShadow;
      mesh.receiveShadow = true;
      mesh.name = `props_${key}`;
      this.props.add(mesh);
    }
    const glass = mergeFlat(glassParts);
    for (const g of glassParts) g.dispose();
    if (glass) {
      const mesh = new Mesh(glass, this.glassMat.material);
      mesh.name = 'props_glass';
      this.props.add(mesh);
    }
    this.placeLights(lights);
    this.root.add(this.props);
    // Vehicle spots stay clear of trees and dressing, whichever stage parks a vehicle there.
    for (const m of level.markers) if (m.kind === 'vehicleSpot') clearances.push({ x: m.position[0], z: m.position[2], r: config.vehicles.spotClearance });

    this.kitStyles = new KitStyles(this.kit);
    this.dressing = new KitDressing(this.kit, this.kitStyles, this.dressingItems(clearances));
    this.root.add(this.dressing.group);
    for (const c of this.dressing.collision) this.staticCollision.push(c);
    clearances.push(...this.dressing.clearances);
    for (const a of level.dressing?.areas ?? []) if (a.clearVegetation) clearances.push({ x: a.center[0], z: a.center[1], r: a.radius });

    this.vegetation = new Vegetation(this.fields, clearances, [...extraTrees, ...this.dressing.treeInstances], this.kit, this.kitStyles, this.renderer);
    this.root.add(this.vegetation.group);

    this.grass = new Grass(this.fields);
    this.root.add(this.grass.mesh);
    this.groundCover = new GroundCover(this.fields, this.kit, this.kitStyles, this.root);
    console.info(`World built in ${(performance.now() - t0).toFixed(0)} ms (${this.vegetation.instanceCount} near-LOD instances, ${this.dressing.count} kit models)`);
  }

  /** The prop material for a geometry: the town atlas for textured models (they carry UVs), else the shared vertex-coloured one. */
  /** The shared vertex-coloured prop material, for props drawn on their own (the fire finder's sights). */
  get propMaterial(): StylisedMaterialHandle {
    return this.propMat;
  }

  private propMaterialFor(g: BufferGeometry): StylisedMaterialHandle {
    const map = g.getAttribute('uv') ? townAtlas() : null;
    if (!map) return this.propMat;
    this.texturedMat ??= createStylisedMaterial({ map, alphaTest: config.town.atlasAlphaTest });
    return this.texturedMat;
  }

  /**
   * The level's local lights (PropDef.lights): into the stylised material's
   * light slots (the first LOCAL_LIGHTS; the rest are dropped with a warning),
   * each with a glowing bulb and a soft halo.
   */
  private placeLights(lights: { pos: Vector3; color: string; intensity: number; radius: number; bulb: number; halo: number }[]): void {
    if (lights.length > LOCAL_LIGHTS) console.warn(`${lights.length} local lights; only ${LOCAL_LIGHTS} are drawn`);
    const pos = artUniforms.uLocalPos.value, col = artUniforms.uLocalColor.value;
    for (let i = 0; i < LOCAL_LIGHTS; i++) {
      const l = lights[i];
      if (!l) {
        pos[i].set(0, 0, 0, 0);
        col[i].set(0, 0, 0);
        continue;
      }
      const c = new Color(l.color);
      pos[i].set(l.pos.x, l.pos.y, l.pos.z, l.radius);
      col[i].set(c.r * l.intensity, c.g * l.intensity, c.b * l.intensity);
      const bulb = new Mesh(new SphereGeometry(l.bulb, 10, 6), new MeshBasicMaterial({ color: c.clone().lerp(new Color('#FFFFFF'), 0.6), fog: false }));
      bulb.position.copy(l.pos);
      bulb.name = 'light_bulb';
      const halo = new Sprite(new SpriteMaterial({ map: haloTexture(), color: c, blending: AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.55, fog: false }));
      halo.position.copy(l.pos);
      halo.scale.setScalar(l.halo * 2);
      halo.name = 'light_halo';
      this.props.add(bulb, halo);
    }
  }

  /**
   * Kit models from level dressing (areas, trail edges) and `kit` props. Each
   * dressing keeps to its own area: within detailMargin of that area's play
   * area (two areas dress the lake's shore, each its own stretch).
   */
  private dressingItems(propClearances: Clearance[]): PlacedKitItem[] {
    const s = this.sampler;
    const nrm: [number, number, number] = [0, 1, 0];
    const areas = new Map(this.opts.site.areas.map((a) => [a.id, a]));
    const envs = new Map<string | undefined, DressingEnv>();
    const envFor = (e: object): DressingEnv => {
      const id = areaOf(e);
      let env = envs.get(id);
      if (!env) envs.set(id, (env = this.dressingEnv(areas.get(id ?? '')?.playArea ?? null, propClearances, nrm)));
      return env;
    };
    const tj = config.kit.tintJitter;
    const items: DressingItem[] = [];
    const d = this.level.dressing;
    for (const a of d?.areas ?? []) items.push(...dressArea(a, envFor(a), tj));
    for (const pd of d?.paths ?? []) {
      const env = envFor(pd);
      if (pd.path === '@lake') {
        // The shoreline, closed, oriented so positive offsets run away from the water.
        if (!s.lake) continue;
        const loop = s.lake.loop;
        const [ax, az] = loop[0];
        const [bx, bz] = loop[1];
        const len = Math.hypot(bx - ax, bz - az) || 1;
        // Left of travel is (-dz, dx); flip the loop if that side is water.
        const left = s.lake.distance(ax - ((bz - az) / len) * 2, az + ((bx - ax) / len) * 2) < 0;
        const pts = left ? [...loop].reverse() : [...loop];
        items.push(...dressPath({ ...pd, sides: pd.sides ?? 'left' }, [...pts, pts[0]], env, tj));
        continue;
      }
      const path = this.level.paths.find((p) => p.id === pd.path);
      if (!path) {
        console.warn(`Dressing ${pd.id}: unknown path "${pd.path}"`);
        continue;
      }
      items.push(...dressPath(pd, resampleSpline(path.points, config.height.pathSampleStep), env, tj));
    }
    // Hand-placed kit props: params.model is a model or set name; y offsets from the ground.
    for (const p of this.level.props) {
      if (p.type !== 'kit') continue;
      const model = kitPropModel(p);
      if (!model) {
        console.warn(`Kit prop ${p.id}: unknown model "${String(p.params?.model)}"`);
        continue;
      }
      const [x, y, z] = p.position;
      items.push({ model, x, z, rotY: p.rotationY, scale: p.scale, tint: 1, tiltX: 0, tiltZ: 0, sink: -y });
    }
    return items.map((it) => ({ ...it, y: s.height(it.x, it.z) }));
  }

  /** Where a dressing in `playArea` may put a model (anywhere in the squares, without one). */
  private dressingEnv(playArea: Vec2[] | null, propClearances: Clearance[], nrm: [number, number, number]): DressingEnv {
    const s = this.sampler;
    return {
      accept: (x, z, rules) => {
        if (!this.fields.isPlayable(x, z)) return false;
        if ((playArea ? polygonDistance(playArea, x, z) : this.fields.playDistance(x, z)) > config.world.detailMargin) return false;
        if (s.waterLevel !== null && s.height(x, z) < s.waterLevel + config.kit.waterClearance) return false;
        const hit = s.nearestPath(x, z);
        if (hit && hit.distance < hit.halfWidth + rules.pathMargin) return false;
        if (rules.pathMargin >= 0 && s.pavedEdgeDistance(x, z, config.roads.shoulderWidth) < config.roads.plantGap) return false;
        s.normal(x, z, 1, nrm);
        if (1 - nrm[1] > rules.maxSlope) return false;
        for (const c of propClearances) if ((x - c.x) ** 2 + (z - c.z) ** 2 < c.r * c.r) return false;
        return true;
      },
    };
  }

  /**
   * The top of what is drawn at (x, z): the near terrain mesh (or the smooth
   * ground, whichever is higher) and any road, path or sidewalk over it.
   */
  surfaceHeight(x: number, z: number): number {
    const g = Math.max(this.sampler.height(x, z), this.terrain.nearHeight(x, z));
    return Math.max(g, this.roads.heightAt(x, z) ?? -Infinity);
  }

  /** Hold the player in this polygon from now on (the barrier, or an activity's bounds). Call Game.setBounds, which also moves the walls. */
  setBounds(bounds: Vec2[]): void {
    this.fields.bounds = bounds;
  }

  rebuild(): void {
    this.disposeContent();
    this.build();
  }

  update(cam: Vector3, forward: Vector3, hfovRad: number, vfovRad: number, sun: ShadowRect): void {
    this.terrain.update(cam);
    this.vegetation.update(cam, forward, hfovRad, vfovRad, sun);
    this.dressing.update(cam, forward, hfovRad, vfovRad);
    this.grass.update(cam);
    this.groundCover.update(cam);
    this.ridges.follow(cam.x, cam.z);
  }

  syncConfig(): void {
    this.vegetation.syncConfig();
    this.grass.syncConfig();
    this.groundCover.syncConfig();
    this.water.syncConfig();
    this.kitStyles.sync();
    this.dressing.invalidate();
  }

  private disposeContent(): void {
    this.terrain.dispose();
    this.water.dispose();
    this.roads.dispose();
    this.ridges.dispose();
    this.vegetation.dispose();
    this.grass.dispose();
    this.groundCover.dispose();
    this.dressing.dispose();
    this.kitStyles.dispose();
    this.props.traverse((o) => {
      if (o instanceof Mesh) o.geometry.dispose();
    });
    this.root.clear();
  }
}

let _halo: DataTexture | null = null;
/** A soft round glow (white to clear), for light halos. */
function haloTexture(): DataTexture {
  if (_halo) return _halo;
  const n = 32;
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const d = Math.min(1, Math.hypot(x + 0.5 - n / 2, y + 0.5 - n / 2) / (n / 2));
    const a = Math.round(255 * (1 - d) * (1 - d));
    data.set([255, 255, 255, a], (y * n + x) * 4);
  }
  _halo = new DataTexture(data, n, n);
  _halo.magFilter = _halo.minFilter = LinearFilter;
  _halo.needsUpdate = true;
  return _halo;
}

const _v = new Vector3();
const _s = new Vector3();
const _m = new Matrix4();
const _q = new Quaternion();
const _up = new Vector3(0, 1, 0);

/** Concatenate non-indexed geometries that share the same attributes (the prop builders' output). */
function mergeFlat(parts: BufferGeometry[]): BufferGeometry | null {
  if (!parts.length) return null;
  const names = Object.keys(parts[0].attributes);
  const out = new BufferGeometry();
  for (const name of names) {
    const size = parts[0].getAttribute(name).itemSize;
    const arrays = parts.map((g) => g.getAttribute(name)?.array as Float32Array | undefined);
    if (arrays.some((a) => !a)) continue;
    const data = new Float32Array(arrays.reduce((n, a) => n + a!.length, 0));
    let o = 0;
    for (const a of arrays) {
      data.set(a!, o);
      o += a!.length;
    }
    out.setAttribute(name, new BufferAttribute(data, size));
  }
  out.computeBoundingSphere();
  return out;
}
