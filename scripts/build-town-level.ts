/**
 * Builds the town level (src/data/backups/level-town.json; copy it over src/data/level.json to play it).
 *
 * The arrangement follows the approved layout in reference/map/ (town strung
 * along Main Street, the road out to the west, a creek from the north-west
 * hills under a bridge into the lake, the lookout tower on the tallest hill in
 * the north-east, reached by a dirt trail from the east end of Main Street),
 * spread further apart, with a downtown modelled on reference/town.jpg: a
 * paved main street lined with two- and three-storey row storefronts,
 * sidewalks and street lamps, and residential streets of houses around it.
 *
 * Streets, hills, the lake and the trail are authored below. Buildings are
 * generated along the streets (seeded, so the output is stable), rejecting any
 * spot that overlaps a road, the creek, the lake, another building or ground
 * too steep for a plinth. Heights come from the game's own HeightSampler.
 *
 *   node scripts/build-town-level.ts            writes src/data/backups/level-town.json
 *   node scripts/build-town-level.ts --out x    writes x instead
 *
 * Also writes reference/map/town.game.layout.json: what level.json cannot hold
 * yet (the creek). Rerunning overwrites the output file, editor changes included.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'vite';

type Vec2 = [number, number];
type Vec3 = [number, number, number];

const root = new URL('..', import.meta.url).pathname;
const args = process.argv.slice(2);
// Not the live level: copy the result to src/data/level.json to play it.
const out = args.indexOf('--out') >= 0 ? args[args.indexOf('--out') + 1] : `${root}src/data/backups/level-town.json`;

// ================================================================ the plan

const TERRAIN_SIZE = 800;
const SEED = 2231;

/** Tower on the tallest hill (north-east), downtown on Main Street, the lake south-east of town. */
const TOWER: Vec2 = [270, -250];
const LAKE_CENTRE: Vec2 = [45, 215];
const LAKE_RADII: Vec2 = [155, 88];
/** Per-point wobble of the lake outline (12 points, clockwise from east). */
const LAKE_WOBBLE = [1.0, 0.93, 1.06, 0.9, 1.1, 1.0, 0.9, 1.08, 0.97, 1.04, 0.88, 1.05];

/** Hills (raise patches): the tower hill is the big one, like the old world's. */
const TOWER_HILL = { radius: 230, amount: 55 };
const KNOLL = { center: [165, -78] as Vec2, radius: 130, amount: 12 };
const HILLS: { center: Vec2; radius: number; amount: number }[] = [
  { center: [-110, -360], radius: 150, amount: 32 }, // north, where the creek comes from
  { center: [-370, -270], radius: 130, amount: 34 },
  { center: [330, 260], radius: 140, amount: 30 },
  { center: [-340, 310], radius: 120, amount: 24 },
  { center: [370, -20], radius: 90, amount: 20 },
  { center: [-330, -70], radius: 110, amount: 9 }, // the road climbs out of the valley to the west
];

/** Level pads for the big landmark buildings (flatten patches): the fire station west of the creek, south of the road. */
const FIRE_STATION_PAD: Vec2 = [-285, 25];
const PAD_RADIUS = 34;

/** Main Street: the paved road enters at the west edge, widens through downtown, ends at the trailhead. */
const ROAD_WEST: Vec2[] = [[-400, 34], [-350, 24], [-292, 10], [-245, 0], [-215, -5]];
const MAIN_STREET: Vec2[] = [[-215, -5], [-175, -10], [-130, -14], [-90, -17], [-45, -20]];
const ROAD_EAST: Vec2[] = [[-45, -20], [-5, -23], [38, -27], [80, -30]];
const TRAILHEAD = ROAD_EAST[ROAD_EAST.length - 1];
const WIDTH = { road: 7, main: 15.4, cross: 6, street: 4.5, trail: 2.8 };

