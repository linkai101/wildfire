/**
 * Loads the imported kit models (public/models/kit/) once at boot. Each model
 * becomes one geometry per kit material, in model space (Y-up, metres, origin
 * at the base), with:
 *  - `color`: the kit's baked AO (bark, grass gradients), remapped on each
 *    world build from the pristine copy in `ao`
 *  - `aSway`: wind weight, rewritten on each world build from `profile`
 *    (0 at the base, 1 at the top of the model)
 * Cut-out textures are loaded by kit material name (manifest.kitTextures).
 */
import { BufferAttribute, BufferGeometry, LinearMipmapLinearFilter, Mesh, SRGBColorSpace, type Texture, TextureLoader } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { kitModels, kitTextures } from './manifest';

export interface KitPart {
  geometry: BufferGeometry;
  /** The kit's material name (before any manifest alias). */
  material: string;
  /** Pristine per-vertex AO (RGB). */
  ao: Float32Array;
  /** Per-vertex height fraction, 0 at the base and 1 at the top. */
  profile: Float32Array;
}

export interface KitModel {
  name: string;
  parts: KitPart[];
  height: number;
  /** Trunk radius at chest height and its centre (model space); 0 if no bark. */
  trunkRadius: number;
  trunkCenter: [number, number];
}

/** Trunk is measured in this height band (m, model space). */
const TRUNK_BAND: [number, number] = [0.6, 1.4];

export class KitLibrary {
  readonly models = new Map<string, KitModel>();
  /** Cut-out textures keyed by kit material name. */
  readonly textures = new Map<string, Texture>();

  /** Load every manifest model; a missing file is logged and skipped. */
  static async load(base = `${import.meta.env.BASE_URL}models/kit/`): Promise<KitLibrary> {
    const lib = new KitLibrary();
    const gltf = new GLTFLoader();
    const tex = new TextureLoader();
    const files = new Map<string, Promise<Texture | null>>();
    for (const [material, file] of Object.entries(kitTextures)) {
      if (!files.has(file)) {
        files.set(
          file,
          tex.loadAsync(`${base}textures/${file}.png`).then(
            (t) => {
              t.colorSpace = SRGBColorSpace;
              t.flipY = false; // glTF UV convention
              t.minFilter = LinearMipmapLinearFilter;
              t.anisotropy = 4;
              return t;
            },
            (e) => {
              console.warn(`Kit texture ${file} failed to load`, e);
              return null;
            },
          ),
        );
      }
      const t = await files.get(file)!;
      if (t) lib.textures.set(material, t);
    }
    await Promise.all(
      Object.keys(kitModels).map(async (name) => {
        try {
          const g = await gltf.loadAsync(`${base}${name}.gltf`);
          lib.models.set(name, buildModel(name, g.scene));
        } catch (e) {
          console.warn(`Kit model ${name} failed to load`, e);
        }
      }),
    );
    return lib;
  }

  static empty(): KitLibrary {
    return new KitLibrary();
  }
}

function buildModel(name: string, scene: import('three').Object3D): KitModel {
  scene.updateMatrixWorld(true);
  const parts: KitPart[] = [];
  scene.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const src = o.geometry as BufferGeometry;
    const geo = new BufferGeometry();
    geo.setAttribute('position', src.getAttribute('position').clone());
    if (src.getAttribute('normal')) geo.setAttribute('normal', src.getAttribute('normal').clone());
    if (src.getAttribute('uv')) geo.setAttribute('uv', src.getAttribute('uv').clone());
    if (src.index) geo.setIndex(src.index.clone());
    geo.applyMatrix4(o.matrixWorld);
    const n = geo.getAttribute('position').count;
    const ao = new Float32Array(n * 3).fill(1);
    const col = src.getAttribute('color');
    if (col) for (let i = 0; i < n; i++) ao.set([col.getX(i), col.getY(i), col.getZ(i)], i * 3);
    geo.setAttribute('color', new BufferAttribute(ao.slice(), 3));
    geo.setAttribute('aSway', new BufferAttribute(new Float32Array(n), 1));
    const mat = Array.isArray(o.material) ? o.material[0] : o.material;
    parts.push({ geometry: geo, material: mat?.name ?? 'default', ao, profile: new Float32Array(n) });
  });

  let top = 0;
  for (const p of parts) {
    const pos = p.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) top = Math.max(top, pos.getY(i));
  }
  const height = Math.max(top, 1e-3);
  for (const p of parts) {
    const pos = p.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) p.profile[i] = Math.max(0, pos.getY(i)) / height;
    p.geometry.computeBoundingSphere();
  }
  const [trunkRadius, trunkCenter] = measureTrunk(parts);
  return { name, parts, height, trunkRadius, trunkCenter };
}

/** Trunk radius at chest height: 80th-percentile distance of bark vertices from their centroid. */
function measureTrunk(parts: KitPart[]): [number, [number, number]] {
  const xs: number[] = [];
  const zs: number[] = [];
  for (const p of parts) {
    if (!p.material.startsWith('Bark')) continue;
    const pos = p.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      if (y < TRUNK_BAND[0] || y > TRUNK_BAND[1]) continue;
      xs.push(pos.getX(i));
      zs.push(pos.getZ(i));
    }
  }
  if (xs.length === 0) return [0, [0, 0]];
  const cx = xs.reduce((a, b) => a + b, 0) / xs.length;
  const cz = zs.reduce((a, b) => a + b, 0) / zs.length;
  const d = xs.map((x, i) => Math.hypot(x - cx, zs[i] - cz)).sort((a, b) => a - b);
  return [d[Math.floor(d.length * 0.8)], [cx, cz]];
}
