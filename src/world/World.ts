/**
 * Builds the environment from level data: terrain, lake, ridgelines,
 * vegetation, grass, roads, props and kit dressing. `rebuild()` tears it down
 * and builds again (palette or terrain edits in the tuning panel).
 *
 * One map at a time. With a world context (worldDef.ts) the ground, the
 * lake and the forest beyond the map's square come from the whole world, and
 * the other maps' buildings stand there as one merged scenery mesh (no
 * colliders, no shadows), so distant landmarks show without being built in
 * detail.
 */
import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, DataTexture, Group, LinearFilter, Matrix4, Mesh, MeshBasicMaterial, Quaternion, SphereGeometry, Sprite, SpriteMaterial, Vector3, type Scene, type Texture, type WebGLRenderer } from 'three';
import { config } from '../config';
import { biomes, type BiomeName } from '../art/palette';
import { createStylisedMaterial, type StylisedMaterialHandle } from '../art/StylisedMaterial';
import { artUniforms, LOCAL_LIGHTS } from '../art/uniforms';
import { HeightSampler } from './HeightSampler';
import { WorldFields } from './fields';
import type { Level, LevelProp, Rect } from './levelTypes';
import { growRect, playableRect } from './levelTypes';
import { playAreaOf } from './playArea';
import { mergeGround, mergeZones, type WorldContext } from './worldDef';
import { Roads } from './Roads';
import { roadKit } from './RoadKitAssets';
import { Terrain } from './Terrain';
import { Water } from './Water';
import { Ridgelines } from './Ridgelines';
import { Vegetation, type Clearance } from './Vegetation';
import { Grass } from './Grass';
import { GroundCover } from './GroundCover';
import { clearRadiusOf, footingsOf, propTypes, treePropTypes } from './PropRegistry';
import type { ScatterInstance } from './scatter';
import { transformShape, type PropCollision } from '../physics/shapes';
import { resampleSpline } from './HeightSampler';
import { dressArea, dressPath, type DressingEnv, type DressingItem } from './dressing';
import { KIT_CLEARANCE_FRACTION, KitDressing, kitFootprint, type PlacedKitItem } from './kit/KitDressing';
import { KitStyles } from './kit/KitStyles';
import type { KitLibrary } from './kit/KitLibrary';
import { kitPropModel } from './kit/manifest';
import { townAtlas } from './town/TownModels';
import type { ShadowRect } from './vegLod';

export interface WorldOptions {
  /**
   * Draw hand-placed props (level.props). The editor turns this off and draws
   * them itself so they move instantly; their scatter clearances still apply.
   */
  drawHandPlaced?: boolean;
  /** The rest of the world, when the level is one map of several. */
  context?: WorldContext | null;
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
  /** The map's square (set on build). */
  playable!: Rect;
  private kitStyles!: KitStyles;
  readonly root = new Group();
  private props = new Group();
  private scenery: Mesh | null = null;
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

  constructor(
    private scene: Scene,
    public level: Level,
    biomeOverride: string | null | undefined,
    private kit: KitLibrary,
    private renderer: WebGLRenderer,
    private opts: WorldOptions = {},
  ) {
    this.root.name = 'world';
    this.biomeName = (biomeOverride && biomeOverride in biomes ? biomeOverride : level.biome) as BiomeName;
    this.propMat = createStylisedMaterial({});
    this.glassMat = createStylisedMaterial({ opacity: config.buildings.lookout.glass.opacity });
    this.terrainMat = createStylisedMaterial({});
    this.scene.add(this.root);
    this.build();
  }

