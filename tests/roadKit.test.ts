import { describe, expect, it } from 'vitest';
import { extractProfile, knotsFor, remap, tagFaces, tileSegments, type KitMesh } from '../src/world/roadKit';

/** A tiny straight tile, 12 m along z: an asphalt deck (x ±4, y 0.2), and on +x a curb and a walk. */
function tile(): KitMesh {
  const pos: number[] = [], uv: number[] = [], nrm: number[] = [];
  const quad = (p: number[][], u: number[][], n: number[]) => {
    for (const k of [0, 1, 2, 0, 2, 3]) {
      pos.push(...p[k]);
      uv.push(...u[k]);
      nrm.push(...n);
    }
  };
  // Deck: u 0.2..0.8 across, v 0.6 at z = -6 to 0.0 at z = +6.
  quad([[-4, 0.2, -6], [4, 0.2, -6], [4, 0.2, 6], [-4, 0.2, 6]], [[0.2, 0.6], [0.8, 0.6], [0.8, 0], [0.2, 0]], [0, 1, 0]);
  // Curb face at x = 4, facing -x, the curb's top (4..4.3, y 0.45), and the walk (4.3..6, y 0.4).
  quad([[4, 0.2, -6], [4, 0.45, -6], [4, 0.45, 6], [4, 0.2, 6]], [[0.81, 0.6], [0.82, 0.6], [0.82, 0], [0.81, 0]], [-1, 0, 0]);
  quad([[4, 0.45, -6], [4.3, 0.45, -6], [4.3, 0.45, 6], [4, 0.45, 6]], [[0.83, 0.6], [0.85, 0.6], [0.85, 0], [0.83, 0]], [0, 1, 0]);
  quad([[4.3, 0.4, -6], [6, 0.4, -6], [6, 0.4, 6], [4.3, 0.4, 6]], [[0.86, 0.6], [0.94, 0.6], [0.94, 0], [0.86, 0]], [0, 1, 0]);
  // A bottom face (dropped) and an end face at z = +6.
  quad([[-4, 0, -6], [4, 0, -6], [4, 0, 6], [-4, 0, 6]], [[0, 0.7], [0.1, 0.7], [0.1, 0.9], [0, 0.9]], [0, -1, 0]);
  quad([[4, 0, 6], [6, 0, 6], [6, 0.4, 6], [4, 0.4, 6]], [[0.5, 0.7], [0.6, 0.7], [0.6, 0.8], [0.5, 0.8]], [0, 0, 1]);
  return { pos, uv, nrm };
}

describe('road kit', () => {
  it("recovers a straight tile's cross-section", () => {
    const p = extractProfile(tile());
    expect(p.faces).toHaveLength(4);
    expect(p.capEnd).toHaveLength(2);
    expect(p.capStart).toHaveLength(0);
    expect(p.length).toBe(12);
    expect(p.deck).toBeCloseTo(0.2);
    expect(p.knots.asphalt).toBe(4);
    expect(p.knots.curb).toBe(4.3);
    expect(p.knots.outer).toBe(6);
    const deck = p.faces.find((f) => f.n[1] > 0.5 && f.a[1] < 0.3)!;
    expect(deck.v0).toBeCloseTo(0.6);
    expect(deck.v1).toBeCloseTo(0);
    expect(p.concreteU).toEqual([0.86, 0.94]);
    expect(p.plainU[0]).toBeGreaterThan(0.2);
    expect(p.plainU[1]).toBeLessThan(0.5);
  });

  it('moves asphalt, curb and walk into a road of other widths', () => {
    const from = { asphalt: 4.9, curb: 5.25, outer: 6 };
    const to = knotsFor(3.25, 1.6, from);
    expect(to.asphalt).toBe(3.25);
    expect(to.outer).toBeCloseTo(4.85);
    expect(remap(4.9, from, to)).toBeCloseTo(3.25);
    expect(remap(-6, from, to)).toBeCloseTo(-4.85);
    expect(remap(5.25, from, to)).toBeCloseTo(to.curb);
    expect(remap(2.45, from, to)).toBeCloseTo(1.625);
    // No sidewalk: curb and walk fold onto the asphalt edge.
    const bare = knotsFor(3.75, 0, from);
    expect(remap(6, from, bare)).toBeCloseTo(3.75);
  });

  it('cuts a stretch into segments at samples and tile boundaries', () => {
    const segs = tileSegments([0, 5, 10, 15, 20], 2, 19, 8);
    expect(segs[0]).toMatchObject({ a: 2, b: 5 });
    expect(segs.map((s) => s.b)).toEqual([5, 8, 10, 15, 16, 19]);
    // A boundary ends one tile (f = 1) and starts the next (f = 0).
    expect(segs[1].fb).toBeCloseTo(1);
    expect(segs[2].fa).toBeCloseTo(0);
    for (const s of segs) {
      expect(s.fa).toBeGreaterThanOrEqual(0);
      expect(s.fb).toBeLessThanOrEqual(1);
    }
  });

  it('cuts the deck into edge, lane and centre strips, and tags the curb and walk', () => {
    const p = extractProfile(tile());
    const faces = tagFaces(p, 0.5, 0.3);
    const roles = (r: string) => faces.filter((f) => f.role === r);
    expect(roles('edge')).toHaveLength(2);
    expect(roles('centre')).toHaveLength(2);
    expect(roles('lane')).toHaveLength(2);
    expect(roles('walk')).toHaveLength(3);
    // The strips tile the deck, u following x (u 0.2 at x = -4 to 0.8 at x = 4).
    const deck = faces.filter((f) => f.role !== 'walk').sort((a, b) => a.a[0] - b.a[0]);
    expect(deck[0].a[0]).toBe(-4);
    expect(deck[deck.length - 1].b[0]).toBe(4);
    for (let i = 1; i < deck.length; i++) expect(deck[i].a[0]).toBeCloseTo(deck[i - 1].b[0]);
    const right = roles('edge').find((f) => f.side > 0)!;
    expect(right.ua).toBeCloseTo(0.2 + (0.6 * 7.5) / 8);
    expect(right.ub).toBeCloseTo(0.8);
    // Its plain u is mid-lane, clear of both lines.
    expect(right.plainU).toBeCloseTo(0.2 + (0.6 * 6) / 8);
    for (const f of roles('walk')) expect(f.side).toBe(1);
  });
});
