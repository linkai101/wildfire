import { describe, expect, it } from 'vitest';
import type { WorldFields } from '../src/world/fields';
import { terrainGridArrays } from '../src/world/terrainGrid';

// Just what the grid builder reads: heights and a ground color.
const fields = {
  sampler: { height: (x: number, z: number) => Math.sin(x * 0.05) * 4 + z * 0.1 },
  groundColor: (_x: number, _z: number, h: number, _ny: number, out: number[]) => {
    out[0] = h;
    out[1] = 0.5;
    out[2] = 0.25;
  },
  paintCanopy: (_x: number, _z: number, out: number[], t: number) => {
    out[1] = t;
  },
} as unknown as WorldFields;

describe('terrainGridArrays', () => {
  it('samples the height at every vertex and adds a skirt ring', () => {
    const g = terrainGridArrays(fields, { x0: 0, z0: 0, cellsX: 4, cellsZ: 3, res: 2, skirt: 3 });
    const verts = 5 * 4;
    const ring = 2 * (5 + 4) - 4;
    expect(g.pos.length).toBe((verts + ring) * 3);
    expect(g.surfaceCount).toBe(4 * 3 * 6);
    expect(g.index.length).toBe(g.surfaceCount + ring * 12);
    for (let k = 0; k < verts; k++) {
      expect(g.pos[k * 3 + 1]).toBeCloseTo(fields.sampler.height(g.pos[k * 3], g.pos[k * 3 + 2]), 5);
    }
    // Skirt vertices hang `skirt` below their edge vertex.
    expect(g.pos[verts * 3 + 1]).toBeCloseTo(g.pos[1] - 3, 5);
  });

  it('gives neighboring chunks the same normals along their shared edge', () => {
    const a = terrainGridArrays(fields, { x0: 0, z0: 0, cellsX: 4, cellsZ: 4, res: 2, skirt: 0 });
    const b = terrainGridArrays(fields, { x0: 8, z0: 0, cellsX: 4, cellsZ: 4, res: 2, skirt: 0 });
    for (let j = 0; j < 5; j++) {
      const ka = j * 5 + 4;
      const kb = j * 5;
      for (let c = 0; c < 3; c++) expect(a.nor[ka * 3 + c]).toBeCloseTo(b.nor[kb * 3 + c], 6);
    }
  });

  it('leaves out cells in the hole and paints canopy where asked', () => {
    const g = terrainGridArrays(fields, {
      x0: 0, z0: 0, cellsX: 4, cellsZ: 4, res: 10, skirt: 0,
      hole: { minX: 10, maxX: 30, minZ: 10, maxZ: 30 }, canopy: 0.75,
    });
    expect(g.surfaceCount).toBe((16 - 4) * 6);
    expect(g.col[1]).toBe(0.75);
  });

  it('stitches the hole edge down to the finer spacing', () => {
    const spec = { x0: 0, z0: 0, cellsX: 4, cellsZ: 4, res: 10, skirt: 0, hole: { minX: 10, maxX: 30, minZ: 10, maxZ: 30 } };
    const plain = terrainGridArrays(fields, spec);
    const stitched = terrainGridArrays(fields, { ...spec, stitch: 2 });
    // 8 coarse edges around a 2x2 hole, 4 new vertices on each.
    expect(stitched.pos.length / 3 - plain.pos.length / 3).toBe(8 * 4);
  });
});
