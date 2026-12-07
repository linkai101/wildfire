import { describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { cabBayEdges, cabFurniture, doorHinge, lookoutCollision, lookoutLayout, type Box } from '../src/world/props/lookoutLayout';
import { gridSurfaceHeight } from '../src/world/gridHeight';

const c = config.buildings.lookout;
const L = lookoutLayout(c);
const within = (b: Box, x: number, z: number) => x > b.min[0] && x < b.max[0] && z > b.min[2] && z < b.max[2];
const inner = c.cabHalf - c.interior.wall;
/** The square inside the doorway the door swings through. */
const swing: Box = (() => {
  const [ox, oz] = L.doorOut, d = L.doorway, w = c.door.width;
  if (ox !== 0) return { min: [ox > 0 ? inner - w : -inner, 0, d.min[2]], max: [ox > 0 ? inner : -inner + w, 0, d.max[2]] };
  return { min: [d.min[0], 0, oz > 0 ? inner - w : -inner], max: [d.max[0], 0, oz > 0 ? inner : -inner + w] };
})();
/** Distance from point p to segment ab. */
const segDist = (p: number[], a: number[], b: number[]) => {
  const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], ap = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
  const t = Math.max(0, Math.min(1, (ab[0] * ap[0] + ab[1] * ap[1] + ab[2] * ap[2]) / (ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2 || 1)));
  return Math.hypot(ap[0] - ab[0] * t, ap[1] - ab[1] * t, ap[2] - ab[2] * t);
};

