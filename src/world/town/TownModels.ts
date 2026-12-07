/**
 * Loads the town's models (townManifest.ts) once at boot and turns each into
 * one non-indexed, vertex-coloured geometry in metres (Y-up, its lowest point
 * at y = 0, front toward +Z), like the procedural prop builders' output, so they
 * share the stylised prop material and merge into chunked meshes.
 *
 * Village models carry baked vertex colours. KayKit and cartoon-pack models are coloured by
 * one palette texture: each vertex takes the texel under its UV (the faces sit
 * inside flat swatches), converted to linear, so no texture is drawn.
 */
import { BufferAttribute, BufferGeometry, Color, ImageLoader, Mesh, Vector3, type Material, type MeshStandardMaterial } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { config } from '../../config';
import { CARTOON_ATLAS, CARTOON_TURN, CARTOON_UNITS_PER_METRE, isCartoonPack, townModelFile, townModels } from './townManifest';

export interface TownModel {
  name: string;
  geometry: BufferGeometry;
  /** Bounding box in metres (model space). */
  min: [number, number, number];
  max: [number, number, number];
}

const library = new Map<string, TownModel>();
let loading: Promise<void> | null = null;

/** Load every manifest model (once; later calls share the first). A missing file is logged and skipped. */
export function loadTownModels(base = `${import.meta.env.BASE_URL}models/town/`): Promise<void> {
  loading ??= (async () => {
    const loader = new GLTFLoader();
    const fbx = new FBXLoader();
    const pixels = new Map<unknown, ImageData | null>();
    // The cartoon packs' FBX files embed their texture, but it decodes after the model resolves: read each atlas itself.
    const atlases = new Map<string, unknown>();
    await Promise.all(
      (Object.keys(CARTOON_ATLAS) as (keyof typeof CARTOON_ATLAS)[])
        .filter((p) => Object.values(townModels).some((d) => d.pack === p))
        .map(async (p) => atlases.set(p, await new ImageLoader().loadAsync(`${base}${CARTOON_ATLAS[p]}`).catch((e) => (console.warn(`${p} atlas failed to load`, e), null)))),
    );
    await Promise.all(
      Object.entries(townModels).map(async ([name, def]) => {
        try {
          if (isCartoonPack(def.pack)) {
            const group = await fbx.loadAsync(`${base}${townModelFile(name)}`);
            group.rotation.y = CARTOON_TURN;
            library.set(name, bake(name, group, 1 / CARTOON_UNITS_PER_METRE, pixels, atlases.get(def.pack) ?? null));
            return;
          }
          const gltf = await loader.loadAsync(`${base}${townModelFile(name)}`);
          const scale = def.pack === 'kaykit' ? config.town.kaykitScale : 1;
          library.set(name, bake(name, gltf.scene, scale, pixels));
        } catch (e) {
          console.warn(`Town model ${name} failed to load`, e);
        }
      }),
    );
  })();
  return loading;
}

/** A loaded model, or undefined (not loaded yet, or unknown). */
export function townModel(name: string): TownModel | undefined {
  return library.get(name);
}

const _v = new Vector3();
const _n = new Vector3();
const _c = new Color();

/** `atlas`: colour every vertex from this image (by UV) instead of its material's map, in plain white light. */
function bake(name: string, scene: { updateMatrixWorld(force?: boolean): void; traverse(cb: (o: unknown) => void): void }, scale: number, pixels: Map<unknown, ImageData | null>, atlas: unknown = null): TownModel {
  scene.updateMatrixWorld(true);
  const pos: number[] = [];
  const nrm: number[] = [];
  const col: number[] = [];
  scene.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const g = (o.geometry as BufferGeometry).index ? (o.geometry as BufferGeometry).toNonIndexed() : (o.geometry as BufferGeometry);
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    const uv = g.getAttribute('uv');
    const vc = g.getAttribute('color');
    const mat = (Array.isArray(o.material) ? o.material[0] : o.material) as Material & Partial<MeshStandardMaterial>;
    const img = atlas ? texels(atlas, pixels) : mat.map ? texels(mat.map.image, pixels) : null;
    const base = atlas ? new Color(1, 1, 1) : (mat.color ?? new Color(1, 1, 1));
    for (let i = 0; i < p.count; i++) {
      _v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld).multiplyScalar(scale);
      pos.push(_v.x, _v.y, _v.z);
      if (n) _n.fromBufferAttribute(n, i).transformDirection(o.matrixWorld);
      else _n.set(0, 1, 0);
      nrm.push(_n.x, _n.y, _n.z);
      if (vc) _c.setRGB(vc.getX(i), vc.getY(i), vc.getZ(i));
      else if (img && uv) {
        const x = Math.min(img.width - 1, Math.max(0, Math.floor(uv.getX(i) * img.width)));
        // glTF puts v = 0 at the image's top; FBX (the cartoon packs, read through `atlas`) at its bottom.
        const v = atlas ? 1 - uv.getY(i) : uv.getY(i);
        const y = Math.min(img.height - 1, Math.max(0, Math.floor(v * img.height)));
        const k = (y * img.width + x) * 4;
        _c.setRGB(img.data[k] / 255, img.data[k + 1] / 255, img.data[k + 2] / 255).convertSRGBToLinear();
      } else _c.setRGB(1, 1, 1);
      _c.multiply(base);
      col.push(_c.r, _c.g, _c.b);
    }
  });
  // Stand every model on y = 0: KayKit cars hang their wheels below the origin and
  // its stores start at the top of the base tile they were cut from.
  let minY = Infinity;
  for (let i = 1; i < pos.length; i += 3) minY = Math.min(minY, pos[i]);
  for (let i = 1; i < pos.length; i += 3) pos[i] -= minY;
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(nrm), 3));
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  const b = geometry.boundingBox!;
  return { name, geometry, min: [b.min.x, b.min.y, b.min.z], max: [b.max.x, b.max.y, b.max.z] };
}

/** The pixels of a texture image (drawn once into a canvas; cached per image). */
function texels(image: unknown, cache: Map<unknown, ImageData | null>): ImageData | null {
  if (cache.has(image)) return cache.get(image)!;
  let data: ImageData | null = null;
  const im = image as { width?: number; height?: number } | null;
  if (im?.width && im.height) {
    const canvas = document.createElement('canvas');
    canvas.width = im.width;
    canvas.height = im.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (ctx) {
      ctx.drawImage(image as CanvasImageSource, 0, 0);
      data = ctx.getImageData(0, 0, im.width, im.height);
    }
  }
  cache.set(image, data);
  return data;
}