/** Downtown cross streets (paved) and residential streets (gravel). Every street joins another. */
const CROSS_STREETS: Record<string, Vec2[]> = {
  cross_n1: [[-165, -11], [-166, -60], [-168, -112]],
  cross_n2: [[-105, -16], [-104, -62], [-101, -116]],
  cross_s1: [[-165, -11], [-163, 30], [-156, 66]],
  cross_s2: [[-105, -16], [-104, 26], [-100, 70]],
};
const STREETS: Record<string, Vec2[]> = {
  back_lane: [[-205, -108], [-168, -112], [-101, -116], [-45, -112], [5, -98]],
  north_lane: [[-12, -23], [-6, -60], [5, -98]],
  south_lane: [[-192, 60], [-156, 66], [-100, 70], [-52, 64]],
  lake_lane: [[0, -23], [10, 40], [24, 100], [30, 0] /* end set at the shore below */],
  west_1: [[-292, 10], [-302, -45], [-325, -95], [-365, -118]],
  west_2: [[-350, 24], [-358, -25], [-382, -55]],
  west_3: [[-318, 15], [-321, 70], [-342, 118], [-378, 140]],
  west_4: [[-245, 0], [-268, 48], [-280, 105]],
};

/** The creek: from the north hills, under Main Street's bridge, into the lake's west shore. */
const CREEK: Vec2[] = [[-300, -395], [-282, -300], [-256, -200], [-246, -110], [-240, -40], [-232, 35], [-216, 100], [-178, 150], [-130, 188], [-108, 200]];

/** The trail: east over the knoll, down to a saddle, then a spiral up the tower hill (like the old world's). */
const TRAIL_APPROACH: Vec2[] = [[80, -30], [108, -30], [136, -34], [160, -44], [180, -58], [186, -80], [180, -100], [190, -116]];
const SPIRAL = { startDeg: 113, turnDeg: 400, rFrom: 155, rTo: 16, stepDeg: 20 };

/** Lookout view corridor: a sparse meadow down the town-facing slope. */
const VIEW = { halfAngle: 0.5, near: 24, far: 260, density: 0.1 };
/** Eye height on the lookout's catwalk above the ground at the tower (the deck is at 14 m). */
const LOOKOUT_EYE = 15.9;

/** Building placement. */
const STOREFRONT = { width: [7, 12] as Vec2, depth: [14, 18] as Vec2, styles: { brick: 0.35, clapboard: 0.4, balcony: 0.25 }, threeStorey: 0.25 };
const HOUSE = { width: [9, 13] as Vec2, depth: [8, 11] as Vec2, setback: [5, 9] as Vec2, gap: [5, 12] as Vec2 };
const GAP = { road: 1.5, creek: 9, lake: 8, building: 3, edge: 25 };
/** Largest height difference under a footprint (m): the plinth hides this much. */
const MAX_FOOTPRINT_DROP = 1.1;
const LAMP_SPACING = 17;

// ================================================================ helpers

let seed = 99;
const rand = () => {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const range = ([a, b]: Vec2) => a + (b - a) * rand();
const r1 = (v: number) => Math.round(v * 10) / 10;
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const pickW = (w: Record<string, number>) => {
  let t = rand() * Object.values(w).reduce((a, b) => a + b, 0);
  for (const [k, v] of Object.entries(w)) if ((t -= v) <= 0) return k;
  return Object.keys(w)[0];
};

function ellipse(c: Vec2, [rx, rz]: Vec2, n = 20, wobble?: number[]): Vec2[] {
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    const k = wobble ? wobble[i % wobble.length] : 1;
    return [r1(c[0] + Math.cos(a) * rx * k), r1(c[1] + Math.sin(a) * rz * k)] as Vec2;
  });
}

function nearest(x: number, z: number, line: Vec2[]) {
  let best = { d: Infinity, px: x, pz: z };
  for (let i = 0; i < line.length - 1; i++) {
    const [ax, az] = line[i], [bx, bz] = line[i + 1];
    const dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1e-9)));
    const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(x - px, z - pz);
    if (d < best.d) best = { d, px, pz };
  }
  return best;
}

