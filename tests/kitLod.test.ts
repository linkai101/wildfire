import { describe, expect, it } from 'vitest';
import { BufferAttribute, BufferGeometry } from 'three';
import { reduceKitModel, triangleComponents } from '../src/world/kit/kitLod';
import type { KitModel } from '../src/world/kit/KitLibrary';

/** n separate quads (2 triangles each) side by side along X, `size` wide. */
function quads(n: number, size = 1): BufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i < n; i++) {
    const x = i * 3;
    const b = i * 4;
    pos.push(x, 0, 0, x + size, 0, 0, x + size, size, 0, x, size, 0);
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setIndex(idx);
  return g;
}

describe('kit LOD reduction', () => {
  it('finds connected pieces', () => {
    const g = quads(3);
    const { tri, count } = triangleComponents(g.index!.array, 12);
    expect(count).toBe(3);
    expect([...tri]).toEqual([0, 0, 1, 1, 2, 2]);
  });

  it('keeps the largest bark pieces and a grown subset of leaf cards', () => {
    // Bark: five quads; an extra triangle joins the first two into one 5-triangle piece.
    const bark = quads(5);
    const ix = bark.index!.array as Uint16Array | Uint32Array;
    const joined = Array.from(ix);
    joined.push(1, 4, 5);
    bark.setIndex(joined);
    const leaves = quads(8);
    const model = {
      name: 't',
      height: 1,
      trunkRadius: 0,
      trunkCenter: [0, 0],
      parts: [
        { geometry: bark, material: 'Bark_X', ao: new Float32Array(0), profile: new Float32Array(0) },
        { geometry: leaves, material: 'Leaves_X', ao: new Float32Array(0), profile: new Float32Array(0) },
      ],
    } as unknown as KitModel;
    const [b, l] = reduceKitModel(model, { barkKeep: 0.4, leafKeep: 0.5, leafGrow: 2 });
    // Bark: 11 triangles; the joined piece (5) fits the 40% budget, nothing else does.
    expect(b.geometry.index!.count / 3).toBe(5);
    // Leaves: every second card, each twice as wide about its centre.
    expect(l.geometry.index!.count / 3).toBe(8);
    const p = l.geometry.getAttribute('position');
    let minX = Infinity, maxX = -Infinity;
    for (let i = 0; i < 4; i++) {
      minX = Math.min(minX, p.getX(i));
      maxX = Math.max(maxX, p.getX(i));
    }
    expect(maxX - minX).toBeCloseTo(2);
  });
});
