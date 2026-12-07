/**
 * Shared kit-model rendering setup:
 *  - `KitStyles`: one stylised material per (style key, category, distance
 *    band), tinted from config.kit.materials and kept in sync with it
 *  - `prepareKitModel`: writes AO floor and wind weights into a model's
 *    shared geometry from config (run once per world build)
 */
import type { BufferAttribute } from 'three';
import { config } from '../../config';
import { createStylisedMaterial, type BurnMode, type StylisedMaterialHandle } from '../../art/StylisedMaterial';
import { kitCutouts, type KitCategory } from './manifest';
import type { KitLibrary, KitModel } from './KitLibrary';

/** Visible distance band: near (null = from the camera), far, dithered fade width. */
export type Band = () => { near: number | null; far: number; fade: number };

interface StyleEntry {
  handle: StylisedMaterialHandle;
  style: string;
  cat: KitCategory;
  band: Band;
  /** Texture is a cut-out shape (alpha-tested), not an opaque painted surface. */
  cutout: boolean;
}

/** Wind weight follows height^exponent: stiff trunks, loose tips. */
const SWAY_EXPONENT = { bark: 2.5, foliage: 1.4 };

export class KitStyles {
  private entries = new Map<string, StyleEntry>();

  constructor(private lib: KitLibrary) {}

  /** Material for a style key. `kitMaterial` (pre-alias) finds the texture. */
  get(style: string, kitMaterial: string, cat: KitCategory, bandKey: string, band: Band): StylisedMaterialHandle {
    const key = `${style}|${cat}|${bandKey}`;
    const found = this.entries.get(key);
    if (found) return found.handle;
    const k = config.kit;
    const map = this.lib.textures.get(kitMaterial);
    const cutout = !!map && kitCutouts.has(kitMaterial);
    const b = band();
    const handle = createStylisedMaterial({
      wind: (k.sway[cat] ?? 0) > 0,
      flatten: cat === 'tree' || cat === 'bush',
      doubleSided: cat !== 'rock',
      noFlip: cutout || style === 'Grass',
      map,
      alphaTest: cutout ? k.alphaTest : 0,
      lod: { near: b.near, far: b.far, fade: b.fade },
      burn: burnModeOf(cat, kitMaterial),
    });
    const e = { handle, style, cat, band, cutout };
    this.entries.set(key, e);
    apply(e);
    return handle;
  }

  /** Re-read tints, texture colour, alpha and bands from config. */
  sync(): void {
    this.entries.forEach(apply);
  }

  dispose(): void {
    this.entries.forEach((e) => {
      e.handle.material.dispose();
      e.handle.depth.dispose();
    });
    this.entries.clear();
  }
}

/** How fire marks a kit material: bark chars, tree and bush leaves drop, small plants burn away, rocks soot over. */
function burnModeOf(cat: KitCategory, kitMaterial: string): BurnMode {
  if (cat === 'rock') return 'surface';
  if (kitMaterial.startsWith('Bark')) return 'wood';
  if (cat === 'tree') return 'foliage';
  return 'plant';
}

function apply(e: StyleEntry): void {
  const k = config.kit;
  const m = k.materials[e.style] ?? { tint: '#FFFFFF', mapColor: 1 };
  e.handle.material.color.set(m.tint);
  e.handle.mapColor.value = m.mapColor;
  e.handle.mapMipBoost.value = k.mipAlphaBoost;
  e.handle.windScale.value = k.sway[e.cat] ?? 0;
  const b = e.band();
  e.handle.lod.set(b.near ?? -1, b.far, b.fade, 0);
  if (e.cutout) {
    e.handle.material.alphaTest = k.alphaTest;
    e.handle.depth.alphaTest = k.alphaTest;
  }
}

/**
 * AO floor and wind weights, written into the model's shared geometry. The
 * weights are shape only (0 base .. 1 tips); the strength per category is
 * the material's wind scale (config.kit.sway, live).
 */
export function prepareKitModel(model: KitModel, _cat: KitCategory): void {
  const k = config.kit;
  for (const part of model.parts) {
    const col = part.geometry.getAttribute('color') as BufferAttribute;
    const arr = col.array as Float32Array;
    for (let i = 0; i < arr.length; i++) arr[i] = k.aoFloor + (1 - k.aoFloor) * part.ao[i];
    col.needsUpdate = true;
    const sw = part.geometry.getAttribute('aSway') as BufferAttribute;
    const swArr = sw.array as Float32Array;
    const exp = part.material.startsWith('Bark') ? SWAY_EXPONENT.bark : SWAY_EXPONENT.foliage;
    for (let i = 0; i < swArr.length; i++) swArr[i] = part.profile[i] ** exp;
    sw.needsUpdate = true;
  }
}