describe('lookout tower layout', () => {
  it('climbs from the ground to the catwalk, one flight per bay, each starting where the last ended', () => {
    expect(L.flights).toHaveLength(c.bays);
    expect(L.flights[0].from[1]).toBe(0);
    expect(L.flights[c.bays - 1].to[1]).toBeCloseTo(c.deckHeight, 9);
    for (let k = 1; k < L.flights.length; k++) {
      expect(L.flights[k].from[1]).toBeCloseTo(L.flights[k - 1].to[1], 9);
      // Each landing's top is the floor between two flights.
      expect(L.landings[k - 1].max[1]).toBeCloseTo(L.flights[k].from[1], 9);
    }
  });

  it('has steps the player can climb: risers under autostep, pitch under the slope limit', () => {
    for (const f of L.flights) {
      expect(f.riser).toBeLessThan(config.player.autostepHeight);
      expect((Math.atan2(f.riser, f.going) * 180) / Math.PI).toBeLessThan(config.player.maxSlopeClimbDeg);
      // A comfortable, ordinary stair (going + 2 risers within the usual 0.55..0.70 m).
      expect(f.going + 2 * f.riser).toBeGreaterThan(0.55);
      expect(f.going + 2 * f.riser).toBeLessThan(0.7);
      expect(f.width).toBeGreaterThan(config.player.capsuleRadius * 2 + 0.1);
    }
  });

  it('keeps the stair clear of every frame member, beside the cab, coming up through the catwalk', () => {
    // Sample the flights' stringers, middles and handrail tops against every member.
    for (const [k, f] of L.flights.entries()) {
      const run = f.going * (f.risers - 1);
      for (let d = 0; d <= run; d += 0.1) {
        for (const across of [-(f.width / 2 + 0.04), 0, f.width / 2 + 0.04]) {
          const x = f.from[0] + f.dir[0] * d + f.out[0] * across, z = f.from[2] + f.dir[1] * d + f.out[1] * across;
          const walk = f.from[1] + f.riser * (1 + d / f.going);
          for (const y of across === 0 ? [walk - 0.05] : [walk - 0.15, walk + c.railHeight]) {
            for (const m of L.members) {
              expect(segDist([x, y, z], m.a, m.b), `flight ${k} at ${d.toFixed(1)} m meets a ${m.kind}`).toBeGreaterThan(m.size / 2 + 0.03);
            }
          }
        }
      }
    }
    expect(c.stairOffset - c.stairWidth / 2).toBeGreaterThan(c.cabHalf + c.frame.sillLip);
  });

  it('keeps the catwalk narrow: its railing in line with the stair handrail, its edge over the legs', () => {
    expect(Math.abs(c.deckHalf - (c.stairOffset + c.stairWidth / 2))).toBeLessThanOrEqual(0.06);
    expect(c.deckHalf).toBeGreaterThanOrEqual(c.topHalf + c.leg / 2 - 1e-9);
    // Still room to walk round the cab.
    expect(c.deckHalf - (c.cabHalf + c.frame.sillLip)).toBeGreaterThan(2 * config.player.capsuleRadius + 0.2);
  });

  it('shuts the stair: colliders across its foot and over its head', () => {
    const f0 = L.flights[0], top = L.flights[L.flights.length - 1];
    // The foot's collider spans the flight and stands taller than a step-over.
    const across = f0.dir[0] === 0 ? 0 : 2;
    expect(L.gate.max[across] - L.gate.min[across]).toBeGreaterThanOrEqual(f0.width - 1e-9);
    expect(L.gate.min[1]).toBeLessThanOrEqual(0);
    expect(c.gateBlock).toBeGreaterThan(config.player.height);
    // The opening lies over the end of the top flight, outside the cab, with no deck over it, and the block fills it.
    const end = [top.to[0] - top.dir[0] * 0.3, top.to[2] - top.dir[1] * 0.3];
    expect(within(L.hatch, end[0], end[1])).toBe(true);
    expect(within(L.cab, end[0], end[1])).toBe(false);
    expect(L.deck.some((b) => within(b, end[0], end[1]))).toBe(false);
    expect(L.hatchBlock.max[1] - c.deckHeight).toBeGreaterThan(config.player.autostepHeight + 0.5);
    // The stair's handrails rise above the deck only inside the opening.
    for (const r of L.rails.filter((r) => r.a[1] < c.deckHeight - 0.5)) {
      const run = Math.hypot(r.b[0] - r.a[0], r.b[2] - r.a[2]);
      for (let d = 0; d <= run; d += 0.05) {
        const k = d / run;
        const x = r.a[0] + (r.b[0] - r.a[0]) * k, z = r.a[2] + (r.b[2] - r.a[2]) * k, y = r.a[1] + (r.b[1] - r.a[1]) * k;
        if (y + r.height > c.deckHeight - c.deckThickness) expect(x >= L.hatch.min[0] - 0.05 && x <= L.hatch.max[0] + 0.05 && z >= L.hatch.min[2] - 0.05 && z <= L.hatch.max[2] + 0.05).toBe(true);
      }
    }
  });

  it('opens the cab door onto the catwalk', () => {
    const doorFront: [number, number] = [L.doorCentre[0] + L.doorOut[0] * 0.5, L.doorCentre[1] + L.doorOut[1] * 0.5];
    expect(L.deck.some((b) => within(b, doorFront[0], doorFront[1]))).toBe(true);
    expect(within(L.cab, doorFront[0], doorFront[1])).toBe(false);
  });

  it('furnishes the cab inside its walls, nothing overlapping, the doorway and door swing clear', () => {
    const items = cabFurniture(c);
    const overlap = (a: Box, b: Box) => a.min[0] < b.max[0] && b.min[0] < a.max[0] && a.min[2] < b.max[2] && b.min[2] < a.max[2];
    for (const { kind, box } of items) {
      expect(box.min[0], kind).toBeGreaterThanOrEqual(-inner);
      expect(box.max[0], kind).toBeLessThanOrEqual(inner);
      expect(box.min[2], kind).toBeGreaterThanOrEqual(-inner);
      expect(box.max[2], kind).toBeLessThanOrEqual(inner);
      expect(box.max[1] - c.deckHeight, kind).toBeLessThan(c.interior.ceiling);
      if (kind === 'rug') continue;
      expect(overlap(box, swing), kind).toBe(false);
    }
    const solid = items.filter((i) => i.kind !== 'rug');
    for (let i = 0; i < solid.length; i++) for (let j = i + 1; j < solid.length; j++) expect(overlap(solid[i].box, solid[j].box), `${solid[i].kind} / ${solid[j].kind}`).toBe(false);
    expect(c.interior.ceiling - config.player.height).toBeGreaterThan(0.5);
  });

  it('places the furniture and kitchen inside the cab and out of the door swing (things hung over the door aside)', () => {
    for (const o of c.interior.models) {
      const [x, z] = o.at;
      expect(Math.abs(x), o.model).toBeLessThan(inner);
      expect(Math.abs(z), o.model).toBeLessThan(inner);
      if ((o.y ?? 0) >= c.door.height) continue;
      expect(within(swing, x, z), o.model).toBe(false);
    }
  });

  it('lays the cab shell out cleanly: even bays, the door in one, no two pieces overlapping', () => {
    const edges = cabBayEdges(c);
    expect(edges[0]).toBeCloseTo(-c.cabHalf, 9);
    expect(edges[edges.length - 1]).toBeCloseTo(c.cabHalf, 9);
    // The doorway lies within one bay of its wall.
    const along = L.doorOut[0] !== 0 ? 2 : 0;
    expect(edges.some((e, i) => i < edges.length - 1 && L.doorway.min[along] >= e - 1e-9 && L.doorway.max[along] <= edges[i + 1] + 1e-9)).toBe(true);
    expect(L.doorway.max[along] - L.doorway.min[along]).toBeLessThan(edges[1] - edges[0] - c.frame.post - 0.1);
    if (doorHinge(c) !== 0) {
      // Open at a corner, the door lies flat against the next wall's inside face.
      const thin = [0, 2].find((k) => L.doorLeaf.max[k] - L.doorLeaf.min[k] < 0.08);
      expect(thin).toBeDefined();
      expect(Math.min(Math.abs(Math.abs(L.doorLeaf.min[thin!]) - inner), Math.abs(Math.abs(L.doorLeaf.max[thin!]) - inner))).toBeLessThan(1e-9);
    }
    const F = L.frame;
    expect(F.glass.length).toBe(4 * c.windowBays - 1);
    const all = [...F.walls, ...F.sills, ...F.posts, ...F.heads, ...F.casing, ...F.glass, L.doorLeaf];
    const e = 1e-6;
    const over = (a: Box, b: Box) => [0, 1, 2].every((k) => a.min[k] < b.max[k] - e && b.min[k] < a.max[k] - e);
    for (let i = 0; i < all.length; i++) {
      expect(all[i].min.every((m, k) => m < all[i].max[k]), `piece ${i} is empty`).toBe(true);
      for (let j = i + 1; j < all.length; j++) expect(over(all[i], all[j]), `pieces ${i} and ${j} overlap`).toBe(false);
    }
    // Nothing of the shell stands in the doorway.
    for (const b of all.slice(0, -1)) expect(over(b, L.doorway), 'in the doorway').toBe(false);
  });

  it('roofs the cab: a ceiling inside, a thick eave slab over the catwalk, the pyramid on it', () => {
    expect(L.ceiling.min[1] - c.deckHeight).toBeCloseTo(c.interior.ceiling, 9);
    expect(L.roof.slab.min[1]).toBeGreaterThanOrEqual(L.ceiling.max[1] - 1e-9);
    expect(L.roof.slab.max[1] - L.roof.slab.min[1]).toBeCloseTo(c.roofThickness, 9);
    expect(c.roofThickness).toBeGreaterThan(0.1);
    // The eaves cover the catwalk.
    expect(L.roof.half).toBeGreaterThanOrEqual(c.deckHalf);
    expect(L.roof.base).toBeCloseTo(L.roof.slab.max[1], 9);
    expect(L.roof.apex - L.roof.base).toBeCloseTo(c.roofRise, 9);
  });

  it('builds finite, solid collision shapes', () => {
    const shapes = lookoutCollision(L, { catwalk: c.catwalkBlock, furniture: c.interior.blockHeight });
    expect(shapes.length).toBeGreaterThan(50);
    for (const s of shapes) {
      if (s.kind === 'hull') {
        // At least a pyramid's five corners (the roof); members are boxes of eight.
        expect(s.points.length).toBeGreaterThanOrEqual(15);
        expect(s.points.length % 3).toBe(0);
        expect(s.points.every(Number.isFinite)).toBe(true);
      } else if (s.kind === 'box') {
        expect(s.half.every((h) => h > 0)).toBe(true);
      }
    }
  });
});

describe('gridSurfaceHeight', () => {
  it('passes through the vertices and is exact on a plane', () => {
    const plane = (x: number, z: number) => 2 + 0.3 * x - 0.1 * z;
    expect(gridSurfaceHeight(plane, 0, 0, 10, 20, 30)).toBeCloseTo(plane(20, 30), 9);
    expect(gridSurfaceHeight(plane, 0, 0, 10, 23.7, 31.2)).toBeCloseTo(plane(23.7, 31.2), 9);
  });

  it('sags below a rounded hilltop between vertices', () => {
    const hill = (x: number, z: number) => 50 - (x * x + z * z) / 400;
    expect(gridSurfaceHeight(hill, -25, -25, 50, 0, 0)).toBeLessThan(hill(0, 0) - 1);
  });
});
