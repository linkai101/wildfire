/**
 * A cheaper mid-distance version of a kit tree, made from its own geometry:
 *  - bark: the largest connected pieces (trunk, main limbs) up to a triangle
 *    budget; twigs are hidden by leaves at that distance anyway
 *  - leaves: a subset of the leaf cards, each enlarged about its own centre
 *    so the canopy keeps its mass and silhouette
 * Attributes (colour, wind weight) are copied as they are at call time, so
 * run prepareKitModel first.
 */
import { BufferAttribute, BufferGeometry } from 'three';
import type { KitModel } from './KitLibrary';

export interface ReducedPart {
  geometry: BufferGeometry;
  /** Kit material name, as on the source part. */
  material: string;
}

export interface ReduceOptions {
  /** Fraction of bark triangles to keep (largest pieces first). */
  barkKeep: number;
  /** Fraction of leaf cards to keep. */
  leafKeep: number;
  /** Scale applied to each kept leaf card about its centre. */
  leafGrow: number;
}

const ATTRS = ['position', 'normal', 'uv', 'color', 'aSway'];

/** Connected components of an indexed mesh: component id per triangle. */
export function triangleComponents(index: ArrayLike<number>, vertexCount: number): { tri: Int32Array; count: number } {
  const parent = new Int32Array(vertexCount);
  for (let i = 0; i < vertexCount; i++) parent[i] = i;
  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  for (let i = 0; i < index.length; i += 3) {
    const a = find(index[i]);
    parent[find(index[i + 1])] = a;
    parent[find(index[i + 2])] = a;
  }
  const ids = new Map<number, number>();
  const tri = new Int32Array(index.length / 3);
  for (let t = 0; t < tri.length; t++) {
    const r = find(index[t * 3]);
    let id = ids.get(r);
    if (id === undefined) ids.set(r, (id = ids.size));
    tri[t] = id;
  }
  return { tri, count: ids.size };
}

/** Triangle-level filter: copy kept triangles (and their vertices) into a new geometry. */
function subset(src: BufferGeometry, keepTri: (t: number) => boolean, grow?: { comp: Int32Array; centres: Float32Array; scale: number }): BufferGeometry {
  const index = src.index!.array;
  const remap = new Map<number, number>();
  const order: number[] = [];
  const outIndex: number[] = [];
  /** Card (component) of each output vertex, when growing cards. */
  const vertexComp: number[] = [];
  for (let t = 0; t < index.length / 3; t++) {
    if (!keepTri(t)) continue;
    for (let k = 0; k < 3; k++) {
      const v = index[t * 3 + k];
      let n = remap.get(v);
      if (n === undefined) {
        remap.set(v, (n = order.length));
        order.push(v);
        if (grow) vertexComp.push(grow.comp[t]);
      }
      outIndex.push(n);
    }
  }
  const geo = new BufferGeometry();
  for (const name of ATTRS) {
    const a = src.getAttribute(name) as BufferAttribute | undefined;
    if (!a) continue;
    const size = a.itemSize;
    const arr = new Float32Array(order.length * size);
    order.forEach((v, i) => {
      for (let c = 0; c < size; c++) arr[i * size + c] = (a.array as Float32Array)[v * size + c];
    });
    geo.setAttribute(name, new BufferAttribute(arr, size));
  }
  if (grow) {
    const pos = geo.getAttribute('position').array as Float32Array;
    for (let i = 0; i < order.length; i++) {
      const c = vertexComp[i] * 3;
      for (let k = 0; k < 3; k++) pos[i * 3 + k] = grow.centres[c + k] + (pos[i * 3 + k] - grow.centres[c + k]) * grow.scale;
    }
  }
  geo.setIndex(outIndex);
  geo.computeBoundingSphere();
  return geo;
}

export function reduceKitModel(model: KitModel, o: ReduceOptions): ReducedPart[] {
  const out: ReducedPart[] = [];
  for (const part of model.parts) {
    const src = part.geometry;
    if (!src.index) {
      out.push({ geometry: src, material: part.material });
      continue;
    }
    const index = src.index.array;
    const nTri = index.length / 3;
    const { tri, count } = triangleComponents(index, src.getAttribute('position').count);
    if (part.material.startsWith('Bark')) {
      // Largest pieces first until the budget is used; always keep the biggest.
      const size = new Int32Array(count);
      for (let t = 0; t < nTri; t++) size[tri[t]]++;
      const bySize = Array.from({ length: count }, (_, i) => i).sort((a, b) => size[b] - size[a]);
      const keep = new Uint8Array(count);
      let used = 0;
      for (const c of bySize) {
        if (used > 0 && used + size[c] > nTri * o.barkKeep) continue;
        keep[c] = 1;
        used += size[c];
      }
      out.push({ geometry: subset(src, (t) => keep[tri[t]] === 1), material: part.material });
    } else {
      // Every n-th card, enlarged about its centre.
      const step = Math.max(1, Math.round(1 / Math.max(o.leafKeep, 1e-3)));
      const pos = src.getAttribute('position');
      const centres = new Float32Array(count * 3);
      const n = new Int32Array(count);
      for (let t = 0; t < nTri; t++) {
        const c = tri[t];
        for (let k = 0; k < 3; k++) {
          const v = index[t * 3 + k];
          centres[c * 3] += pos.getX(v);
          centres[c * 3 + 1] += pos.getY(v);
          centres[c * 3 + 2] += pos.getZ(v);
          n[c]++;
        }
      }
      for (let c = 0; c < count; c++) for (let k = 0; k < 3; k++) centres[c * 3 + k] /= Math.max(1, n[c]);
      out.push({ geometry: subset(src, (t) => tri[t] % step === 0, { comp: tri, centres, scale: o.leafGrow }), material: part.material });
    }
  }
  return out;
}