  private build(): void {
    const t0 = performance.now();
    const level = this.level;
    const biome = biomes[this.biomeName];
    const ctx = this.opts.context ?? null;
    const playable = playableRect(level);
    this.playable = playable;
    this.sampler = new HeightSampler(mergeGround(level, ctx), config.height, ctx?.basin);
    this.fields = new WorldFields(this.sampler, mergeZones(level, ctx), biome, config.vegetation, playable, level.terrain.seed, playAreaOf(level));

    this.terrain = new Terrain(this.fields, playable, this.terrainMat.material, this.terrainMat.depth);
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
    this.roads = new Roads(this.sampler, [...(ctx?.paths ?? []), ...level.paths], roadKit(), roadMaterial, growRect(Terrain.extentOf(playable), config.world.roadReach));
    this.root.add(this.roads.group);

    this.ridges = new Ridgelines();
    this.root.add(this.ridges.group);

    // Props: buildings/rocks as meshes, trees routed to the instanced vegetation.
    this.props = new Group();
    this.props.name = 'props';
    this.staticCollision = [];
    const clearances: Clearance[] = [];
    const extraTrees: ScatterInstance[] = [];
    const draw = this.opts.drawHandPlaced ?? true;
    const chunks = new Map<string, { castShadow: boolean; parts: BufferGeometry[] }>();
    const glassParts: BufferGeometry[] = [];
    const lights: { pos: Vector3; color: string; intensity: number; radius: number; bulb: number; halo: number }[] = [];
    for (const p of level.props) {
      const [x, y, z] = p.position;
      // On a road or sidewalk, the ground is its surface.
      const ground = Math.max(this.sampler.height(x, z), this.roads.heightAt(x, z) ?? -Infinity);
      if (!draw) {
        // Editor: keep the clearance, skip the mesh and colliders (kit props are cleared below).
        const def = propTypes[p.type];
        if (def) clearances.push({ x, z, r: clearRadiusOf(def, p.params ?? {}, p.scale) });
        continue;
      }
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
      clearances.push({ x, z, r: clearRadiusOf(def, p.params ?? {}, p.scale) });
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
    if (ctx) {
      this.scenery = this.buildScenery(ctx.props, clearances, extraTrees, playable);
      if (this.scenery) this.root.add(this.scenery);
      clearances.push(...ctx.clearings);
    }

    this.kitStyles = new KitStyles(this.kit);
    this.dressing = new KitDressing(this.kit, this.kitStyles, this.dressingItems(clearances));
    this.root.add(this.dressing.group);
    for (const c of this.dressing.collision) this.staticCollision.push(c);
    clearances.push(...this.dressing.clearances);
    if (!draw) clearances.push(...this.kitPropClearances());
    for (const a of level.dressing?.areas ?? []) if (a.clearVegetation) clearances.push({ x: a.center[0], z: a.center[1], r: a.radius });

    this.vegetation = new Vegetation(this.fields, playable, clearances, [...extraTrees, ...this.dressing.treeInstances], this.kit, this.kitStyles, this.renderer);
    this.root.add(this.vegetation.group);

    this.grass = new Grass(this.fields);
    this.root.add(this.grass.mesh);
    this.groundCover = new GroundCover(this.fields, this.kit, this.kitStyles, this.root);
    console.info(`World built in ${(performance.now() - t0).toFixed(0)} ms (${this.vegetation.instanceCount} near-LOD instances, ${this.dressing.count} kit models)`);
  }

  /** The prop material for a geometry: the town atlas for textured models (they carry UVs), else the shared vertex-coloured one. */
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
   * The other maps' props as one mesh (one draw call for a whole town):
   * no colliders, no shadow casting. Their footprints clear the scatter, and
   * tree props join the vegetation.
   */
  private buildScenery(props: LevelProp[], clearances: Clearance[], trees: ScatterInstance[], playable: Rect): Mesh | null {
    const parts: BufferGeometry[] = [];
    const m = new Matrix4();
    const q = new Quaternion();
    for (const p of props) {
      const [x, y, z] = p.position;
      const ground = this.sampler.height(x, z);
      if (treePropTypes.has(p.type)) {
        trees.push({ species: p.type, x, y: ground, z, rotY: p.rotationY, scale: p.scale, tint: 1, variant: Number(p.params?.variant ?? 0) });
        continue;
      }
      const def = propTypes[p.type];
      if (!def) continue;
      // Far off, the ground is a coarse mesh that sags below hilltops. Keep the true height (landmarks
      // stay on the skyline) and reach the footings down to the lowest coarse ground under them.
      let base = ground;
      let params = p.params ?? {};
      if (def.footings) {
        const feet = footingsOf(def, params, [x, z], p.rotationY, p.scale);
        base = Math.min(ground, ...feet.map(([fx, fz]) => this.sampler.height(fx, fz)));
        const coarse = Math.min(...feet.map(([fx, fz]) => Terrain.coarseHeight(this.sampler, playable, fx, fz)));
        params = { ...params, footingDepth: (base + y - coarse) / p.scale + config.world.footingMargin };
      }
      const g = def.build(this.fields.pal, params);
      g.applyMatrix4(m.compose(_v.set(x, base + y, z), q.setFromAxisAngle(_up, p.rotationY), _s.setScalar(p.scale)));
      parts.push(g);
      clearances.push({ x, z, r: clearRadiusOf(def, p.params ?? {}, p.scale) });
    }
    const merged = mergeFlat(parts);
    for (const g of parts) g.dispose();
    if (!merged) return null;
    const mesh = new Mesh(merged, this.propMat.material);
    mesh.receiveShadow = true;
    mesh.name = 'scenery';
    return mesh;
  }

  /** Kit models from level dressing (areas, trail edges) and `kit` props. */
  private dressingItems(propClearances: Clearance[]): PlacedKitItem[] {
    const s = this.sampler;
    const nrm: [number, number, number] = [0, 1, 0];
    const env: DressingEnv = {
      accept: (x, z, rules) => {
        if (!this.fields.isPlayable(x, z) || this.fields.playDistance(x, z) > config.world.detailMargin) return false;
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
    const tj = config.kit.tintJitter;
    const items: DressingItem[] = [];
    const d = this.level.dressing;
    for (const a of d?.areas ?? []) items.push(...dressArea(a, env, tj));
    for (const pd of d?.paths ?? []) {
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
    for (const p of this.opts.drawHandPlaced === false ? [] : this.level.props) {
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

  /** Scatter clearances of hand-placed kit props (the editor draws them itself). */
  private kitPropClearances(): Clearance[] {
    const out: Clearance[] = [];
    for (const p of this.level.props) {
      const model = p.type === 'kit' ? this.kit.models.get(kitPropModel(p) ?? '') : undefined;
      if (model) out.push({ x: p.position[0], z: p.position[2], r: kitFootprint(model) * p.scale * KIT_CLEARANCE_FRACTION });
    }
    return out;
  }

  /**
   * The top of what is drawn at (x, z): the near terrain mesh (or the smooth
   * ground, whichever is higher) and any road, path or sidewalk over it.
   */
  surfaceHeight(x: number, z: number): number {
    const g = Math.max(this.sampler.height(x, z), Terrain.nearHeight(this.sampler, this.playable, x, z));
    return Math.max(g, this.roads.heightAt(x, z) ?? -Infinity);
  }

  rebuild(): void {
    this.disposeContent();
    this.build();
  }

  update(cam: Vector3, forward: Vector3, hfovRad: number, vfovRad: number, sun: ShadowRect): void {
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
    this.scenery?.geometry.dispose();
    this.scenery = null;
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