/** Arc-length walker over a polyline: point and unit tangent at distance s. */
function walker(line: Vec2[]) {
  const cum = [0];
  for (let i = 1; i < line.length; i++) cum.push(cum[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  const length = cum[cum.length - 1];
  const at = (s: number) => {
    s = Math.max(0, Math.min(length, s));
    let i = 1;
    while (i < cum.length - 1 && cum[i] < s) i++;
    const t = (s - cum[i - 1]) / (cum[i] - cum[i - 1] || 1);
    const [ax, az] = line[i - 1], [bx, bz] = line[i];
    const len = Math.hypot(bx - ax, bz - az) || 1;
    return { x: ax + (bx - ax) * t, z: az + (bz - az) * t, tx: (bx - ax) / len, tz: (bz - az) / len };
  };
  return { length, at };
}

function segCross(a: Vec2, b: Vec2, c: Vec2, d: Vec2): Vec2 | null {
  const den = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]);
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / den;
  const u = ((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] : null;
}

// ================================================================ terrain and paths

const lakeOutline = ellipse(LAKE_CENTRE, LAKE_RADII, 12, LAKE_WOBBLE);

const patches = [
  ...HILLS.map((h) => ({ kind: 'raise', center: h.center, radius: h.radius, amount: h.amount })),
  { kind: 'raise', center: TOWER, radius: TOWER_HILL.radius, amount: TOWER_HILL.amount },
  { kind: 'raise', center: KNOLL.center, radius: KNOLL.radius, amount: KNOLL.amount },
  // A shallow hollow for the lake, a level-ish bench for downtown, the summit clearing, the road cut at the west edge.
  { kind: 'raise', center: LAKE_CENTRE, radius: 190, amount: -4 },
  // The ground falls away past the north-east shore: a low rim keeps the water in.
  { kind: 'raise', center: [178, 160], radius: 45, amount: 2.5 },
  { kind: 'flatten', center: [-130, -20], radius: 190, falloff: 0.4 },
  { kind: 'flatten', center: TOWER, radius: 16, falloff: 0.45 },
  { kind: 'flatten', center: FIRE_STATION_PAD, radius: PAD_RADIUS, falloff: 0.55 },
  { kind: 'flatten', center: ROAD_WEST[0], radius: 70, falloff: 0.3 },
];

// The trail's spiral around the tower hill, from the saddle to the summit.
const spiral: Vec2[] = [];
for (let a = 0; a <= SPIRAL.turnDeg + 1e-6; a += SPIRAL.stepDeg) {
  const t = a / SPIRAL.turnDeg;
  const ang = ((SPIRAL.startDeg + a) * Math.PI) / 180;
  const r = SPIRAL.rFrom + (SPIRAL.rTo - SPIRAL.rFrom) * t;
  spiral.push([r1(TOWER[0] + Math.cos(ang) * r), r1(TOWER[1] + Math.sin(ang) * r)]);
}
const trail = [...TRAIL_APPROACH, ...spiral];

// The lake lane ends at the shore.
{
  const lane = STREETS.lake_lane;
  const [x, z] = lane[lane.length - 2];
  const inside = (px: number, pz: number) => ((px - LAKE_CENTRE[0]) / LAKE_RADII[0]) ** 2 + ((pz - LAKE_CENTRE[1]) / LAKE_RADII[1]) ** 2 < 0.8;
  let pz = z;
  while (!inside(x + 6, pz) && pz < LAKE_CENTRE[1]) pz += 1;
  lane[lane.length - 1] = [x + 6, pz - 4];
}

const paths = [
  { id: 'trail_main', points: trail, width: WIDTH.trail, surface: 'dirt' },
  { id: 'road_main', points: ROAD_WEST, width: WIDTH.road, surface: 'paved' },
  { id: 'main_street', points: MAIN_STREET, width: WIDTH.main, surface: 'paved' },
  { id: 'road_east', points: ROAD_EAST, width: WIDTH.road, surface: 'paved' },
  ...Object.entries(CROSS_STREETS).map(([id, points]) => ({ id, points, width: WIDTH.cross, surface: 'paved' })),
  ...Object.entries(STREETS).map(([id, points]) => ({ id, points, width: WIDTH.street, surface: 'gravel' })),
];

// ================================================================ heights (the game's own sampler)

const vite = await createServer({ root, server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
const { HeightSampler, resampleSpline } = await vite.ssrLoadModule('/src/world/HeightSampler.ts');
const { config } = await vite.ssrLoadModule('/src/config.ts');
const sampler = new HeightSampler({ terrain: { size: TERRAIN_SIZE, seed: SEED, patches, lake: { outline: lakeOutline } }, paths }, config.height);
await vite.close();

const lines = paths.map((p) => ({ id: p.id, half: p.width / 2, line: resampleSpline(p.points, 2) as Vec2[] }));
const creekLine = resampleSpline(CREEK, 2) as Vec2[];

// ================================================================ buildings

interface Building { id: string; type: string; x: number; z: number; rot: number; w: number; d: number; params: Record<string, unknown> }
const buildings: Building[] = [];

/** World points over a footprint, optionally padded and extended in front (sidewalks). */
function footprintPoints(b: { x: number; z: number; rot: number; w: number; d: number }, pad = 0, front = 0): Vec2[] {
  const ux = Math.cos(b.rot), uz = -Math.sin(b.rot), vx = Math.sin(b.rot), vz = Math.cos(b.rot);
  const pts: Vec2[] = [];
  for (let i = 0; i <= 8; i++)
    for (let j = 0; j <= 6; j++) {
      const lx = (i / 8 - 0.5) * (b.w + pad * 2);
      const lz = -b.d / 2 - pad + (j / 6) * (b.d + pad * 2 + front);
      pts.push([b.x + lx * ux + lz * vx, b.z + lx * uz + lz * vz]);
    }
  return pts;
}

function overlapsBuilding(pts: Vec2[], gap: number, ignore?: (o: Building) => boolean): boolean {
  for (const o of buildings) {
    if (ignore?.(o)) continue;
    const c = Math.cos(o.rot), s = Math.sin(o.rot);
    const front = o.type === 'storefront' ? config.buildings.storefront.sidewalkDepth : 0;
    for (const [x, z] of pts) {
      const dx = x - o.x, dz = z - o.z;
      const lx = dx * c - dz * s, lz = dx * s + dz * c;
      if (Math.abs(lx) < o.w / 2 + gap && lz > -o.d / 2 - gap && lz < o.d / 2 + front + gap) return true;
    }
  }
  return false;
}

/** Can a building go here? `roadGap` per path id overrides the default clearance. */
function fits(b: Omit<Building, 'id' | 'params'>, roadGap: Record<string, number> = {}, front = 0, buildingGap = GAP.building, ignore?: (o: Building) => boolean): boolean {
  const pts = footprintPoints(b, 0, front);
  const half = TERRAIN_SIZE / 2 - GAP.edge;
  let lo = Infinity, hi = -Infinity;
  for (const [x, z] of footprintPoints(b)) {
    const h = sampler.height(x, z);
    lo = Math.min(lo, h);
    hi = Math.max(hi, h);
  }
  if (hi - lo > MAX_FOOTPRINT_DROP) return false;
  for (const [x, z] of pts) {
    if (Math.abs(x) > half || Math.abs(z) > half) return false;
    if (sampler.lake && sampler.lake.distance(x, z) < GAP.lake) return false;
    if (nearest(x, z, creekLine).d < GAP.creek) return false;
    for (const l of lines) {
      const g = l.id in roadGap ? roadGap[l.id] : GAP.road;
      if (nearest(x, z, l.line).d < l.half + g) return false;
    }
  }
  return !overlapsBuilding(pts, buildingGap, ignore);
}

/** A building's rotation so its front (+Z) faces along `n` (three.js: local +Z -> (sin r, cos r)). */
const facing = (nx: number, nz: number) => Math.atan2(nx, nz);

let variant = 0;
const add = (type: string, b: Omit<Building, 'id' | 'type' | 'params'>, params: Record<string, unknown> = {}) => {
  const n = buildings.filter((q) => q.type === type).length + 1;
  const id = `${type.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`)}_${String(n).padStart(2, '0')}`;
  buildings.push({ id, type, ...b, params: { footprint: [r1(b.w), r1(b.d)], variant: variant++, ...params } });
};

/** Place one building at distance s along a line, on a side (+1 left, -1 right). */
function slot(line: Vec2[], s: number, side: number, w: number, d: number, offset: number) {
  const p = walker(line).at(s);
  const nx = -p.tz * side, nz = p.tx * side; // away from the street
  return { x: p.x + nx * (offset + d / 2), z: p.z + nz * (offset + d / 2), rot: facing(-nx, -nz), w, d };
}

// Landmarks first: the fire station on the road west of the creek, the ranger station by the trailhead.
/** The spot along `line` (on `side`) closest to `target` that fits. */
function landmark(type: string, line: Vec2[], target: Vec2, side: number, w: number, d: number, half: number) {
  const wk = walker(line);
  const spots = [];
  for (let s = w / 2; s < wk.length - w / 2; s += 1) spots.push(slot(line, s, side, w, d, half + 5));
  spots.sort((a, b) => Math.hypot(a.x - target[0], a.z - target[1]) - Math.hypot(b.x - target[0], b.z - target[1]));
  const b = spots.find((q) => fits(q));
  if (b) return add(type, b);
  console.warn(`Could not place ${type}`);
}
landmark('fireStation', ROAD_WEST, FIRE_STATION_PAD, 1, 24, 15, WIDTH.road / 2);
landmark('rangerStation', ROAD_EAST, [20, -45], -1, 22, 13, WIDTH.road / 2);

// Downtown: a continuous row of storefronts on both sides of Main Street, broken only by the cross streets.
const sf = config.buildings.storefront;
const mainLine = resampleSpline(MAIN_STREET, 2) as Vec2[];
for (const side of [1, -1]) {
  const wk = walker(mainLine);
  let s = 1;
  while (s < wk.length - 4) {
    const w = Math.min(range(STOREFRONT.width), wk.length - s);
    const d = range(STOREFRONT.depth);
    const style = pickW(STOREFRONT.styles);
    const storeys = rand() < STOREFRONT.threeStorey ? 3 : 2;
    // Front wall at the edge of the paved strip; the sidewalk spans from there to the carriageway.
    const b = slot(mainLine, s + w / 2, side, w, d, WIDTH.main / 2 + 0.25);
    // The sidewalk lies on Main Street's paved verge; neighbours in the row may touch.
    if (w > 6 && fits({ ...b, d }, { main_street: -sf.sidewalkDepth - 0.1, road_main: -1, road_east: -1 }, sf.sidewalkDepth, -0.25)) {
      add('storefront', b, { storeys, style });
      s += w;
    } else s += 2;
  }
}

// Street lamps along the downtown kerbs.
const lamps: { x: number; z: number }[] = [];
for (const side of [1, -1]) {
  const wk = walker(mainLine);
  for (let s = 6; s < wk.length - 3; s += LAMP_SPACING) {
    const p = wk.at(s);
    const off = WIDTH.main / 2 - sf.sidewalkDepth + 0.6;
    const x = p.x - p.tz * side * off, z = p.z + p.tx * side * off;
    if (lines.some((l) => l.id.startsWith('cross_') && nearest(x, z, l.line).d < l.half + 1.5)) continue;
    lamps.push({ x, z });
  }
}

// Houses along the residential streets, the cross streets past downtown, and the road out of town.
function houseRow(line: Vec2[], half: number, from = 0, to = 1) {
  const wk = walker(line);
  for (const side of [1, -1]) {
    let s = wk.length * from + range(HOUSE.gap) / 2;
    while (s < wk.length * to - 4) {
      const w = range(HOUSE.width);
      const d = range(HOUSE.depth);
      const b = slot(line, s + w / 2, side, w, d, half + range(HOUSE.setback));
      if (fits(b)) {
        add('house', b);
        s += w + range(HOUSE.gap);
      } else s += 3;
    }
  }
}
for (const id of Object.keys(STREETS)) if (id !== 'lake_lane') houseRow(resampleSpline(STREETS[id], 2), WIDTH.street / 2);
houseRow(resampleSpline(STREETS.lake_lane, 2), WIDTH.street / 2, 0, 0.55);
for (const pts of Object.values(CROSS_STREETS)) houseRow(resampleSpline(pts, 2), WIDTH.cross / 2);
houseRow(resampleSpline(ROAD_WEST, 2), WIDTH.road / 2);
houseRow(resampleSpline(ROAD_EAST, 2), WIDTH.road / 2, 0, 0.7);

// The bridge where Main Street's road crosses the creek.
let bridge: { x: number; z: number; rot: number } | null = null;
for (let i = 0; i < ROAD_WEST.length - 1 && !bridge; i++)
  for (let j = 0; j < CREEK.length - 1 && !bridge; j++) {
    const hit = segCross(ROAD_WEST[i], ROAD_WEST[i + 1], CREEK[j], CREEK[j + 1]);
    if (hit) {
      const tx = ROAD_WEST[i + 1][0] - ROAD_WEST[i][0], tz = ROAD_WEST[i + 1][1] - ROAD_WEST[i][1];
      bridge = { x: hit[0], z: hit[1], rot: facing(tx, tz) };
    }
  }

// ================================================================ props, zones, dressing, markers

const draft = JSON.parse(readFileSync(`${root}reference/map/town.level.json`, 'utf8'));
const towerDraft = draft.props.find((p: { type: string }) => p.type === 'lookoutTower');

const props = [
  { id: 'tower_1', type: 'lookoutTower', position: [TOWER[0], 0, TOWER[1]], rotationY: r3(facing(spiral[spiral.length - 1][0] - TOWER[0], spiral[spiral.length - 1][1] - TOWER[1])), scale: towerDraft.scale },
  ...buildings.map((b) => ({ id: b.id, type: b.type, position: [r1(b.x), 0, r1(b.z)], rotationY: r3(b.rot), scale: 1, params: b.params })),
  ...lamps.map((l, i) => ({ id: `lamp_${String(i + 1).padStart(2, '0')}`, type: 'streetLamp', position: [r1(l.x), config.buildings.storefront.sidewalkHeight, r1(l.z)], rotationY: 0, scale: 1 })),
  ...(bridge ? [{ id: 'bridge_1', type: 'bridge', position: [r1(bridge.x), 0, r1(bridge.z)], rotationY: r3(bridge.rot), scale: 1, params: { length: 14, width: 9 } }] : []),
];

const species = { pine: 0.55, oak: 0.38, rock: 0.07 };
const hillSpecies = { pine: 0.6, oak: 0.34, rock: 0.06 };
const meadowSpecies = { oak: 0.6, pine: 0.25, rock: 0.15 };
const half = TERRAIN_SIZE / 2;
const zone = (id: string, polygon: Vec2[], sp: Record<string, number>, density: number, zseed: number, clearings?: number) => ({ id, polygon, species: sp, density, ...(clearings !== undefined ? { clearings } : {}), seed: zseed });

// The view corridor from the lookout toward the town and the lake.
const townCentre: Vec2 = [-130, -20];
const viewTarget: Vec2 = [(townCentre[0] + LAKE_CENTRE[0]) / 2, (townCentre[1] + LAKE_CENTRE[1]) / 2];
const va = Math.atan2(viewTarget[1] - TOWER[1], viewTarget[0] - TOWER[0]);
const wedge: Vec2[] = [];
for (let i = 0; i <= 8; i++) {
  const a = va - VIEW.halfAngle + (i / 8) * VIEW.halfAngle * 2;
  wedge.push([r1(TOWER[0] + Math.cos(a) * VIEW.far), r1(TOWER[1] + Math.sin(a) * VIEW.far)]);
}
for (const s of [VIEW.halfAngle, -VIEW.halfAngle]) wedge.push([r1(TOWER[0] + Math.cos(va + s) * VIEW.near), r1(TOWER[1] + Math.sin(va + s) * VIEW.near)]);

// Later zones win: open woodland everywhere, forest on the hills and edges, then the open ground.
const zones = [
  zone('woodland', [[-half, -half], [half, -half], [half, half], [-half, half]], species, 0.5, 200),
  zone('forest_north', ellipse([-60, -360], [360, 80]), species, 0.95, 201),
  zone('forest_south', ellipse([0, 370], [400, 60]), species, 0.95, 202),
  zone('forest_west_north', ellipse([-360, -250], [80, 140]), species, 0.9, 203),
  zone('forest_west_south', ellipse([-350, 290], [90, 110]), species, 0.85, 204),
  zone('forest_east', ellipse([370, 140], [60, 200]), species, 0.9, 205),
  zone('hill_forest_tower', ellipse(TOWER, [170, 150]), hillSpecies, 0.85, 206, 0.3),
  zone('creek_trees', CREEK.flatMap((p, i) => (i % 2 ? [] : [[p[0] - 22, p[1]] as Vec2])).concat(CREEK.slice().reverse().flatMap((p, i) => (i % 2 ? [] : [[p[0] + 22, p[1]] as Vec2]))), species, 0.55, 207),
  zone('knoll_grove', ellipse(KNOLL.center, [60, 45]), meadowSpecies, 0.35, 208),
  zone('meadow_town', ellipse([-150, -10], [250, 150]), meadowSpecies, 0.03, 209),
  zone('meadow_lake_north', ellipse([20, 70], [200, 75]), meadowSpecies, 0.05, 210),
  zone('meadow_trailhead', ellipse([95, -40], [60, 45]), meadowSpecies, 0.04, 211),
  zone('meadow_lookout_view', wedge, meadowSpecies, VIEW.density, 212),
];

const area = (id: string) => draft.dressing.areas.find((a: { id: string }) => a.id === id);
const dpath = (id: string) => draft.dressing.paths.find((p: { id: string }) => p.id === id);
const dressing = {
  areas: [
    { ...area('summit'), center: TOWER },
    { ...area('summit_core'), center: TOWER },
    { ...area('lakeside'), center: LAKE_CENTRE, radius: 175 },
    { ...area('summit'), id: 'knoll', center: KNOLL.center, radius: 30, seed: 37, clearVegetation: false },
  ],
  paths: [
    dpath('summit_steps'),
    dpath('trail_flowers'),
    dpath('trail_pebbles'),
    dpath('shore_reeds'),
    dpath('shore_stones'),
    { ...dpath('town_street_trees'), id: 'west_road_trees', path: 'road_main', from: 0, to: 0.8 },
    { ...dpath('town_verge_grass'), id: 'west_road_verge', path: 'road_main', from: 0, to: 0.9 },
    { ...dpath('town_street_trees'), id: 'east_road_trees', path: 'road_east', seed: 53, from: 0.2, to: 0.95 },
    { ...dpath('town_verge_grass'), id: 'east_road_verge', path: 'road_east', seed: 54, from: 0.1, to: 1 },
    ...['back_lane', 'south_lane', 'west_1', 'west_3', 'lake_lane'].map((p, i) => ({ ...dpath('town_street_trees'), id: `${p}_trees`, path: p, seed: 60 + i, from: 0, to: 1, spacing: 18, offset: [3.5, 5.5], chance: 0.5 })),
  ],
};

const eye = 1.65;
const vantage = (id: string, at: Vec2, lookAt: Vec2, y = eye) => ({ id, kind: 'vantage', position: [r1(at[0]), y, r1(at[1])], rotationY: r3(Math.atan2(-(lookAt[0] - at[0]), -(lookAt[1] - at[1]))) });
const towardView = [Math.cos(va), Math.sin(va)];
const mid = walker(mainLine).at(walker(mainLine).length * 0.85);
const markers = [
  { ...vantage('spawn', [TRAILHEAD[0] - 4, TRAILHEAD[1] + 2], KNOLL.center), kind: 'playerSpawn' },
  vantage('vantage_lookout', [TOWER[0] + towardView[0] * 2.9, TOWER[1] + towardView[1] * 2.9], viewTarget, LOOKOUT_EYE),
  vantage('vantage_summit', [TOWER[0] - 6, TOWER[1] + 8], townCentre),
  vantage('vantage_trail', spiral[5], townCentre),
  vantage('vantage_knoll', [KNOLL.center[0] - 4, KNOLL.center[1] + 3], townCentre),
  vantage('vantage_trailhead', TRAILHEAD, [-200, -5]),
  vantage('vantage_downtown', [mid.x, mid.z], [MAIN_STREET[0][0], MAIN_STREET[0][1]]),
  // On the shore, a little up the lake lane (which runs into the water like a ramp).
  vantage('vantage_lake', ((l) => { const w = walker(l); const p = w.at(w.length - 12); return [p.x, p.z] as Vec2; })(STREETS.lake_lane), [LAKE_CENTRE[0] + 40, LAKE_CENTRE[1] + 60]),
  vantage('vantage_lake_to_town', [LAKE_CENTRE[0] + 10, LAKE_CENTRE[1] + LAKE_RADII[1] + 18], townCentre),
  vantage('vantage_road_exit', [ROAD_WEST[0][0] + 30, ROAD_WEST[0][1] - 2], [-100, -15]),
];

const level = {
  version: 1,
  biome: draft.biome,
  terrain: { size: TERRAIN_SIZE, seed: SEED, patches, lake: { outline: lakeOutline } },
  paths,
  zones,
  props,
  dressing,
  markers,
  triggers: [],
  defaultArtPreset: draft.defaultArtPreset,
};
writeFileSync(out, JSON.stringify(level, null, 2) + '\n');
const count = (t: string) => buildings.filter((b) => b.type === t).length;
console.info(`Wrote ${out}: ${count('storefront')} storefronts, ${count('house')} houses, ${lamps.length} lamps, ${paths.length} paths, ${zones.length} zones`);

writeFileSync(`${root}reference/map/town.game.layout.json`, JSON.stringify({
  note: 'Generated by scripts/build-town-level.ts: the parts of the game layout that level.json cannot hold yet.',
  creek: { points: CREEK, note: 'From the north hills, under the Main Street bridge, into the lake west shore. Not built yet.' },
}, null, 2) + '\n');
