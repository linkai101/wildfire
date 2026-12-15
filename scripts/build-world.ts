/**
 * Builds the world: src/data/world.json, the whole world in one file
 * (src/world/worldDoc.ts), with its three areas (trail, town, fire-camp).
 *
 * The areas are laid out here in one frame (metres, x east, z south; north is
 * -z), after the original layout sketch (1 px there = 2/3 m), so the highway
 * and the hills between them line up. Each area is assembled as its own level
 * (as the game still builds them), then joined into the world document: the
 * shared pieces (the highway, the hills and woods between areas) untagged,
 * everything else tagged with its area.
 *
 * The town's houses, stores, street furniture and cars are imported models
 * (`model` props, src/world/town/townManifest.ts), generated along its
 * streets (seeded, so the output is stable), skipping any spot that overlaps
 * a road, another building or ground too steep. Other buildings are
 * `structure` placeholders (plain blocks coloured by role). Heights come from the game's own
 * HeightSampler over the town's level.
 *
 *   node scripts/build-world.ts           writes world.json and scripts/shot-views.json
 *   node scripts/build-world.ts --check   prints the checks, writes nothing
 *
 * Rerunning overwrites world.json, hand edits included.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'vite';

type Vec2 = [number, number];
type Obj = Record<string, unknown>;

const root = new URL('..', import.meta.url).pathname;
const CHECK = process.argv.includes('--check');

const SEED = 1987;
const BIOME = 'californiaFoothills';
const PRESET = 'goldenHour';
const EYE = 1.65;
/** Where the town reads from afar: the shops at the crossroads. */
const TOWN_CENTRE: Vec2 = [-880, 85];

// ================================================================ helpers

let seed = 7;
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
const add2 = (p: Vec2, o: Vec2): Vec2 => [r1(p[0] + o[0]), r1(p[1] + o[1])];
const shift = (pts: Vec2[], o: Vec2) => pts.map((p) => add2(p, o));

function ellipse(c: Vec2, [rx, rz]: Vec2, n = 16, rot = 0): Vec2[] {
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    const x = Math.cos(a) * rx, z = Math.sin(a) * rz;
    return [r1(c[0] + x * Math.cos(rot) - z * Math.sin(rot)), r1(c[1] + x * Math.sin(rot) + z * Math.cos(rot))] as Vec2;
  });
}
const square = (c: Vec2, size: number): Vec2[] => {
  const h = size / 2;
  return [[c[0] - h, c[1] - h], [c[0] + h, c[1] - h], [c[0] + h, c[1] + h], [c[0] - h, c[1] + h]];
};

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

/** Rotation so a prop's front (+Z) faces along (nx, nz). three.js: local +Z -> (sin r, cos r). */
const facing = (nx: number, nz: number) => Math.atan2(nx, nz);
/** Marker yaw looking from `at` toward `to` (the camera looks along (-sin y, -cos y)). */
const yawTo = (at: Vec2, to: Vec2) => r3(Math.atan2(-(to[0] - at[0]), -(to[1] - at[1])));

const path = (id: string, points: Vec2[], width: number, surface: string, extra: Obj = {}) => ({ id, points: points.map((p) => [r1(p[0]), r1(p[1])]), width, surface, ...extra });
const zone = (id: string, polygon: Vec2[], species: Obj, density: number, zseed: number, clearings?: number) => ({ id, polygon, species, density, ...(clearings !== undefined ? { clearings } : {}), seed: zseed });
const structure = (id: string, at: Vec2, rot: number, role: string, params: Obj = {}, y = 0) => ({ id, type: 'structure', position: [r1(at[0]), r3(y), r1(at[1])], rotationY: r3(rot), scale: 1, params: { role, ...params } });
const spawn = (id: string, at: Vec2, to: Vec2) => ({ id, kind: 'playerSpawn', position: [r1(at[0]), 0, r1(at[1])], rotationY: yawTo(at, to) });
/** A place to park the fire engine (listed in the game's debug panel), facing `to`. */
const vehicleSpot = (id: string, at: Vec2, to: Vec2) => ({ id, kind: 'vehicleSpot', position: [r1(at[0]), 0, r1(at[1])], rotationY: yawTo(at, to) });
/** Where a person stands for a scene (src/story/Actors.ts), facing `to`. */
const actorSpot = (id: string, at: Vec2, to: Vec2) => ({ id, kind: 'actorSpawn', position: [r1(at[0]), 0, r1(at[1])], rotationY: yawTo(at, to) });
/** A screenshot view (scripts/shot-views.json): camera at `at`, `h` m above the ground, looking toward `to`. */
const view = (id: string, at: Vec2, to: Vec2, h = EYE) => ({ id, cam: [r1(at[0]), r3(h), r1(at[1]), yawTo(at, to)] });

const SPECIES = { pine: 0.55, oak: 0.38, rock: 0.07 };
const HILL_SPECIES = { pine: 0.6, oak: 0.34, rock: 0.06 };
/** Fields east of town, inside the town map and beyond its edge, kept open so the lookout shows from town. */
const EAST_FIELDS: Record<'town' | 'beyond', Vec2[]> = {
  town: [[-735, 40], [-640, 40], [-640, 165], [-735, 165]],
  beyond: [[-640, 30], [-530, 20], [-530, 170], [-640, 175]],
};
const MEADOW_SPECIES = { oak: 0.6, pine: 0.25, rock: 0.15 };
const PINE_SPECIES = { pine: 0.85, oak: 0.1, rock: 0.05 };

// ================================================================ the world

/**
 * Where the player may walk in each map (terrain.playArea), clockwise on the
 * north-up map. Walls stand on these edges, and only the ground near them is
 * built in detail; the rest of the world is distant scenery.
 *  - Trail: the trailhead (with the highway past the lot), the
 *    trail and the lookout hill, down to the lake's east shore.
 *  - Fire Camp: the fire road from the highway junction north to the fire,
 *    the cabin, and the lake road to the lake's west shore.
 * The town has none: its whole square is played.
 */
const PLAY_AREAS: Partial<Record<'trail' | 'town' | 'fire-camp', Vec2[]>> = {
  trail: [
    [-125, -150], [-60, -255], [15, -318], [102, -345], [195, -322], [262, -262], [288, -165], [268, -75],
    [222, -30], [200, 12], [150, 40], [100, 42], [30, 48], [-35, 62], [-80, 90], [-125, 96],
  ],
  'fire-camp': [
    [-515, -150], [-500, -215], [-465, -292], [-400, -318], [-345, -292], [-325, -215], [-280, -150], [-185, -150],
    [-185, 88], [-260, 93], [-355, 93], [-362, 125], [-445, 125], [-450, 92], [-505, 80],
  ],
};
/** The square around a play area: whole chunks, at least this far (m) past it on every side. */
const SQUARE_PAD = 20;
const CHUNK = 100;
function squareAround(poly: Vec2[]): { center: Vec2; size: number } {
  const xs = poly.map((p) => p[0]), zs = poly.map((p) => p[1]);
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  const size = Math.ceil((Math.max(x1 - x0, z1 - z0) + 2 * SQUARE_PAD) / CHUNK) * CHUNK;
  return { center: [Math.round((x0 + x1) / 10) * 5, Math.round((z0 + z1) / 10) * 5], size };
}

/**
 * Map squares: the detailed ground around each play area. They may overlap
 * (the lake lies in two), each map being played on its own.
 */
const MAPS = {
  trail: { name: 'Trail', ...squareAround(PLAY_AREAS.trail!) },
  town: { name: 'Town', center: [-890, 80] as Vec2, size: 500 },
  'fire-camp': { name: 'Fire Camp', ...squareAround(PLAY_AREAS['fire-camp']!) },
};
/** The lake and lookout's woods (its square before play areas), kept so the forest looks the same from every map. */
const LAKE_WOODS = square([0, 0], 700);
/** The highway's long profile is evened out over this many metres (LevelPath.smooth). */
const HIGHWAY_SMOOTH = 320;
/**
 * Log fences along the lookout trail, on its downhill side where the slope across it (measured
 * `reach` m out each side) is at least `crossSlope` and the trail itself climbs no more than
 * `maxGrade` (a 4 m rail on a steep pitch would float): sections `log` m long `spacing` apart, `gap`
 * m off the path's edge, in runs of at least `minRun`, none within `skipStart` m of the trailhead
 * or `skipEnd` m of the summit.
 */
const TRAIL_FENCE = { crossSlope: 0.2, reach: 9, maxGrade: 0.15, log: 3.95, spacing: 0.15, gap: 0.6, minRun: 3, skipStart: 40, skipEnd: 25 };
/** The lookout trail's grade is evened out over this many metres (cut into rises, built up over dips). */
const TRAIL_SMOOTH = 80;

/** The highway, west to east: through town, the corridor, past the lake and out to the north-east. */
const HIGHWAY: Vec2[] = [
  [-1190, 92], [-1140, 92.5], [-1057, 95], [-973, 90], [-871, 87], [-779, 95], [-696, 106], [-640, 109],
  [-560, 108], [-480, 106], [-400, 105], [-320, 105],
  [-230, 107], [-150, 109], [-36, 104], [36, 89], [107, 54], [179, 0], [250, -39], [321, -75], [390, -112],
];
/** The fire road: off the highway, north up to the landing below the fire site. */
const FIRE_ROAD: Vec2[] = [[-400, 103], [-404, 60], [-408, 12], [-410.5, -31], [-407, -80], [-403, -140], [-400, -200]];
const WIDTH = { highway: 7.5, street: 7, lane: 4.5, fireRoad: 5.5, lakeRoad: 4.5, track: 4.2, trail: 2.2, trailNarrow: 1.6 };

const worldPatches = [
  // The big hill north of the fire site and the lake: the fire comes over it.
  { kind: 'raise', center: [-300, -440], radius: 290, amount: 78 },
  // Knolls in the corridor between the town and the lake (kept low so the lookout sees over them).
  { kind: 'raise', center: [-573, 23], radius: 75, amount: 9 },
  { kind: 'raise', center: [-573, 250], radius: 80, amount: 12 },
  // Hills around the town.
  { kind: 'raise', center: [-913, -235], radius: 170, amount: 34 },
  { kind: 'raise', center: [-1130, 390], radius: 160, amount: 26 },
  { kind: 'raise', center: [-700, 395], radius: 130, amount: 20 },
  // A rise east of the lookout, where the highway leaves.
  { kind: 'raise', center: [420, 60], radius: 160, amount: 22 },
];

// ================================================================ map 1: lake and lookout

const TOWER: Vec2 = [102, -159];
/** The lookout hill: a broad base and a steeper cone on top (gentle outskirts for the lot, road and lake). */
const TOWER_HILL = { base: { radius: 300, amount: 24 }, cone: { radius: 150, amount: 46 } };
/** The tower's pad: level out to radius x falloff, levelled after the trail so its last bend cannot tilt it. */
const TOWER_PAD = { radius: 18, falloff: 0.5 };
const LAKE_CENTRE: Vec2 = [-165, -20];
/** On the east shore, below the lookout hill, looking west over the lake. */
const LAKE_SHORE_VIEW: Vec2 = [-28, -60];
const LAKESIDE_DIP = { center: [-40, -80] as Vec2, radius: 120, amount: -14 };
const LAKE: Vec2[] = [
  [-157, -129], [-89, -107], [-55, -71], [-54, -18], [-55, 46], [-75, 71],
  [-121, 82], [-204, 71], [-259, 36], [-282, -18], [-268, -71], [-218, -114],
];
/**
 * The trailhead, laid out in the highway's frame where it passes: `a` along
 * the highway (east-south-east), `b` away from it (north-north-west, toward
 * the tower). The drive leaves the highway at a right angle into a lot of
 * 90° stalls either side of an aisle; the trail leaves its far end.
 */
// `from`: the highway's half-width plus roads.cornerRadius, so the lot starts where the drive's rounded corners end (no stretch of drive between).
const TH = { o: [107, 54] as Vec2, d: [0.8, -0.6] as Vec2, a: 76, from: 9.8, to: 38, width: 18, aisle: 7 };
/** Barriers stand this far out from the lot's asphalt edge, behind its curb. */
const TH_BARRIER = 1.3;
const thAt = (a: number, b: number): Vec2 => [r1(TH.o[0] + TH.d[0] * a + TH.d[1] * b), r1(TH.o[1] + TH.d[1] * a - TH.d[0] * b)];
/** Away from the highway (into the lot), and back toward it. */
const TH_IN: Vec2 = [TH.d[1], -TH.d[0]];
const TH_OUT: Vec2 = [-TH.d[1], TH.d[0]];
const LOT: Vec2 = thAt(TH.a, (TH.from + TH.to) / 2);
/**
 * The lot's level ground, in two parts. LOT_CUT eases the hill's foot down to the lot before the paths are
 * laid, so the trail's smoothed profile starts at the lot's level and climbs away gently (a wider pad cut a
 * steep scarp into the lookout hill). LOT_PAD then levels the lot itself after the paths, so the trail's
 * profile cannot dip its far edge where it leaves. Both sit at the lot's height (set below).
 */
const LOT_CUT = { center: thAt(TH.a, 26), radius: 40, falloff: 0.5 };
const LOT_PAD = { center: thAt(TH.a, 24), radius: 32, falloff: 0.5, overPaths: true };
/** From the highway's centreline to the lot. */
const LOT_DRIVE: Vec2[] = [thAt(TH.a, 0), thAt(TH.a, TH.from)];
/**
 * The trail (map-1, the dashed line): west from the trailhead lot, then about
 * 1.3 turns clockwise (on the north-up map) up the tower hill. Its radius
 * shrinks with angle so the grade stays walkable, and wanders in and out on a
 * few slow waves (faded out at both ends) so it is not a perfect spiral.
 */
const SPIRAL = { startDeg: 104, turnDeg: 560, rFrom: 127, rTo: 15, stepDeg: 8 };
/** Radius waves: amplitude (m), waves over the whole climb, phase. */
const WANDER = [
  { amp: 11, waves: 2.2, phase: 0.6 },
  { amp: 4.5, waves: 5.3, phase: 2.0 },
  { amp: 2, waves: 11.7, phase: 4.1 },
];
const spiralAt = (deg: number): Vec2 => {
  const t = (deg - SPIRAL.startDeg) / SPIRAL.turnDeg;
  let r = SPIRAL.rFrom + (SPIRAL.rTo - SPIRAL.rFrom) * t;
  // Fade the wander out at the trailhead and as the radius closes on the summit.
  const env = Math.sin(Math.PI * Math.min(1, t)) * Math.min(1, (1 - t) * 3);
  for (const w of WANDER) r += w.amp * env * Math.sin(w.waves * Math.PI * 2 * t + w.phase);
  const a = (deg * Math.PI) / 180;
  return [r1(TOWER[0] + Math.cos(a) * r), r1(TOWER[1] + Math.sin(a) * r)];
};
// It starts just inside the lot's far end and runs straight out through the curb's opening before it bends west.
const TRAIL: Vec2[] = [thAt(TH.a, TH.to - 1), thAt(TH.a, TH.to + 5), [134, -28.5], [122, -31], [104, -37]];
for (let d = SPIRAL.startDeg; d <= SPIRAL.startDeg + SPIRAL.turnDeg + 1e-6; d += SPIRAL.stepDeg) TRAIL.push(spiralAt(d));
/** A bench on the trail's lake side where the lake opens up below it, `at` m along the trail. */
const TRAIL_BENCH = { at: 165, gap: 1.4 };
const BEETLE: { center: Vec2; radii: Vec2 } = { center: [-111, -182], radii: [72, 42] };
const BIG_MEADOW: { center: Vec2; radii: Vec2 } = { center: [-225, 155], radii: [72, 28] };
/** The fire finder's trigger: its centre this high over the cab floor (the map table), reached from this near (m). */
const FINDER = { up: 1.0, reach: 1.6 };
/** Toward the town and the fire site from the lookout, for the sparse view corridor down the hill. */
const VIEW = { from: 140, to: 200, near: 22, far: 175, density: 0.12 };

function trailMap() {
  const patches = [
    { kind: 'raise', center: TOWER, radius: TOWER_HILL.base.radius, amount: TOWER_HILL.base.amount },
    { kind: 'raise', center: TOWER, radius: TOWER_HILL.cone.radius, amount: TOWER_HILL.cone.amount },
    { kind: 'raise', center: LAKE_CENTRE, radius: 175, amount: -4 },
    // The hill's west flank eases down to the lake shore (without it the shore cuts a bank into the hill).
    { kind: 'raise', center: LAKESIDE_DIP.center, radius: LAKESIDE_DIP.radius, amount: LAKESIDE_DIP.amount },
    { kind: 'raise', center: [-200, -250], radius: 110, amount: 14 },
    { kind: 'raise', center: [250, 230], radius: 120, amount: 10 },
    { kind: 'flatten', center: TOWER, radius: TOWER_PAD.radius, falloff: TOWER_PAD.falloff, overPaths: true },
    { kind: 'flatten', ...LOT_CUT },
    { kind: 'flatten', ...LOT_PAD },
  ];
  const paths = [
    path('trail_main', TRAIL, WIDTH.trail, 'dirt', { smooth: TRAIL_SMOOTH, look: 'footpath' }),
    path('lot_trailhead', [thAt(TH.a, TH.from), thAt(TH.a, TH.to)], TH.width, 'paved', { parking: { aisle: TH.aisle } }),
    path('lot_drive', LOT_DRIVE, WIDTH.street, 'paved', { lines: false }),
  ];
  // The view corridor: a sparse oak meadow down the tower hill toward the lake, the town and the fire site.
  const wedge: Vec2[] = [];
  for (let i = 0; i <= 8; i++) {
    const a = ((VIEW.from + ((VIEW.to - VIEW.from) * i) / 8) * Math.PI) / 180;
    wedge.push([r1(TOWER[0] + Math.cos(a) * VIEW.far), r1(TOWER[1] + Math.sin(a) * VIEW.far)]);
  }
  for (const d of [VIEW.to, VIEW.from]) wedge.push([r1(TOWER[0] + Math.cos((d * Math.PI) / 180) * VIEW.near), r1(TOWER[1] + Math.sin((d * Math.PI) / 180) * VIEW.near)]);
  const zones = [
    zone('woodland', LAKE_WOODS, SPECIES, 0.55, 300),
    zone('forest_se', ellipse([200, 210], [160, 120]), SPECIES, 0.95, 301),
    zone('forest_sw', ellipse([-200, 260], [140, 70]), SPECIES, 0.85, 302),
    zone('forest_ne', ellipse([260, -190], [80, 150]), SPECIES, 0.85, 303),
    zone('forest_nw', ellipse([-210, -260], [130, 70]), SPECIES, 0.9, 304),
    zone('hill_forest', ellipse(TOWER, [140, 125]), HILL_SPECIES, 0.8, 305, 0.3),
    zone('beetle_kill', ellipse(BEETLE.center, BEETLE.radii, 14, -0.15), PINE_SPECIES, 0.45, 306),
    zone('meadow_trailhead', [[-30, 10], [60, -10], [150, -50], [215, -10], [190, 60], [100, 110], [-30, 130]], MEADOW_SPECIES, 0.07, 307),
    zone('meadow_big', ellipse(BIG_MEADOW.center, BIG_MEADOW.radii), MEADOW_SPECIES, 0.015, 308),
    zone('meadow_lookout_view', wedge, MEADOW_SPECIES, VIEW.density, 309),
  ];
  const props = [
    { id: 'tower_1', type: 'lookoutTower', position: [TOWER[0], 0, TOWER[1]], rotationY: r3(facing(TRAIL[TRAIL.length - 2][0] - TOWER[0], TRAIL[TRAIL.length - 2][1] - TOWER[1])), scale: 1 },
  ];
  // The trailhead: a stop sign at the drive's mouth (on the right driving out), log barriers round the
  // lot (open where the trail leaves), and a bin by the gap.
  const half = TH.width / 2;
  props.push(model('trailhead_stop', 'sign_stop', thAt(TH.a - WIDTH.street / 2 - 1.3, WIDTH.highway / 2 + 3.5), facing(...TH_IN)));
  const LOG = 4.2;
  let logs = 0;
  const log = (at: Vec2, along: Vec2) => props.push(model(`trailhead_log_${++logs}`, 'log_barrier', at, facing(...along)));
  for (const side of [-1, 1]) for (let b = TH.from + 1.2 + LOG / 2; b + LOG / 2 <= TH.to + 0.6; b += LOG + 0.2) log(thAt(TH.a + side * (half + TH_BARRIER), b), TH_IN);
  for (const off of [-8.2, -4, 4, 8.2]) log(thAt(TH.a + off, TH.to + TH_BARRIER), TH.d);
  props.push(model('trailhead_bin', 'trash_bin', thAt(TH.a + 3.6, TH.to + TH_BARRIER + 1.6), facing(...TH_OUT)));
  // The cab's furniture, placed with the tower (its own prop, so a scene can swap it).
  props.push({ ...props[0], id: 'tower_1_cab', type: 'lookoutInterior', params: { interior: true } });
  const lk = config.buildings.lookout;
  const towerRot = props[0].rotationY as number;
  const toWorld = ([lx, lz]: Vec2): Vec2 => [lx * Math.cos(towerRot) + lz * Math.sin(towerRot), -lx * Math.sin(towerRot) + lz * Math.cos(towerRot)];
  const towerAt = (l: Vec2): Vec2 => {
    const [x, z] = toWorld(l);
    return [TOWER[0] + x, TOWER[1] + z];
  };
  // The cab's furniture and kitchen (the Cartoon Office and Food packs): model props on the cab floor.
  (lk.interior.models as { model: string; at: Vec2; turn: number; y?: number }[]).forEach((o, i) => {
    const [x, z] = towerAt(o.at);
    props.push({ id: `tower_1_${o.model.replace(/^[a-z]+_/, '')}_${i + 1}`, type: 'model', position: [r3(x), r3(lk.deckHeight + (o.y ?? 0)), r3(z)], rotationY: r3(towerRot + o.turn), scale: 1, params: { model: o.model, interior: true } });
  });
  const dressing = {
    areas: [
      offTheTrail(areaTemplate('summit', TOWER)),
      offTheTrail(areaTemplate('summit_core', TOWER)),
      offTheTrail({ ...areaTemplate('lakeside', [-60, 60]), radius: 80 }),
      {
        id: 'beetle_snags', center: BEETLE.center, radius: 60, seed: 61,
        layers: [
          { models: { snag: 1 }, clusters: 14, perCluster: [1, 3], spread: 10, scale: [0.9, 1.3], spacing: 6 },
          { models: { grassWispy: 3, grassTall: 1 }, clusters: 30, perCluster: [3, 7], spread: 3, scale: [0.45, 0.75], pathMargin: 0.1 },
        ],
      },
    ],
    paths: [
      pathTemplate('summit_steps'),
      pathTemplate('trail_flowers'),
      pathTemplate('trail_pebbles'),
      pathTemplate('shore_reeds'),
      pathTemplate('shore_stones'),
      ...LAKEBED,
    ],
  };
  // On the catwalk, mid-way along the side that faces the view best (the corner posts stay out of the middle of the frame).
  const catwalkMid = (lk.cabHalf + lk.deckHalf) / 2;
  const catwalk = (to: Vec2): Vec2 => {
    const dx = to[0] - TOWER[0], dz = to[1] - TOWER[1];
    let best: Vec2 = [0, 0], dot = -Infinity;
    for (const side of [[1, 0], [-1, 0], [0, 1], [0, -1]] as Vec2[]) {
      const [ax, az] = toWorld(side);
      const d = ax * dx + az * dz;
      if (d > dot) [dot, best] = [d, [ax, az]];
    }
    return [TOWER[0] + best[0] * catwalkMid, TOWER[1] + best[1] * catwalkMid];
  };
  /** Eye height on the catwalk above the ground at the tower (the pad is level). */
  const LOOKOUT_EYE = lk.deckHeight + EYE;
  // Up and down the tower by interaction (the stair is shut for now): at the gate, E climbs to the catwalk; at the stair head, E climbs down.
  const L = lookoutLayout(lk);
  const mid = (b: { min: number[]; max: number[] }): Vec2 => [(b.min[0] + b.max[0]) / 2, (b.min[2] + b.max[2]) / 2];
  const gate = mid(L.gate);
  const outward: Vec2 = [-L.flights[0].dir[0], -L.flights[0].dir[1]];
  const at = (l: Vec2) => towerAt(l).map(r3);
  const enter = at([gate[0] + outward[0] * 0.4, gate[1] + outward[1] * 0.4]);
  const base = at([gate[0] + outward[0] * 3.4, gate[1] + outward[1] * 3.4]);
  // On the catwalk at the stair head, between the opening and the railing, facing along the catwalk.
  const top = L.flights[L.flights.length - 1];
  const head: Vec2 = [top.to[0], top.to[2]];
  const past = (lk.deckHalf - (head[0] * top.dir[0] + head[1] * top.dir[1])) / 2;
  const arrive = at([head[0] + top.dir[0] * past, head[1] + top.dir[1] * past]);
  const exit = at([head[0] - top.dir[0] * 0.1, head[1] - top.dir[1] * 0.1]);
  const [ax, az] = toWorld(top.dir as Vec2);
  const finderSpot = (lk.interior.furniture as { kind: string; at: Vec2 }[]).find((f) => f.kind === 'firefinder')!.at;
  const finder = at(finderSpot);
  // A quarter turn left of the way the stair climbs: along the catwalk, toward the door.
  const climbYaw = r3(Math.atan2(-ax, -az) + Math.PI / 2);
  const markers = [
    spawn('trail_spawn', thAt(TH.a - 1.5, TH.to - 6), TOWER),
    { id: 'tower_top', kind: 'arrival', position: [arrive[0], lk.deckHeight, arrive[1]], rotationY: climbYaw },
    { id: 'tower_base', kind: 'arrival', position: [base[0], 0, base[1]], rotationY: r3(towerRot + Math.PI) },
  ];
  const triggers = [
    { id: 'tower_climb', shape: 'sphere', position: [enter[0], 1, enter[1]], size: [2.5], tags: ['interact', 'goto:tower_top', 'prompt:Climb up'] },
    { id: 'tower_descend', shape: 'sphere', position: [exit[0], lk.deckHeight + 0.6, exit[1]], size: [2], tags: ['interact', 'goto:tower_base', 'prompt:Climb down'] },
    // Standing at the fire finder (the middle of the cab), looking at its map table, E puts you at its sights.
    { id: 'tower_firefinder', shape: 'sphere', position: [finder[0], lk.deckHeight + FINDER.up, finder[1]], size: [FINDER.reach], tags: ['interact', 'use:firefinder', 'prompt:Use the fire finder'] },
  ];
  const views = [
    view('lookout', catwalk(TOWN_CENTRE), TOWN_CENTRE, LOOKOUT_EYE),
    view('lookout_fire', catwalk(FIRE_SITE), FIRE_SITE, LOOKOUT_EYE),
    view('lookout_lake', catwalk(LAKE_CENTRE), LAKE_CENTRE, LOOKOUT_EYE),
    view('lookout_cab', towerAt([-1.1, -1.3]), towerAt([1.4, 2.4]), LOOKOUT_EYE),
    view('lookout_cab_desk', towerAt([-0.2, 1.3]), towerAt([0.8, -2.6]), LOOKOUT_EYE),
    view('lookout_cab_kitchen', towerAt([1.7, 0.5]), towerAt([-2.6, -0.4]), LOOKOUT_EYE),
    view('lookout_cab_table', towerAt([0.9, -1.0]), towerAt([-0.1, 2.6]), LOOKOUT_EYE),
    { id: 'lookout_firefinder', cam: [...view('', towerAt([0.85, 0.7]), towerAt([0, 0]), LOOKOUT_EYE).cam, -38] },
    view('lookout_stair', towerAt([lk.deckHalf - 0.4, lk.deckHalf - 0.4]), towerAt([(L.hatch.min[0] + L.hatch.max[0]) / 2 - 1, (L.hatch.min[2] + L.hatch.max[2]) / 2]), LOOKOUT_EYE),
    view('lookout_door', towerAt([L.flights[L.flights.length - 1].to[0] + 0.4, L.flights[L.flights.length - 1].to[2] + 0.1]), towerAt([L.doorCentre[0] - 1.5, L.doorCentre[1] - 1.0]), LOOKOUT_EYE),
    view('lookout_tower', towerAt([14, 16]), towerAt([0, 0]), 9),
    view('lookout_gate', towerAt([gate[0] + outward[0] * 3.4, gate[1] + outward[1] * 3.4]), towerAt(gate)),
    view('summit', [TOWER[0] - 10, TOWER[1] + 6], LAKE_CENTRE),
    view('trail', TRAIL[8], LAKE_CENTRE),
    view('trailhead', thAt(TH.a + 2, TH.from + 1), TOWER),
    view('trailhead_drive', thAt(TH.a + 20, -6), thAt(TH.a, TH.to)),
    view('lake_shore', LAKE_SHORE_VIEW, [-230, -20]),
    view('beetle_kill', [BEETLE.center[0] + 40, BEETLE.center[1] + 30], BEETLE.center),
    view('lake_east', [-110, 80], [-230, -60]),
  ];
  return { patches, paths, zones, props, dressing, markers, triggers, lake: LAKE, views };
}

// ================================================================ map 3: fire camp

const FIRE_SITE: Vec2 = [-398, -263];
const TURNAROUND: { center: Vec2; r: number } = { center: [-397.5, -247], r: 9.5 };
/** The cabin by the fire road (the log cabin model, its front door east to its yard and drive). */
const CABIN: Vec2 = [-452, -154];
/** The cabin at the end of the fire road, beside the turnaround, its front (east) wall to the loop. */
const LANDING_CABIN: Vec2 = [-417, -240];
/**
 * The fire engine's spots: on the turnaround, and down on the dried lakebed by the west shore's water (drafting),
 * beside the dock: the lake has dropped (config.height.lakeDrawdown), so engines drive down the bed to reach it.
 */
const ENGINE_LANDING: Vec2 = [-388, -247];
const ENGINE_LAKE: Vec2 = [-260, -28];
/**
 * Up the fire road short of the landing, nose to the fire site (the extra "Fire on the Hill",
 * src/data/scenes/fire-on-the-hill.json, starts here with the player beside it, `STAGING_PLAYER`).
 */
const ENGINE_STAGING: Vec2 = [-402, -168];
const STAGING_PLAYER: Vec2 = [-396.5, -166];
/** The landing's level ground, under the turnaround and the landing cabin. */
const LANDING_PAD = { center: [-404, -242] as Vec2, radius: 40, falloff: 0.35, height: 9 };
/** The knoll the fire site stands on, just north of the landing. */
const FIRE_KNOLL = { center: [-392, -277] as Vec2, radius: 28, amount: 6 };
/**
 * The lake road: off the fire road, east through the woods and down the bank to a pull-out on the old shore,
 * where the water used to come (the lake's outline is its old high-water line).
 */
const LAKE_ROAD: Vec2[] = [[-408.6, -2], [-386, -7], [-362, -3], [-342, -8], [-322, -11], [-305, -13], [-293.5, -14]];
/** Where the lake road comes down the bank to the old west shore: the ground eased down (a raise patch below 0). */
const WEST_BANK_DIP = { center: [-312, -13] as Vec2, radius: 65, amount: -8 };
/** On the old shore, the dried bed below it: a pad along the rim, the road coming into its west side. */
const LAKE_PULLOUT: Vec2[] = [[-291, -24], [-291, -6]];
/**
 * The old dock, on from the pull-out's east side over what is now mud (its piles reaching down to the bed), and the
 * staff gauge by its end, stained up to the old line (its base `stain` m under it).
 */
const LAKE_DOCK = { at: [-285.3, -15] as Vec2, length: 18, pileDepth: 3 };
const LAKE_GAUGE = { at: [-267.6, -13.3] as Vec2, height: 2.8, stain: 1.85 };
/** The cabin's yard: a bare dirt pad off its front (east) wall, which the drive comes into. */
/** The bare pad under each log cabin (m square): its floor's footprint (config.town.logCabin.floor, grown). */
const CABIN_FLOOR = 6.6;
const CABIN_YARD: Vec2[] = [[-441.5, -160.5], [-441.5, -148]];
/**
 * The dried lakebed, all round between the old shore and the water (offsets inward, from the old shoreline;
 * dressed near each play area): the drowned trees' grey snags poking from the mud, rocks the water used to
 * hide, and a few weeds.
 */
const LAKEBED = [
  { id: 'lakebed_snags', path: '@lake', seed: 71, from: 0, to: 1, spacing: 16, offset: [-22, -5], chance: 0.55, models: { snag: 1 }, scale: [0.4, 0.65], sink: 0.5, pathMargin: 1.5 },
  { id: 'lakebed_stones', path: '@lake', seed: 72, from: 0, to: 1, spacing: 4, offset: [-24, -2], chance: 0.6, models: { pebble: 3, granite: 1 }, scale: [0.6, 1.5], sink: 0.15, pathMargin: 0.5 },
  { id: 'lakebed_weeds', path: '@lake', seed: 73, from: 0, to: 1, spacing: 2.2, offset: [-20, -3], chance: 0.35, models: { grassWispy: 1 }, scale: [0.35, 0.6], pathMargin: 0.3 },
];
/** The lake road's grade is evened out over this many metres. */
const LAKE_ROAD_SMOOTH = 70;
/** The fire camp's woods (its square before play areas). */
const FIRE_WOODS = { minX: -700, maxX: -300, minZ: -280 };

function fireCamp() {
  const road: Vec2[] = [...FIRE_ROAD, [-397.5, TURNAROUND.center[1] + TURNAROUND.r]];
  const loop: Vec2[] = [];
  for (let i = 0; i <= 8; i++) {
    const a = Math.PI / 2 + (i / 8) * Math.PI * 2;
    loop.push([TURNAROUND.center[0] + Math.cos(a) * TURNAROUND.r, TURNAROUND.center[1] + Math.sin(a) * TURNAROUND.r]);
  }
  const patches = [
    { kind: 'raise', center: [-477, -124], radius: 55, amount: 4 },
    { kind: 'flatten', center: [-455, -153], radius: 26, falloff: 0.5 },
    // The landing at the road's end (the turnaround and the cabin beside it): levelled with a long, gentle
    // falloff into the natural grade, so the road runs onto it rather than up a ramp to a plateau.
    { kind: 'flatten', ...LANDING_PAD },
    // A low knoll under the fire site, past the landing (after its pad, so it stays), so the site shows against the hill from the lookout.
    { kind: 'raise', ...FIRE_KNOLL },
    // The bank above the west shore eased down, so the lake road comes down it to the old shore at a gentle grade.
    { kind: 'raise', ...WEST_BANK_DIP },
  ];
  const paths = [
    path('fire_road', road, WIDTH.fireRoad, 'gravel', { look: 'stony' }),
    path('turnaround', loop, 5, 'gravel', { look: 'stony' }),
    path('cabin_yard', CABIN_YARD, 12, 'dirt', { look: 'yard' }),
    path('cabin_drive', [[-438, -153], [-425, -152.5], [-404, -150]], WIDTH.track, 'dirt', { look: 'grassy' }),
    // Under each log cabin, so no grass grows up through its floor (seen through its open door, config.town.logCabin.door).
    ...([['cabin_floor', CABIN], ['landing_cabin_floor', LANDING_CABIN]] as [string, Vec2][]).map(([id, at]) =>
      path(id, [[at[0] - CABIN_FLOOR / 2, at[1]], [at[0] + CABIN_FLOOR / 2, at[1]]], CABIN_FLOOR, 'dirt', { look: 'yard', markings: false }),
    ),
    path('lake_road', LAKE_ROAD, WIDTH.lakeRoad, 'dirt', { smooth: LAKE_ROAD_SMOOTH, look: 'grassy' }),
    path('lake_pullout', LAKE_PULLOUT, 11, 'dirt', { look: 'yard' }),
  ];
  const zones = [
    // Thick forest up the hill; along the highway the valley's open woodland (world.json) carries on.
    zone('forest', [[FIRE_WOODS.minX, FIRE_WOODS.minZ], [FIRE_WOODS.maxX, FIRE_WOODS.minZ], [FIRE_WOODS.maxX, 40], [FIRE_WOODS.minX, 40]], SPECIES, 0.85, 400),
    zone('cabin_clearing', ellipse([-461, -153], [34, 23], 14), MEADOW_SPECIES, 0.02, 401),
    zone('landing_clearing', ellipse([-398, -244], [26, 26], 12), MEADOW_SPECIES, 0.03, 402),
    zone('fire_clearing', ellipse(FIRE_SITE, [16, 13], 10), MEADOW_SPECIES, 0, 403),
    // Open oak ground where the lake road comes down to the old west shore.
    zone('west_shore', ellipse([-300, -15], [40, 48], 14), MEADOW_SPECIES, 0.06, 404),
  ];
  const props = [
    // The log cabins (models face +Z: a quarter turn brings their doors to the east).
    model('cabin', 'log_cabin', CABIN, Math.PI / 2),
    model('landing_cabin', 'log_cabin', LANDING_CABIN, Math.PI / 2),
    // At the fire road's mouth: a stop sign for the way out (south, on the west side) and a rough-road warning for the way in.
    model('fire_road_stop', 'sign_stop', [-404.6, 96], Math.PI),
    model('fire_road_rough', 'sign_rough_road', [-396.2, 86], 0),
    // Left high and dry: the dock runs east from the pull-out; the gauge's board faces back along it.
    { id: 'lake_dock', type: 'dock', position: [LAKE_DOCK.at[0], 0, LAKE_DOCK.at[1]], rotationY: r3(Math.PI / 2), scale: 1, params: { length: LAKE_DOCK.length, pileDepth: LAKE_DOCK.pileDepth, seed: 7 } },
    { id: 'lake_gauge', type: 'lakeGauge', position: [LAKE_GAUGE.at[0], 0, LAKE_GAUGE.at[1]], rotationY: r3(-Math.PI / 2), scale: 1, params: { height: LAKE_GAUGE.height, stain: LAKE_GAUGE.stain } },
  ];
  const dressing = {
    areas: [offTheTrail({ ...areaTemplate('lakeside', [-285, -15]), id: 'lakeside_west', radius: 70 })],
    // The whole shoreline; only the stretch near the play area is dressed (config.world.detailMargin).
    paths: [pathTemplate('shore_reeds'), pathTemplate('shore_stones'), ...LAKEBED],
  };
  // The player starts on the highway at the fire road's mouth. Spots for the fire engine: on the
  // turnaround's east side, nose to the fire site; on the lake's west shore, its back (the pump
  // panel and the suction intake) to the water for drafting.
  const markers = [
    spawn('camp_spawn', [-392, 100], [-404, 60]),
    vehicleSpot('engine_landing', ENGINE_LANDING, [ENGINE_LANDING[0], FIRE_SITE[1]]),
    vehicleSpot('engine_lake', ENGINE_LAKE, [ENGINE_LAKE[0] - 10, ENGINE_LAKE[1]]),
    vehicleSpot('engine_staging', ENGINE_STAGING, [-400.5, -200]),
  ];
  const views = [
    view('junction', [-380, 112], [-405, 40]),
    view('lake_road', [-395, -5], [-300, -15]),
    view('lake_pullout', [-292, -12], [-160, -10]),
    view('west_shore', [-300, -26], [-200, 0]),
    view('lake_dock', [-289, -4], [-262, -16]),
    view('lake_gauge', [-271.5, -12.2], LAKE_GAUGE.at),
    view('road_in', [-408, -60], [-400, -200]),
    view('cabin', [-418, -152], CABIN),
    view('landing', [-388, -252], LANDING_CABIN),
    view('fire_site', [-385, -275], TOWER),
    // The fire engine parked at each spot (the view opens with ?engine=).
    { ...view('engine_landing', [-377, -239], ENGINE_LANDING), engine: 'engine_landing' },
    { ...view('engine_lake', [-273, -36], ENGINE_LAKE), engine: 'engine_lake' },
    // Where "Fire on the Hill" starts: beside the engine, looking up the road to the fire.
    { ...view('engine_staging', STAGING_PLAYER, FIRE_SITE), engine: 'engine_staging' },
  ];
  const triggers = [
    { id: 'fire_site', shape: 'sphere', position: [FIRE_SITE[0], 1, FIRE_SITE[1]], size: [14], tags: ['fireSite'] },
  ];
  return { patches, paths, zones, props, dressing, markers, triggers, views };
}

// ================================================================ map 2: town

/**
 * Main Street is the highway's stretch through town (east-west): wider, with
 * curbed sidewalks, its middle a strip of stores. Residential streets curve
 * off it to the north and south, with a cross lane and side courts, and end
 * in cul-de-sacs ringed by houses. East of town a dirt farm road leaves the
 * highway north for the barn.
 */
/** Where Main Street takes over from the highway (x), west and east. */
const MAIN_FROM = -1100, MAIN_TO = -700;
const WIDTH_TOWN = { main: 10, mainWalk: 3, side: 6.5, sideWalk: 1.6, drive: 3.2, farm: 4.2 };
/** Street furniture keeps this far (m) along a street past its parent's sidewalk: clear of the rounded curb corner (config.roads.cornerRadius) and the crosswalk. */
const CORNER_CLEAR = 9;
/** Cul-de-sac turnaround radius (asphalt, m). */
const CUL_R = 11;
/** The store strip: Main Street between these x, on its north and south sides. */
const STRIP = { north: [-958, -768] as Vec2, south: [-1030, -768] as Vec2 };
/** The fire station (prop type firehouse, src/world/props/firehouseLayout.ts): its footprint's centre; it faces Main Street (+z). */
const FIRE_STATION: Vec2 = [-1040, 71.7];
/** The ground east of the fire station: the training yard, kept clear of houses and trees. */
const FIRE_YARD: Vec2[] = [[-1027, 35], [-987.5, 35], [-987.5, 90], [-1027, 90]];
/**
 * The training yard (docs/maps.md#the-fire-station-and-training-ground), behind and beside the hall: a small
 * concrete pad off its side door (`pad`: from x to x along z, width), the hydrant at the pad's north edge with
 * benches beside it, the burn pit (a bare yard with the plywood burn prop, drums and pallets) a stream's throw
 * north of the hydrant, the drill tower in the back corner, a hose rack, and a post-and-rail fence round the
 * back and east side (`fence`: x west, x east, z north, z of the east side's front end). The front, on Main
 * Street, is open.
 */
const TRAINING = {
  pad: { x: [-1026.9, -1003] as Vec2, z: 70, width: 12 },
  hydrant: [-1010, 62.4] as Vec2,
  benches: [[-1020, 61.8], [-1016, 61.8]] as Vec2[],
  burnPit: { x: [-1021, -1004] as Vec2, z: 47, width: 13 },
  propHouse: [-1009, 44.5] as Vec2,
  drillTower: [-996, 44] as Vec2,
  hoseRack: [-1023, 57] as Vec2,
  fence: { x: [-1026.6, -988.5] as Vec2, z: [37.5, 80] as Vec2 },
  /**
   * Where Hank stands (src/data/scenes/orientation.json): in the empty bay, looking out at the street; then in its
   * open door, a step behind Dani's shoulder as they look out at the hills (he is moved there out of their sight).
   */
  hank: { bay: [-1037.7, 76.6] as Vec2, door: [-1038.6, 79.4] as Vec2 },
};
/** Beside the fire station's yard: a church on Main Street east of it, the town's water tower behind its back fence. */
const CHURCH: Vec2 = [-972, 70];
const WATER_TOWER: Vec2 = [-1008, 26];
/** The farm north-east of town: the barn at the end of the farm road, in its paddock. */
const BARN: Vec2 = [-688, -84];
const PADDOCK: Vec2[] = [[-742, -130], [-648, -130], [-648, -38], [-742, -38]];

/** Main Street's centreline z at x (the highway's polyline). */
function mainZ(x: number): number {
  for (let i = 0; i < HIGHWAY.length - 1; i++) {
    const [ax, az] = HIGHWAY[i], [bx, bz] = HIGHWAY[i + 1];
    if (x >= ax && x <= bx) return az + ((x - ax) / (bx - ax)) * (bz - az);
  }
  throw new Error(`x ${x} is off the highway`);
}
const onMain = (x: number): Vec2 => [x, r1(mainZ(x))];
/** Main Street and the highway on either side of it (the highway's points, split). */
const MAIN_STREET: Vec2[] = [onMain(MAIN_FROM), ...HIGHWAY.filter(([x]) => x > MAIN_FROM && x < MAIN_TO), onMain(MAIN_TO)];
const HIGHWAY_WEST: Vec2[] = [...HIGHWAY.filter(([x]) => x < MAIN_FROM), onMain(MAIN_FROM)];
const HIGHWAY_EAST: Vec2[] = [onMain(MAIN_TO), ...HIGHWAY.filter(([x]) => x > MAIN_TO + 20)];

/**
 * Residential streets: from where they leave their parent street (`from`) to
 * their end, or to the street they join (`to`); `cul` ends in a cul-de-sac.
 * town() snaps each end onto its parent and runs the street out of it at a
 * right angle, straight for a stretch, before its own curve (so the junction's
 * rounded curbs, junctions.ts, sit on straight road).
 */
const STREETS: Record<string, { from: string; to?: string; pts: Vec2[]; cul?: boolean }> = {
  // North of Main Street.
  cedar_ct: { from: 'main_street', pts: [onMain(-1078), [-1080, 50], [-1076, 12], [-1070, -16]], cul: true },
  elm_st: { from: 'main_street', pts: [onMain(-905), [-906, 40], [-912, 12], [-922, -12], [-938, -32], [-958, -50], [-984, -63], [-1014, -70]], cul: true },
  elm_ct: { from: 'elm_st', pts: [[-913, 12], [-956, 18], [-986, 14]], cul: true },
  // Behind the church, on the ground the fire station's training yard once took.
  hazel_ct: { from: 'elm_st', pts: [[-907, 54], [-932, 50], [-954, 40]], cul: true },
  maple_st: { from: 'main_street', pts: [onMain(-830), [-829, 40], [-822, -4], [-804, -44], [-784, -86]], cul: true },
  birch_ln: { from: 'elm_st', to: 'maple_st', pts: [[-936, -31], [-908, -52], [-891, -58], [-873, -60], [-855, -58], [-838, -52], [-809, -34]] },
  aspen_ct: { from: 'birch_ln', pts: [[-874, -60], [-875, -90], [-874, -116]], cul: true },
  // South of Main Street.
  oak_st: { from: 'main_street', pts: [onMain(-985), [-986, 130], [-992, 160], [-1006, 186], [-1028, 204], [-1052, 214]], cul: true },
  oak_ct: { from: 'oak_st', pts: [[-992, 158], [-952, 168], [-916, 170]], cul: true },
  pine_st: { from: 'main_street', pts: [onMain(-880), [-880, 140], [-873, 190], [-861, 234], [-852, 266]], cul: true },
  pine_ct: { from: 'pine_st', pts: [[-876, 176], [-830, 170], [-800, 169]], cul: true },
  willow_ct: { from: 'main_street', pts: [onMain(-768), [-766, 140], [-758, 176], [-750, 204]], cul: true },
};
let streetsJoined = false;
/** A street runs straight this far (m) past its parent's asphalt before its own curve, so the junction piece sits square. */
const STRAIGHT_OUT = 13;
/** Spacing (m) of the points easing a street from its straight into its authored curve. */
const BLEND_STEP = 9;
/** The farm road: off the highway just east of town, north across the fields to the farmyard (town() adds its last point, in the yard). */
const FARM_ROAD: Vec2[] = [[-680, r1(mainZ(-680))], [-681, 70], [-684, 30], [-687, -12]];
/** The farmyard: a pad along the barn's front, `gap` m out from it, `depth` m deep and `length` m along it. */
const FARMYARD = { gap: 0.8, depth: 14, length: 22 };

/** A town model's bounding box in metres (from its file under public/models/town/; KayKit at config.town.kaykitScale). */
const modelBoxes = new Map<string, { min: number[]; max: number[] }>();
function modelBox(name: string, kaykitScale: number) {
  const hit = modelBoxes.get(name);
  if (hit) return hit;
  const kaykit = name.startsWith('building_') || ['watertower', 'streetlight', 'bench', 'firehydrant', 'trash_A', 'dumpster', 'box_A', 'bush', 'trafficlight_C'].includes(name) || name.startsWith('car_');
  let json: { accessors: { min?: number[]; max?: number[] }[]; meshes: { primitives: { attributes: { POSITION: number } }[] }[]; nodes: { mesh?: number; translation?: number[] }[] };
  if (kaykit) json = JSON.parse(readFileSync(`${root}public/models/town/kaykit/${name}.gltf`, 'utf8'));
  else {
    const b = readFileSync(`${root}public/models/town/village/${name}.glb`);
    json = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString('utf8'));
  }
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const n of json.nodes) {
    if (n.mesh === undefined) continue;
    const t = n.translation ?? [0, 0, 0];
    for (const p of json.meshes[n.mesh].primitives) {
      const a = json.accessors[p.attributes.POSITION];
      for (let k = 0; k < 3; k++) {
        min[k] = Math.min(min[k], (a.min![k] + t[k]) * (kaykit ? kaykitScale : 1));
        max[k] = Math.max(max[k], (a.max![k] + t[k]) * (kaykit ? kaykitScale : 1));
      }
    }
  }
  const box = { min, max };
  modelBoxes.set(name, box);
  return box;
}

const HOUSE_MODELS: Record<string, number> = {
  cottage_red: 1, cottage_blue: 1, cottage_yellow: 1, cottage_stone: 0.7, cottage_dormer: 1, cottage_yellow_dormer: 1,
  cottage_green_porch: 1.2, cottage_teal_porch: 1.2, cottage_stone_porch: 0.8, townhouse_blue: 0.25, townhouse_brick: 0.25,
};
/** Store fronts: the 2-storey ones most, a few taller. */
const STORE_MODELS: Record<string, number> = {
  building_A_withoutBase: 4, building_B_withoutBase: 4, building_C_withoutBase: 0.8, building_D_withoutBase: 0.8,
  building_E_withoutBase: 0.6, building_F_withoutBase: 0.6, building_G_withoutBase: 0.6, building_H_withoutBase: 0,
};
/** How far a store's front (its awning) reaches over the sidewalk (m). */
const STORE_AWNING = 0.6;
const CARS = ['car_sedan', 'car_hatchback', 'car_stationwagon'];
function pick(weights: Record<string, number>): string {
  const total = Object.values(weights).reduce((a, b) => a + b, 0);
  let r = rand() * total;
  for (const [k, w] of Object.entries(weights)) if ((r -= w) <= 0) return k;
  return Object.keys(weights)[0];
}
const model = (id: string, name: string, at: Vec2, rot: number, scale = 1) => ({ id, type: 'model', position: [r1(at[0]), 0, r1(at[1])], rotationY: r3(rot), scale: r3(scale), params: { model: name } });
/** A decoration (christmas pack): `up` m above the ground, placed to the millimetre (a wreath hangs flush on a wall). */
const deco = (id: string, name: string, at: Vec2, rot: number, up = 0) => ({ id, type: 'model', position: [r3(at[0]), r3(up), r3(at[1])], rotationY: r3(rot), scale: 1, params: { model: name } });
/** The Christmas tree: its pot and ornaments, and its boughs (two models of one file, at the same spot). */
const xmasTree = (id: string, at: Vec2, rot: number, up = 0) => [deco(id, 'xmas_tree', at, rot, up), deco(`${id}_boughs`, 'xmas_tree_boughs', at, rot, up)];
/**
 * The fire station's decorations, in station space (FIRE_STATION; +Z toward Main Street). Wall things hang with
 * their back on the face named (their origin is on their back, at the bottom).
 */
const STATION_DECOR = {
  /** Wreaths on the three piers of the hall's front, `up` m to their bottom, just proud of the quoins. */
  pierWreaths: { x: [-0.82, 5.75, 12.33], up: 2.6, z: 8.56 },
  /** Garland along each bay door's casing header: pieces `step` m apart, on its face, hanging a little below it. */
  garland: { step: 0.98, pieces: 5, z: 8.67, up: 4.38 },
  /** A wreath on the quarters' front door. */
  doorWreath: { x: -3.9, z: 6.72, up: 1.2 },
  /** The tree in the empty bay's front corner (by the party wall), seen through the open door; presents under it. */
  tree: { at: [-0.33, 7.28] as Vec2, rot: 0.3 },
  gifts: [['xmas_gift_red', 0.45, 6.85, 0.4], ['xmas_gift_green', -0.95, 6.35, -0.2], ['xmas_gift_blue', 0.15, 6.2, 1.1]] as [string, number, number, number][],
  /** The crew's stockings on the party wall past the notice board. */
  stockings: { x: -1.17, z: [3.0, 3.55, 4.1], up: 1.25 },
  /** Cookies and milk on the workbench. */
  cookies: { at: [9.2, -7.8] as Vec2, up: 0.95 },
};
/** Main Street's lamps: a wreath on each pole, facing the road, `up` m to its bottom, `out` m from the pole's centre. */
const LAMP_WREATH = { up: 2.4, out: 0.13 };
/**
 * The church's tree, beside its front corner on the west (the lawn in front is too shallow, Main Street's sidewalk
 * close): `beside` m out from its west side, `back` m behind its front, presents on the street side of it.
 */
const CHURCH_TREE = { beside: 2.5, back: 1.3, gifts: [['xmas_gift_blue', 0.7, 0.9, 0.3], ['xmas_gift_red', -0.6, 1.0, -0.5]] as [string, number, number, number][] };

function inPolygon(poly: Vec2[], x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

function town(sampler: { height(x: number, z: number): number }, kaykitScale: number, spline: (pts: Vec2[], step: number) => Vec2[]) {
  const m = MAPS.town;
  const patches = [
    { kind: 'flatten', center: [-900, 80], radius: 300, falloff: 0.6 },
    { kind: 'flatten', center: FIRE_STATION, radius: 30, falloff: 0.5 },
    // The station's pad: dead level under the hall's floor slab, whatever the paths beside it do.
    { kind: 'flatten', center: FIRE_STATION, radius: 24, falloff: 0.72, overPaths: true },
  ];
  const sideOuter = WIDTH_TOWN.side / 2 + WIDTH_TOWN.sideWalk;
  if (!streetsJoined) {
    streetsJoined = true;
    const lineOf = new Map<string, { line: Vec2[]; half: number }>([['main_street', { line: spline(MAIN_STREET, 2), half: WIDTH_TOWN.main / 2 }]]);
    /** `rest` led out of `parent` at a right angle from the point on it nearest `start`. */
    const leadIn = (parent: string, start: Vec2, rest: Vec2[]): Vec2[] => {
      const { line, half } = lineOf.get(parent)!;
      let best = { d: Infinity, j: start, t: [1, 0] as Vec2 };
      for (let i = 0; i < line.length - 1; i++) {
        const [ax, az] = line[i], [bx, bz] = line[i + 1];
        const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz) || 1;
        const u = Math.max(0, Math.min(1, ((start[0] - ax) * dx + (start[1] - az) * dz) / (len * len)));
        const j: Vec2 = [ax + dx * u, az + dz * u];
        const d = Math.hypot(start[0] - j[0], start[1] - j[1]);
        if (d < best.d) best = { d, j, t: [dx / len, dz / len] };
      }
      if (best.d > 8) throw new Error(`town: a street starting at ${start} is ${best.d.toFixed(1)} m off ${parent}`);
      const { j } = best;
      let n: Vec2 = [-best.t[1], best.t[0]];
      if ((rest[0][0] - j[0]) * n[0] + (rest[0][1] - j[1]) * n[1] < 0) n = [-n[0], -n[1]];
      const straight = half + STRAIGHT_OUT;
      const out = (k: number): Vec2 => [r1(j[0] + n[0] * k), r1(j[1] + n[1] * k)];
      const kept = rest.filter((p) => (p[0] - j[0]) * n[0] + (p[1] - j[1]) * n[1] > straight + 4);
      // Ease from the straight into the authored curve: a Hermite curve leaving along the straight and
      // arriving heading on toward the next authored point, so the street has no kink where they meet.
      const p0 = out(straight);
      const blend: Vec2[] = [];
      if (kept.length) {
        const p1 = kept[0];
        const L = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
        const next = kept[1] ?? p1;
        const dl = Math.hypot(next[0] - p0[0], next[1] - p0[1]) || 1;
        const t0: Vec2 = [n[0] * L, n[1] * L], t1: Vec2 = [((next[0] - p0[0]) / dl) * L, ((next[1] - p0[1]) / dl) * L];
        const steps = Math.max(1, Math.round(L / BLEND_STEP));
        for (let k = 1; k < steps; k++) {
          const t = k / steps, t2 = t * t, t3 = t2 * t;
          const h = [2 * t3 - 3 * t2 + 1, t3 - 2 * t2 + t, -2 * t3 + 3 * t2, t3 - t2];
          blend.push([r1(h[0] * p0[0] + h[1] * t0[0] + h[2] * p1[0] + h[3] * t1[0]), r1(h[0] * p0[1] + h[1] * t0[1] + h[2] * p1[1] + h[3] * t1[1])]);
        }
      }
      return [[r1(j[0]), r1(j[1])], out(half + 2), p0, ...blend, ...kept];
    };
    for (const [id, st] of Object.entries(STREETS)) {
      let pts = leadIn(st.from, st.pts[0], st.pts.slice(1));
      if (st.to) pts = leadIn(st.to, pts[pts.length - 1], pts.slice(0, -1).reverse()).reverse();
      st.pts = pts;
      lineOf.set(id, { line: spline(pts, 2), half: WIDTH_TOWN.side / 2 });
    }
  }
  const culOuter = CUL_R + WIDTH_TOWN.sideWalk;
  // The fire station: the hall's apron, from its doors to the back of Main Street's sidewalk (not onto the street, so the
  // two never overlap), a walk from the quarters' door, the training pad east of the hall and the burn pit's bare yard.
  const FH = firehouseLayout(config.buildings.firehouse);
  const st = (x: number, z: number): Vec2 => [FIRE_STATION[0] + x, FIRE_STATION[1] + z];
  const apronX = st((FH.hall.x0 + FH.hall.x1) / 2, 0)[0];
  const apronEnd = mainZ(apronX) - WIDTH_TOWN.main / 2 - WIDTH_TOWN.mainWalk + 0.05;
  const frontZ = st(0, FH.halfD)[1];
  if (Math.abs(config.buildings.firehouse.slabTop - config.roads.lift) > 1e-9) throw new Error('The fire station hall\'s floor (slabTop) must be the concrete apron\'s height (roads.lift)');
  const doorX = st(FH.wing.x1 - 2.4, 0)[0];
  const P = TRAINING.pad, B = TRAINING.burnPit;
  const paths: Obj[] = [
    // Concrete from the hall's back wall to the sidewalk: the hall's floor (so no grass grows in it) and its apron.
    path('fire_station_apron', [[apronX, st(0, FH.inner.z0)[1]], [apronX, apronEnd]], FH.hall.x1 - FH.hall.x0, 'paved', { driveway: true, markings: false }),
    path('fire_station_walk', [[doorX, frontZ - 0.5], [doorX, mainZ(doorX) - WIDTH_TOWN.main / 2 - WIDTH_TOWN.mainWalk + 0.05]], 1.6, 'paved', { driveway: true }),
    path('fire_training_pad', [[P.x[0], P.z], [P.x[1], P.z]], P.width, 'paved', { markings: false }),
    path('fire_burn_pit', [[B.x[0], B.z], [B.x[1], B.z]], B.width, 'dirt', { look: 'yard' }),
  ];
  for (const [id, st] of Object.entries(STREETS)) {
    paths.push(path(id, st.pts, WIDTH_TOWN.side, 'paved', { sidewalk: WIDTH_TOWN.sideWalk }));
    if (st.cul) {
      const e = st.pts[st.pts.length - 1];
      paths.push(path(`${id}_turnaround`, [e, [e[0] + 0.1, e[1]]], CUL_R * 2, 'paved', { sidewalk: WIDTH_TOWN.sideWalk, culdesac: true }));
    }
  }
  // The farmyard: a bare pad along the barn's front (south), the farm road coming into its side.
  const yardZ = BARN[1] + modelBox('barn', kaykitScale).max[2] * 1.6 + FARMYARD.gap + FARMYARD.depth / 2;
  paths.push(path('farmyard', [[BARN[0] - FARMYARD.length / 2, yardZ], [BARN[0] + FARMYARD.length / 2, yardZ]], FARMYARD.depth, 'dirt', { look: 'yard' }));
  paths.push(path('farm_road', [...FARM_ROAD, [BARN[0], yardZ]], WIDTH_TOWN.farm, 'dirt', { look: 'grassy' }));

  /** A building's footprint; `open` is a part of it (local x0, x1, z0, z1) one walks into, where views may stand. */
  interface B { id: string; x: number; z: number; rot: number; w: number; d: number; prop: Obj; open?: [number, number, number, number] }
  const blds: B[] = [];
  const props: Obj[] = [];
  const land = (id: string, role: string, at: Vec2, rot: number, w: number, d: number, params: Obj = {}) => {
    blds.push({ id, x: at[0], z: at[1], rot, w, d, prop: structure(id, at, rot, role, { footprint: [w, d], ...params }) });
  };
  const landModel = (id: string, name: string, at: Vec2, rot: number, s: number) => {
    const b = modelBox(name, kaykitScale);
    blds.push({ id, x: at[0], z: at[1], rot, w: (b.max[0] - b.min[0]) * s, d: (b.max[2] - b.min[2]) * s, prop: model(id, name, at, rot, s) });
  };
  {
    const [w, d] = config.buildings.firehouse.footprint;
    const I = FH.inner;
    blds.push({ id: 'fire_station', x: FIRE_STATION[0], z: FIRE_STATION[1], rot: 0, w, d, open: [I.x0, I.x1, I.z0, FH.halfD], prop: { id: 'fire_station', type: 'firehouse', position: [FIRE_STATION[0], 0, FIRE_STATION[1]], rotationY: 0, scale: 1, params: {} } });
  }
  // The farm: the barn faces the end of the farm road (south), the trailer beside it.
  landModel('barn', 'barn', BARN, 0, 1.6);
  // Beside the fire station's yard: the church facing Main Street, the town's water tower behind the yard's back fence.
  landModel('church', 'church', CHURCH, 0, 1.6);
  {
    // The church's tree on its front lawn, presents under it.
    const b = modelBox('church', kaykitScale);
    const t: Vec2 = [CHURCH[0] + b.min[0] * 1.6 - CHURCH_TREE.beside, CHURCH[1] + b.max[2] * 1.6 - CHURCH_TREE.back];
    props.push(...xmasTree('church_tree', t, 0.8));
    CHURCH_TREE.gifts.forEach(([name, dx, dz, rot], i) => props.push(deco(`church_gift_${i + 1}`, name, [t[0] + dx, t[1] + dz], rot)));
  }
  landModel('water_tower', 'watertower', WATER_TOWER, 0.4, 2.6);
  land('trailer', 'trailer', [BARN[0] + 22, BARN[1] + 6], -0.35, 9, 2.6, { label: 'Trailer' });

  // Lines buildings keep off (half-widths with sidewalks), as resampled splines like the game draws them.
  const lines = [
    { id: 'highway', half: WIDTH.highway / 2 + 0.7, line: spline(HIGHWAY_WEST, 2) },
    { id: 'highway_e', half: WIDTH.highway / 2 + 0.7, line: spline(HIGHWAY_EAST, 2) },
    { id: 'main_street', half: WIDTH_TOWN.main / 2 + WIDTH_TOWN.mainWalk, line: spline(MAIN_STREET, 2) },
    ...paths.map((p) => ({ id: p.id as string, half: (p.width as number) / 2 + ((p.sidewalk as number) ?? 0), line: spline(p.points as Vec2[], 2) })),
  ];
  const GAP = { road: 0.6, building: 2.5, house: 6, edge: 22 };
  const half = m.size / 2;

  function footprintPoints(b: { x: number; z: number; rot: number; w: number; d: number }): Vec2[] {
    const ux = Math.cos(b.rot), uz = -Math.sin(b.rot), vx = Math.sin(b.rot), vz = Math.cos(b.rot);
    const pts: Vec2[] = [];
    for (let i = 0; i <= 6; i++)
      for (let j = 0; j <= 5; j++) {
        const lx = (i / 6 - 0.5) * b.w, lz = (j / 5 - 0.5) * b.d;
        pts.push([b.x + lx * ux + lz * vx, b.z + lx * uz + lz * vz]);
      }
    return pts;
  }
  const insideBuilding = (x: number, z: number, pad: number) =>
    blds.find((o) => {
      const c = Math.cos(o.rot), s = Math.sin(o.rot);
      const dx = x - o.x, dz = z - o.z;
      const lx = dx * c - dz * s, lz = dx * s + dz * c;
      if (o.open && lx > o.open[0] + pad && lx < o.open[1] - pad && lz > o.open[2] + pad && lz < o.open[3]) return false;
      return Math.abs(lx) < o.w / 2 + pad && Math.abs(lz) < o.d / 2 + pad;
    });
  function fits(b: { x: number; z: number; rot: number; w: number; d: number }, gap = GAP.building, ignore?: string): boolean {
    const pts = footprintPoints(b);
    let lo = Infinity, hi = -Infinity;
    for (const [x, z] of pts) {
      if (Math.abs(x - m.center[0]) > half - GAP.edge || Math.abs(z - m.center[1]) > half - GAP.edge) return false;
      if (inPolygon(FIRE_YARD, x, z) || inPolygon(PADDOCK, x, z)) return false;
      const h = sampler.height(x, z);
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
      for (const l of lines) if (l.id !== ignore && nearest(x, z, l.line).d < l.half + GAP.road) return false;
    }
    if (hi - lo > 1.1) return false;
    for (const o of blds) {
      const c = Math.cos(o.rot), s = Math.sin(o.rot);
      for (const [x, z] of pts) {
        const dx = x - o.x, dz = z - o.z;
        const lx = dx * c - dz * s, lz = dx * s + dz * c;
        if (Math.abs(lx) < o.w / 2 + gap && Math.abs(lz) < o.d / 2 + gap) return false;
      }
    }
    return true;
  }
  const at = (p: { x: number; z: number; tx: number; tz: number }, side: number, off: number, along = 0): Vec2 => {
    const nx = -p.tz * side, nz = p.tx * side;
    return [p.x + nx * off + p.tx * along, p.z + nz * off + p.tz * along];
  };
  /** Parked cars, kept apart from each other and from buildings. */
  const cars: Vec2[] = [];
  const carLift = config.roads.lift + 0.03;
  const parkCar = (id: string, c: Vec2, rot: number): boolean => {
    if (cars.some((o) => Math.hypot(o[0] - c[0], o[1] - c[1]) < 5.5) || insideBuilding(c[0], c[1], 1.2)) return false;
    cars.push(c);
    props.push({ ...model(id, CARS[Math.floor(rand() * CARS.length)], c, rot), position: [r1(c[0]), r3(carLift), r1(c[1])] });
    return true;
  };

  // ---------------------------------------------------------------- the store strip
  let stores = 0;
  const mainHalf = WIDTH_TOWN.main / 2;
  const walkOuter = mainHalf + WIDTH_TOWN.mainWalk;
  const mainWk = walker(spline(MAIN_STREET, 2));
  const sAtX = (wk: ReturnType<typeof walker>, x: number) => {
    let best = 0, bd = Infinity;
    for (let s = 0; s <= wk.length; s += 0.5) {
      const d = Math.abs(wk.at(s).x - x);
      if (d < bd) [bd, best] = [d, s];
    }
    return best;
  };
  // Side +1 is along (-tz, tx), right of travel; Main Street runs west to east, so +1 is south (+z).
  for (const [side, range2] of [[-1, STRIP.north], [1, STRIP.south]] as const) {
    let s = sAtX(mainWk, range2[0]);
    const s1 = sAtX(mainWk, range2[1]);
    while (s < s1) {
      const name = pick(STORE_MODELS);
      const b = modelBox(name, kaykitScale);
      const w = b.max[0] - b.min[0], d = b.max[2] - b.min[2];
      const p = mainWk.at(s + w / 2);
      const nx = -p.tz * side, nz = p.tx * side;
      // The awning (local +z max) over the sidewalk, the wall at its back edge.
      const c = at(p, side, walkOuter - STORE_AWNING + b.max[2]);
      const fb = { x: c[0], z: c[1], rot: facing(-nx, -nz), w, d: d + 0.6 };
      if (fits(fb, 0.15, 'main_street')) {
        stores++;
        const id = `store_${String(stores).padStart(2, '0')}`;
        blds.push({ id, ...fb, prop: model(id, name, c, fb.rot) });
        s += w + (rand() < 0.15 ? 4 + rand() * 3 : 0.2 + rand() * 0.6);
      } else s += 1;
    }
  }

  // ---------------------------------------------------------------- houses
  const HOUSE = { setback: [6.5, 10] as Vec2, gap: [15, 24] as Vec2, scale: [1.12, 1.3] as Vec2 };
  /** A driveway runs this far under the house's front (its eaves and porch stand proud of the wall). */
  const DRIVE_UNDER = 1.6;
  const drives: Obj[] = [];
  let n = 0;
  /** Try a house centred `dist` out from (ox, oz) along unit (ux, uz), facing back toward it; with a driveway and maybe a car. */
  function placeHouse(ox: number, oz: number, ux: number, uz: number, edge: number, tx: number, tz: number): boolean {
    const name = pick(HOUSE_MODELS);
    const b = modelBox(name, kaykitScale);
    const sc = range(HOUSE.scale);
    const w = (b.max[0] - b.min[0]) * sc, d = (b.max[2] - b.min[2]) * sc;
    const setback = range(HOUSE.setback);
    const c: Vec2 = [ox + ux * (edge + setback + d / 2), oz + uz * (edge + setback + d / 2)];
    const hb = { x: c[0], z: c[1], rot: facing(-ux, -uz), w, d };
    if (!fits(hb, GAP.house)) return false;
    n++;
    const hid = `house_${String(n).padStart(3, '0')}`;
    blds.push({ id: hid, ...hb, prop: model(hid, name, c, hb.rot, sc) });
    // The driveway: from the back of the sidewalk to under the house's front, on one side of it.
    const lat = (rand() < 0.5 ? -1 : 1) * (w / 2 - WIDTH_TOWN.drive / 2 - 0.3);
    const pt = (off: number): Vec2 => [ox + ux * off + tx * lat, oz + uz * off + tz * lat];
    drives.push(path(`drive_${hid}`, [pt(edge + 0.05), pt(edge + setback + DRIVE_UNDER)], WIDTH_TOWN.drive, 'paved', { driveway: true }));
    if (setback > 6.4 && rand() < 0.45) {
      const cp = pt(edge + setback - 2.9);
      parkCar(`car_${hid}`, cp, facing(-ux, -uz) + (rand() < 0.5 ? 0 : Math.PI));
    }
    return true;
  }
  /** Houses along both sides of a street, facing it. */
  function houseRow(pts: Vec2[], halfOuter: number, skip?: (p: { x: number; z: number }) => boolean) {
    const wk = walker(spline(pts, 2));
    for (const side of [1, -1]) {
      let s = 3 + range(HOUSE.gap) / 2;
      while (s < wk.length - 4) {
        const p = wk.at(s + 5);
        if (skip?.(p)) {
          s += 2;
          continue;
        }
        const nx = -p.tz * side, nz = p.tx * side;
        if (placeHouse(p.x, p.z, nx, nz, halfOuter, p.tx, p.tz)) s += 10 + range(HOUSE.gap);
        else s += 3;
      }
    }
  }
  // Cul-de-sacs first: houses in a fan around each turnaround, facing its middle.
  for (const st of Object.values(STREETS)) {
    if (!st.cul) continue;
    const e = st.pts[st.pts.length - 1], q = st.pts[st.pts.length - 2];
    const back = Math.atan2(q[1] - e[1], q[0] - e[0]);
    for (const k of [-1.5, -0.5, 0.5, 1.5]) {
      const a = back + Math.PI + k * 1.15;
      const ux = Math.cos(a), uz = Math.sin(a);
      placeHouse(e[0], e[1], ux, uz, culOuter, -uz, ux);
    }
  }
  for (const st of Object.values(STREETS)) houseRow(st.pts, sideOuter);
  // Main Street's quiet west end, past the strip.
  houseRow(MAIN_STREET, walkOuter, (p) => p.x > STRIP.south[0] - 6);

  // ---------------------------------------------------------------- street furniture
  const furniture: Obj[] = [];
  let fN = 0;
  const put = (name: string, c: Vec2, rot: number) => furniture.push(model(`${name.replace(/_withoutBase$/, '')}_${String(++fN).padStart(3, '0')}`, name, c, rot));
  /** Yaw for a KayKit light (arm along local -x) standing on the side (nx, nz) points to, its arm over the road. */
  const lampYaw = (nx: number, nz: number) => Math.atan2(-nz, nx);
  const clearOf = (c: Vec2, r: number, self: string) => {
    for (const l of lines) if (l.id !== self && nearest(c[0], c[1], l.line).d < l.half + r) return false;
    return !insideBuilding(c[0], c[1], 0.3);
  };
  {
    // Main Street: lamps along the curb with their arms over the road, parked cars, benches and planters.
    const wk = mainWk;
    for (const side of [1, -1]) {
      for (let s = 6; s < wk.length - 4; s += 22) {
        const p = wk.at(s);
        const c = at(p, side, mainHalf + 0.55);
        if (clearOf(c, 1.5, 'main_street')) {
          put('streetlight', c, lampYaw(-p.tz * side, p.tx * side));
          // A wreath on the pole, facing the road.
          const nx = p.tz * side, nz = -p.tx * side;
          furniture.push(deco(`lamp_wreath_${String(fN).padStart(3, '0')}`, 'xmas_wreath', [c[0] + nx * LAMP_WREATH.out, c[1] + nz * LAMP_WREATH.out], facing(nx, nz), LAMP_WREATH.up));
        }
      }
      const [x0, x1] = side > 0 ? STRIP.south : STRIP.north;
      for (let s = 0; s < wk.length; s += 1) {
        const p = wk.at(s);
        if (p.x < x0 || p.x > x1) continue;
        const nx = -p.tz * side, nz = p.tx * side;
        // Parallel parking along the curb, facing the way traffic drives on that side: side +1 is
        // along (-tz, tx), right of travel, so those cars face along the street, the others back.
        if (rand() < 0.06) {
          const c = at(p, side, mainHalf - 1.15);
          if (clearOf(c, 4, 'main_street') && parkCar(`car_main_${fN++}`, c, facing(p.tx, p.tz) + (side > 0 ? 0 : Math.PI))) {
            s += 7;
            continue;
          }
        }
        // On the sidewalk, near the stores: benches facing the street, planters, bins.
        const r = rand();
        if (r < 0.03) {
          const c = at(p, side, walkOuter - 0.7);
          if (clearOf(c, 2, 'main_street')) put('bench', c, facing(-nx, -nz));
          s += 4;
        } else if (r < 0.05) {
          const c = at(p, side, mainHalf + 1.1);
          if (clearOf(c, 1.5, 'main_street')) put('bush', c, rand() * 6);
          s += 3;
        } else if (r < 0.06) {
          const c = at(p, side, mainHalf + 0.9);
          if (clearOf(c, 1.5, 'main_street')) put('trash_A', c, rand() * 6);
          s += 3;
        }
      }
    }
    // Residential streets: a hydrant on the sidewalk near the corner (past the rounded curb), lamps on alternate sides.
    for (const [id, st] of Object.entries(STREETS)) {
      const w2 = walker(spline(st.pts, 2));
      const p = w2.at(walkOuter + CORNER_CLEAR);
      const hc = at(p, 1, WIDTH_TOWN.side / 2 + WIDTH_TOWN.sideWalk * 0.6);
      if (clearOf(hc, 0.5, id)) put('firehydrant', hc, 0);
      for (let s = 26; s < w2.length - 6; s += 38) {
        const q = w2.at(s);
        const side = Math.floor(s / 38) % 2 ? 1 : -1;
        const c = at(q, side, WIDTH_TOWN.side / 2 + 0.45);
        if (clearOf(c, 1, id)) put('streetlight', c, lampYaw(-q.tz * side, q.tx * side));
      }
    }
    // Stop signs where the streets meet Main Street: on the right of a driver coming up to it, at the corner.
    for (const [id, st] of Object.entries(STREETS)) {
      if (st.from !== 'main_street') continue;
      const p = walker(spline(st.pts, 2)).at(walkOuter + CORNER_CLEAR - 3);
      const c = at(p, -1, WIDTH_TOWN.side / 2 + WIDTH_TOWN.sideWalk * 0.6);
      if (clearOf(c, 0.4, id)) put('sign_stop', c, facing(p.tx, p.tz));
    }
    // Speed limits for the way into town on the highway, each on the right of the incoming lane.
    for (const [x, dir] of [[MAIN_FROM - 25, 1], [MAIN_TO + 34, -1]] as const) {
      const c: Vec2 = [x, mainZ(x) + dir * (WIDTH.highway / 2 + 1.6)];
      if (clearOf(c, 0.4, 'highway')) put('sign_speed_25', c, facing(-dir, 0));
    }
    // The farm road's mouth: a stop sign on the way out (south, on its west side).
    put('sign_stop', [FARM_ROAD[0][0] - WIDTH_TOWN.farm / 2 - 1.2, FARM_ROAD[0][1] - WIDTH.highway / 2 - 2.5], Math.PI);
    // Behind the strip: dumpsters in the gaps.
    for (const x of [-900, -820, -960]) {
      const p = mainWk.at(sAtX(mainWk, x));
      for (const side of [1, -1]) {
        const c = at(p, side, walkOuter + 10);
        if (clearOf(c, 1.5, 'main_street')) {
          put('dumpster', c, facing(p.tx, p.tz));
          break;
        }
      }
    }
  }

  props.unshift(...blds.map((b) => b.prop), ...furniture);
  const core: Vec2[] = [[-1112, -100], [-860, -125], [-760, -110], [-735, 40], [-735, 232], [-1112, 240]];
  const zones = [
    zone('forest', square(m.center, m.size), SPECIES, 0.85, 500),
    // Thinner toward the east, so the town shows from the lookout.
    zone('east_woods', [[-760, -170], [-640, -170], [-640, 330], [-760, 330]], SPECIES, 0.5, 503),
    zone('town_yards', core, { oak: 0.7, pine: 0.3 }, 0.08, 501, 0),
    // Main Street and the fire station's yard stay open.
    zone('strip', [[-1040, 66], [-760, 66], [-760, 118], [-1040, 118]], { oak: 1 }, 0, 505, 0),
    zone('fire_yard', FIRE_YARD, MEADOW_SPECIES, 0, 506, 0),
    // Open fields on the town's east side: from the edge of town the lookout hill rises over the far treeline.
    zone('east_fields', EAST_FIELDS.town, MEADOW_SPECIES, 0, 504),
    zone('paddock', PADDOCK, MEADOW_SPECIES, 0, 502),
  ];
  const dressing = {
    areas: [],
    paths: [
      // Street trees in the front yards, just past the sidewalk.
      ...Object.keys(STREETS).map((id, i) => ({ ...streetTrees, id: `${id}_trees`, path: id, seed: 90 + i, from: 0.08, to: 1, spacing: 16, offset: [sideOuter + 1.2, sideOuter + 2.4], chance: 0.6, pathMargin: 0.8 })),
      { ...vergeGrass, id: 'farm_road_verge', path: 'farm_road', seed: 84, offset: [2.2, 3.6], pathMargin: 0.2 },
    ],
  };
  const mz = (x: number) => mainZ(x);
  // The training ground (TRAINING): its props, and the engine's spots there.
  const yard: Obj[] = [];
  const prop = (id: string, type: string, at: Vec2, rot = 0, params: Obj = {}) => yard.push({ id, type, position: [r1(at[0]), 0, r1(at[1])], rotationY: r3(rot), scale: 1, params });
  {
    yard.push(model('training_hydrant', 'firehydrant', TRAINING.hydrant, 0));
    TRAINING.benches.forEach((b2, i) => yard.push(model(`training_bench_${i + 1}`, 'bench', b2, 0)));
    prop('burn_prop', 'propHouse', TRAINING.propHouse);
    const ph = TRAINING.propHouse;
    ([[-7.5, -1.5, 0], [-8.3, -0.4, 1], [-7.0, -0.2, 2], [-9.6, 3.6, 0], [4.2, 4.6, 2]] as const).forEach(([dx, dz, c], i) => prop(`burn_drum_${i + 1}`, 'drum', [ph[0] + dx, ph[1] + dz], i, { color: c, burnt: true }));
    prop('burn_pallets_1', 'pallets', [ph[0] - 11.2, ph[1] + 5.6], 0.2, { count: 5 });
    prop('burn_pallets_2', 'pallets', [ph[0] - 11.6, ph[1] + 7.4], -0.15, { count: 3 });
    prop('drill_tower', 'drillTower', TRAINING.drillTower);
    prop('hose_rack', 'hoseRack', TRAINING.hoseRack);
    // The fence: down the west side from behind the hall, along the north, down the east toward Main Street.
    const F = TRAINING.fence;
    const run = (id: string, a: Vec2, b2: Vec2) => prop(id, 'railFence', [(a[0] + b2[0]) / 2, (a[1] + b2[1]) / 2], Math.atan2(-(b2[1] - a[1]), b2[0] - a[0]), { length: r1(Math.hypot(b2[0] - a[0], b2[1] - a[1])) });
    run('yard_fence_west', [F.x[0], FIRE_STATION[1] - FH.halfD - 0.4], [F.x[0], F.z[0]]);
    run('yard_fence_north', [F.x[0], F.z[0]], [F.x[1], F.z[0]]);
    run('yard_fence_east', [F.x[1], F.z[0]], [F.x[1], F.z[1]]);
    // Out front: the flag and the station's sign on the lawn by the quarters.
    prop('station_flag', 'flagpole', st(FH.wing.x0 + 1.4, FH.halfD + 3.2));
    prop('station_sign', 'stationSign', st(FH.wing.x0 + 5.0, FH.halfD + 3.6));
    // Decorated for Christmas (STATION_DECOR), though nobody expects snow.
    const D = STATION_DECOR, floor = config.buildings.firehouse.slabTop;
    D.pierWreaths.x.forEach((x, i) => yard.push(deco(`station_wreath_${i + 1}`, 'xmas_wreath', st(x, D.pierWreaths.z), 0, D.pierWreaths.up)));
    FH.doors.forEach((d, i) => {
      for (let k = 0; k < D.garland.pieces; k++) yard.push(deco(`station_garland_${i + 1}_${k + 1}`, 'xmas_garland', st(d.x + (k - (D.garland.pieces - 1) / 2) * D.garland.step, D.garland.z), 0, D.garland.up));
    });
    yard.push(deco('station_door_wreath', 'xmas_wreath', st(D.doorWreath.x, D.doorWreath.z), 0, config.buildings.plinthHeight + D.doorWreath.up));
    yard.push(...xmasTree('station_tree', st(...D.tree.at), D.tree.rot, floor));
    D.gifts.forEach(([name, x, z, rot], i) => yard.push(deco(`station_gift_${i + 1}`, name, st(x, z), rot, floor)));
    D.stockings.z.forEach((z, i) => yard.push(deco(`station_stocking_${i + 1}`, 'xmas_stocking', st(D.stockings.x, z), facing(1, 0), floor + D.stockings.up)));
    yard.push(deco('station_cookies', 'xmas_cookies', st(...D.cookies.at), 0, floor + D.cookies.up));
  }
  props.push(...yard);
  const engineHome = st(FH.engine.x, FH.engine.z);
  const markers = [
    spawn('town_spawn', [-880, mz(-880) + 3.6], [-1000, mz(-1000)]),
    vehicleSpot('engine_station', engineHome, [engineHome[0], engineHome[1] + 10]),
    // Where Hank stands through the recruit's first morning (src/data/scenes/orientation.json): in the empty bay, looking out.
    actorSpot('hank_bay', TRAINING.hank.bay, [TRAINING.hank.bay[0], TRAINING.hank.bay[1] + 10]),
    actorSpot('hank_door', TRAINING.hank.door, [TRAINING.hank.door[0], TRAINING.hank.door[1] + 10]),
  ];
  const views = [
    view('main_street', [-775, mz(-775) + 2.5], [-1000, mz(-1000)]),
    view('main_street_west', [-1010, mz(-1010) - 2.5], [-800, mz(-800)]),
    view('strip_sidewalk', [-850, mz(-850) + 5.4], [-900, mz(-900) + 3]),
    view('elm_st', [-905, 60], [-920, -10]),
    view('culdesac', [-1022, 201], [-1049, 189]),
    view('pine_ct', [-862, 172], [-800, 169]),
    view('fire_station', [-1020, mz(-1020) + 3], FIRE_STATION),
    view('fire_station_front', [-1034, mz(-1034) - 2], st(FH.hall.x0, 0)),
    { ...view('fire_station_bay', st(2.5, 6.5), st(12, -4)), engine: 'engine_station' },
    view('fire_station_orientation', st(6.5, -2.5), st(FH.inner.x0, 1.2)),
    view('fire_station_back', st(11, -6.8), st(2, 7)),
    view('fire_yard', [-992, 80], [-1018, 46]),
    view('fire_yard_north', [-1000, 34], [-1024, 70]),
    view('church', [-955, mz(-955) - 2], CHURCH),
    { ...view('fire_engine', [-1024, mz(-1024) - 4], engineHome), engine: 'engine_station' },
    view('hydrant', [-1005, 66.5], TRAINING.hydrant),
    view('burn_pit', [-1006, 62], TRAINING.propHouse),
    view('drill_tower', [-1008, 70], TRAINING.drillTower, 2.5),
    view('farm_road', [-677, 92], BARN),
    view('barn', [-700, -40], BARN),
    view('to_lookout', [-700, 105.5], TOWER),
  ];
  // No view, spawn or parked car may stand inside a building.
  for (const [what, p] of [...views.map((v) => [`view ${v.id}`, [v.cam[0], v.cam[2]]] as const), ...markers.map((k) => [k.id, [k.position[0], k.position[2]]] as const)]) {
    const inside = insideBuilding(p[0], p[1], 0.3);
    if (inside) throw new Error(`town: ${what} is inside ${inside.id}`);
  }
  return { patches, paths: [...paths, ...drives], zones, props, dressing, markers, triggers: [], houses: n, stores, views };
}

// ================================================================ templates (from the original world's dressing)

const original = JSON.parse(readFileSync(`${root}src/data/backups/level-original.json`, 'utf8'));
function areaTemplate(id: string, center: Vec2) {
  const a = original.dressing.areas.find((x: { id: string }) => x.id === id);
  return { ...a, center };
}
/**
 * Only an item's centre is kept off a path (its layer's `pathMargin` past the edge): big granite overhangs the
 * walking line (or roadway) by its own size, and the walk climbs it. Granite layers keep clear by more than its size.
 */
function offTheTrail<T extends { layers?: { models: Record<string, number>; pathMargin?: number }[] }>(a: T): T {
  return { ...a, layers: a.layers?.map((l) => (l.models.granite ? { ...l, pathMargin: Math.max(l.pathMargin ?? 0.5, 2.4) } : l)) };
}
function pathTemplate(id: string) {
  return original.dressing.paths.find((x: { id: string }) => x.id === id);
}
const streetTrees = { id: '', path: '', seed: 51, from: 0, to: 1, spacing: 24, offset: [6.5, 10], sides: 'both', chance: 0.7, models: { broadleaf: 3, oak: 1 }, scale: [0.7, 1.0], pathMargin: 0.5 };
const vergeGrass = { id: '', path: '', seed: 52, from: 0, to: 1, spacing: 1.6, offset: [4.5, 7], sides: 'both', chance: 0.5, models: { grassWispy: 3, grassTall: 1 }, scale: [0.45, 0.75], pathMargin: 0.1 };

// ================================================================ assemble

const vite = await createServer({ root, server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
const { HeightSampler, resampleSpline } = await vite.ssrLoadModule('/src/world/HeightSampler.ts');
const { config } = await vite.ssrLoadModule('/src/config.ts');
const { lookoutLayout } = await vite.ssrLoadModule('/src/world/props/lookoutLayout.ts');
const { firehouseLayout } = await vite.ssrLoadModule('/src/world/props/firehouseLayout.ts');
const { worldSite, validateWorld } = await vite.ssrLoadModule('/src/world/worldDef.ts');
const { validateLevel } = await vite.ssrLoadModule('/src/world/levelValidate.ts');
const { formatLevelJson } = await vite.ssrLoadModule('/src/world/levelFormat.ts');
const { joinWorld, splitWorld, validateWorldDoc, worldLevel } = await vite.ssrLoadModule('/src/world/worldDoc.ts');
const { playAreaOf, polygonDistance, nearestEdge } = await vite.ssrLoadModule('/src/world/playArea.ts');
await vite.close();

type MapId = keyof typeof MAPS;
const all = Object.values(MAPS).map(({ center: [cx, cz], size }) => [cx - size / 2, cz - size / 2, cx + size / 2, cz + size / 2]);
const [minX, minZ, maxX, maxZ] = [0, 1, 2, 3].map((k) => (k < 2 ? Math.min : Math.max)(...all.map((r) => r[k])));
const VALLEY_REACH = 350;


const world = {
  version: 1,
  maps: Object.entries(MAPS).map(([id, mm]) => ({ id, name: mm.name })),
  start: 'trail',
  patches: worldPatches,
  paths: [
    // The highway, Main Street through the town, and the highway again.
    path('highway_west', HIGHWAY_WEST, WIDTH.highway, 'paved', { smooth: HIGHWAY_SMOOTH }),
    path('main_street', MAIN_STREET, WIDTH_TOWN.main, 'paved', { smooth: HIGHWAY_SMOOTH, sidewalk: WIDTH_TOWN.mainWalk }),
    path('highway', HIGHWAY_EAST, WIDTH.highway, 'paved', { smooth: HIGHWAY_SMOOTH }),
  ],
  zones: [
    // Open woodland over the whole valley floor, so the forest runs on past each map's edge and between the maps.
    zone('valley_woodland', [[minX - VALLEY_REACH, minZ - VALLEY_REACH], [maxX + VALLEY_REACH, minZ - VALLEY_REACH], [maxX + VALLEY_REACH, maxZ + VALLEY_REACH], [minX - VALLEY_REACH, maxZ + VALLEY_REACH]], SPECIES, 0.5, 601),
    // Thinner between the town and the lake, so the lookout and the town see each other.
    zone('corridor_woodland', [[-660, -20], [-330, -20], [-330, 340], [-660, 340]], SPECIES, 0.4, 600),
    // The town's east fields run on past its edge (see the town's east_fields).
    zone('east_fields_beyond', EAST_FIELDS.beyond, MEADOW_SPECIES, 0.02, 602),
  ],
};

const level = (id: MapId, body: Obj) => ({
  version: 1,
  biome: BIOME,
  terrain: { size: MAPS[id].size, center: MAPS[id].center, ...(PLAY_AREAS[id] ? { playArea: PLAY_AREAS[id] } : {}), seed: SEED, patches: body.patches, ...(body.lake ? { lake: { outline: body.lake } } : {}) },
  paths: body.paths,
  zones: body.zones,
  props: body.props,
  dressing: body.dressing ?? { areas: [], paths: [] },
  markers: body.markers,
  triggers: body.triggers,
  defaultArtPreset: PRESET,
});
const opts = { basinMargin: config.height.basinMargin };
/**
 * The ground as the game builds it: the whole world's (worldDoc.worldLevel), with `maps` standing
 * for every map. The same wherever it is sampled from (`_id` only says which map the caller is about).
 */
const groundOf = (maps: Record<string, Obj>, _id: MapId, keepPath?: (p: { id: string }) => boolean) => {
  const site = worldSite(world, maps, opts);
  const g = worldLevel(joinWorld(world, maps), site.span);
  return new HeightSampler(keepPath ? { ...g, paths: g.paths.filter(keepPath) } : g, config.height, site.basin);
};

const trailBody = trailMap();
const campBody = fireCamp();
const trailLevel = level('trail', trailBody);
const campLevel = level('fire-camp', campBody);
const draft: Record<string, Obj> = { trail: trailLevel, 'fire-camp': campLevel, town: level('town', { ...town({ height: () => 0 }, config.town.kaykitScale, resampleSpline), props: [] }) };
// The trailhead lot sits at the level of the smoothed highway where its drive joins, so the drive is flat.
{
  const pads = (trailLevel.terrain.patches as { kind: string; center: Vec2; height?: number }[]).filter((p) => p.kind === 'flatten' && (p.center === LOT_PAD.center || p.center === LOT_CUT.center));
  const join = nearest(LOT_DRIVE[0][0], LOT_DRIVE[0][1], HIGHWAY);
  for (let i = 0; i < 3; i++) {
    const h = r3(groundOf(draft, 'trail', (p) => p.id === 'highway').nearestPath(join.px, join.pz).y);
    for (const p of pads) p.height = h;
  }
}
// The town's houses need the town's ground (the whole world's): build it once without them.
seed = 7;
const twBody = town(groundOf(draft, 'town'), config.town.kaykitScale, resampleSpline);
const maps: Record<string, Obj> = { trail: trailLevel, town: level('town', twBody), 'fire-camp': campLevel };
const views = [
  ...trailBody.views.map((v) => ({ map: 'trail', ...v })),
  ...twBody.views.map((v) => ({ map: 'town', ...v })),
  ...campBody.views.map((v) => ({ map: 'fire-camp', ...v })),
];

// ================================================================ checks

const errors = [...Object.entries(maps).flatMap(([id, l]) => validateLevel(l).map((e: string) => `${id}: ${e}`)), ...validateWorld(world, maps)];
if (errors.length) {
  console.error(`Invalid:\n  ${errors.join('\n  ')}`);
  process.exit(1);
}

/** Every screenshot view, spawn and key path point stands inside its map's play area (paths at least `margin` m in). */
{
  const out: string[] = [];
  const within = (id: string, what: string, p: Vec2, margin = 0) => {
    const area = playAreaOf(maps[id]);
    if (polygonDistance(area, p[0], p[1]) > 0 || nearestEdge(area, p[0], p[1]).d < margin) out.push(`${id}: ${what} at ${p.map((v) => v.toFixed(0)).join(', ')} is outside the play area${margin ? ` (or within ${margin} m of its edge)` : ''}`);
  };
  for (const v of views) within(v.map, `view ${v.id}`, [v.cam[0], v.cam[2]] as Vec2);
  for (const [id, l] of Object.entries(maps)) for (const m of (l.markers as { kind: string; position: number[] }[]).filter((k) => k.kind === 'playerSpawn')) within(id, 'spawn', [m.position[0], m.position[2]]);
  for (const p of resampleSpline(TRAIL, 5) as Vec2[]) within('trail', 'the trail', p, 15);
  for (const p of resampleSpline([...FIRE_ROAD, FIRE_SITE], 5) as Vec2[]) within('fire-camp', 'the fire road', p, 10);
  for (const p of resampleSpline(LAKE_ROAD, 5) as Vec2[]) within('fire-camp', 'the lake road', p, 10);
  if (out.length) {
    console.error(`Outside the play area:\n  ${[...new Set(out)].join('\n  ')}`);
    process.exit(1);
  }
}

const trailSampler = groundOf(maps, 'trail');
const H = (p: Vec2) => trailSampler.height(p[0], p[1]);
/** Grade along a line over `step` m: length, rise, median, p95 and max grade (%). */
function grade(line: Vec2[], h: (p: Vec2) => number, step: number) {
  const pts = resampleSpline(line, step) as Vec2[];
  const grades: { g: number; at: Vec2 }[] = [];
  let len = 0;
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    len += d;
    grades.push({ g: Math.abs(h(pts[i]) - h(pts[i - 1])) / d, at: pts[i] });
  }
  const sorted = grades.map((x) => x.g).sort((a, b) => a - b);
  const pct = (v: number) => `${(v * 100).toFixed(0)}%`;
  return {
    steep: grades.filter((x) => x.g > 0.2),
    text: `${len.toFixed(0)} m, rises ${(h(pts[pts.length - 1]) - h(pts[0])).toFixed(1)} m; median grade ${pct(sorted[sorted.length >> 1])}, p95 ${pct(sorted[Math.floor(sorted.length * 0.95)])}, max ${pct(sorted[sorted.length - 1])}`,
  };
}
// Log fences along the trail where it crosses a steep slope: on the downhill side, in runs.
{
  const F = TRAIL_FENCE;
  const pts = resampleSpline(TRAIL, 1) as Vec2[];
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const len = cum[cum.length - 1];
  /** Point, unit tangent and left normal at distance s along the trail. */
  const at = (s: number) => {
    let i = 1;
    while (i < cum.length - 1 && cum[i] < s) i++;
    const t = (s - cum[i - 1]) / (cum[i] - cum[i - 1] || 1);
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
    const l = Math.hypot(bx - ax, bz - az) || 1;
    return { p: [ax + (bx - ax) * t, az + (bz - az) * t] as Vec2, n: [-(bz - az) / l, (bx - ax) / l] as Vec2 };
  };
  /** The downhill side (+1 left, -1 right) where the slope across is steep enough, else 0. */
  const downhill = (s: number) => {
    const { p, n } = at(s);
    const d = H([p[0] + n[0] * F.reach, p[1] + n[1] * F.reach]) - H([p[0] - n[0] * F.reach, p[1] - n[1] * F.reach]);
    return Math.abs(d) / (2 * F.reach) < F.crossSlope ? 0 : d < 0 ? 1 : -1;
  };
  const gentle = (s: number) => Math.abs(H(at(s + 1).p) - H(at(s - 1).p)) / 2 <= F.maxGrade;
  const off = WIDTH.trail / 2 + F.gap;
  const props = maps.trail.props as Obj[];
  let run: { a: Vec2; b: Vec2 }[] = [];
  let runs = 0;
  const flush = () => {
    if (run.length >= F.minRun) {
      runs++;
      run.forEach((r, k) => {
        const c: Vec2 = [(r.a[0] + r.b[0]) / 2, (r.a[1] + r.b[1]) / 2];
        props.push(model(`trail_fence_${runs}_${k + 1}`, 'log_barrier', c, facing(r.b[0] - r.a[0], r.b[1] - r.a[1])));
      });
      if (runs === 1) views.push({ map: 'trail', ...view('trail_fence', at(Math.max(0, cumOf(run[0].a) - 6)).p, run[Math.min(run.length - 1, 2)].b) });
    }
    run = [];
  };
  const cumOf = (q: Vec2) => {
    let best = 0, bd = Infinity;
    for (let i = 0; i < pts.length; i++) {
      const d = Math.hypot(pts[i][0] - q[0], pts[i][1] - q[1]);
      if (d < bd) [bd, best] = [d, cum[i]];
    }
    return best;
  };
  let side = 0;
  for (let s = F.skipStart; s + F.log <= len - F.skipEnd; ) {
    const sides = [0, 0.5, 1].map((k) => downhill(s + F.log * k));
    const ok = sides[0] !== 0 && sides.every((v) => v === sides[0]) && gentle(s) && gentle(s + F.log) && (!run.length || sides[0] === side);
    if (!ok) {
      flush();
      s += 1;
      continue;
    }
    side = sides[0];
    const A = at(s), B = at(s + F.log);
    run.push({ a: [A.p[0] + A.n[0] * off * side, A.p[1] + A.n[1] * off * side], b: [B.p[0] + B.n[0] * off * side, B.p[1] + B.n[1] * off * side] });
    s += F.log + F.spacing;
  }
  flush();
  // The bench by the lake overlook, on the side toward the lake, facing it.
  {
    const { p, n } = at(TRAIL_BENCH.at);
    const toLake = (LAKE_CENTRE[0] - p[0]) * n[0] + (LAKE_CENTRE[1] - p[1]) * n[1] > 0 ? 1 : -1;
    const d = WIDTH.trail / 2 + TRAIL_BENCH.gap;
    const c: Vec2 = [p[0] + n[0] * d * toLake, p[1] + n[1] * d * toLake];
    const near = (props as { id: string; position: number[] }[]).filter((q) => q.id.startsWith('trail_fence_') && Math.hypot(q.position[0] - c[0], q.position[2] - c[1]) < 4);
    if (near.length) throw new Error(`The trail bench at ${c.join(', ')} stands in a fence (${near.map((q) => q.id).join(', ')})`);
    props.push(model('trail_bench', 'bench', c, facing(n[0] * toLake, n[1] * toLake)));
    views.push({ map: 'trail', ...view('trail_bench', at(TRAIL_BENCH.at - 12).p, LAKE_CENTRE) });
  }
  console.info(`Trail fences: ${runs} runs, ${(props as { id: string }[]).filter((q) => q.id.startsWith('trail_fence_')).length} sections`);
}
const trail = grade(TRAIL, H, 4);
/** How much the ground varies (m) over a disc of radius r. */
function padSpread(s: { height(x: number, z: number): number }, c: Vec2, r: number) {
  let lo = Infinity, hi = -Infinity;
  for (let a = 0; a < 16; a++) for (const f of [0, 0.5, 1]) {
    const h = s.height(c[0] + Math.cos((a / 16) * Math.PI * 2) * r * f, c[1] + Math.sin((a / 16) * Math.PI * 2) * r * f);
    lo = Math.min(lo, h);
    hi = Math.max(hi, h);
  }
  return hi - lo;
}
{
  const campSampler = groundOf(maps, 'fire-camp');
  const end: Vec2 = [LAKE_PULLOUT[0][0] + 5.5, (LAKE_PULLOUT[0][1] + LAKE_PULLOUT[1][1]) / 2];
  const lr = grade(LAKE_ROAD, (p) => campSampler.height(p[0], p[1]), 6);
  if (process.argv.includes('--steep')) for (const x of lr.steep) console.info(`  lake road steep ${(x.g * 100).toFixed(0)}% at ${x.at.map((v) => v.toFixed(0)).join(', ')}`);
  // The fire road's last stretch, up onto the landing (it should run on at the grade below it, not ramp up).
  const fr = grade([...FIRE_ROAD.slice(-3), [-397.5, TURNAROUND.center[1]]], (p) => campSampler.height(p[0], p[1]), 4);
  if (process.argv.includes('--steep')) for (const x of fr.steep) console.info(`  fire road steep ${(x.g * 100).toFixed(0)}% at ${x.at.map((v) => v.toFixed(0)).join(', ')}`);
  console.info(`Fire road (last stretch to the landing): ${fr.text}; cabin pad varies ${padSpread(campSampler, LANDING_CABIN, 6).toFixed(2)} m`);
  console.info(`Lake road: ${lr.text}; pull-out ${(-campSampler.waterDepth(end[0], end[1])).toFixed(1)} m above the water, ${campSampler.lake.distance(end[0], end[1]).toFixed(1)} m from the shore`);
}
if (process.argv.includes('--steep')) for (const x of trail.steep) console.info(`  steep ${(x.g * 100).toFixed(0)}% at ${x.at.map((v) => v.toFixed(0)).join(', ')}`);
console.info(`Trail: ${trail.text}`);
console.info(`Lake shore view: ${(-trailSampler.waterDepth(...LAKE_SHORE_VIEW)).toFixed(2)} m above the water`);
for (const id of Object.keys(MAPS) as MapId[]) {
  const sm = groundOf(maps, id);
  const { center: [cx, cz], size } = MAPS[id];
  const inside = HIGHWAY.filter(([x, z]) => Math.abs(x - cx) <= size / 2 && Math.abs(z - cz) <= size / 2);
  if (inside.length > 1) console.info(`Highway in ${id}: ${grade(inside, (p) => sm.height(p[0], p[1]), 8).text}`);
}
/** How deep a smoothed path cuts into (or stands above) the land it crosses; `--cuts` lists every 10 m. */
function cuts(id: string, line: Vec2[]) {
  const bare = groundOf(maps, 'trail', (p) => p.id !== id);
  const cut = (resampleSpline(line, 10) as Vec2[]).map(([x, z]) => ({ at: [x, z], d: bare.height(x, z) - trailSampler.height(x, z) }));
  if (process.argv.includes('--cuts')) for (const c of cut) console.info(`  ${id} ${c.at.map((v) => v.toFixed(0)).join(', ')}  ${c.d.toFixed(1)}`);
  const worst = cut.reduce((a, b) => (Math.abs(b.d) > Math.abs(a.d) ? b : a));
  console.info(`${id} cut/fill: deepest ${worst.d.toFixed(1)} m at ${worst.at.map((v) => v.toFixed(0)).join(', ')}`);
}
cuts('highway', HIGHWAY);
cuts('trail_main', TRAIL);
/** Lowest clearance (m) of the sight line from `a` (eye height ea) to `b` (target height eb) over the ground. */
function sight(a: Vec2, ea: number, b: Vec2, eb: number) {
  const ya = H(a) + ea, yb = H(b) + eb;
  let worst = Infinity, at: Vec2 = a;
  const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 5);
  for (let i = 2; i < n - 2; i++) {
    const t = i / n;
    const p: Vec2 = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const c = ya + (yb - ya) * t - H(p);
    if (c < worst) [worst, at] = [c, p];
  }
  return `${worst.toFixed(1)} m clear (lowest at ${at.map((v) => v.toFixed(0)).join(', ')})`;
}
{
  const lk = config.buildings.lookout;
  const rot = (maps.trail.props as { id: string; rotationY: number }[]).find((p) => p.id === 'tower_1')!.rotationY;
  const feet = (lookoutLayout(lk).piers as { min: number[]; max: number[] }[]).flatMap((p) => [[p.min[0], p.min[2]], [p.max[0], p.max[2]], [p.min[0], p.max[2]], [p.max[0], p.min[2]]]);
  const hs = feet.map(([x, z]) => H([TOWER[0] + x * Math.cos(rot) + z * Math.sin(rot), TOWER[1] - x * Math.sin(rot) + z * Math.cos(rot)]));
  const spread = Math.max(...hs) - Math.min(...hs);
  console.info(`Lookout pad: ground under the tower's footings varies ${spread.toFixed(2)} m`);
  if (spread > 0.05) {
    console.error('The lookout tower stands on uneven ground (its pad no longer covers the footings)');
    process.exit(1);
  }
}
console.info(`Lookout ${H(TOWER).toFixed(1)} m; lot ${H(LOT).toFixed(1)} m; water ${trailSampler.waterLevel.toFixed(1)} m; town ${H(MAPS.town.center).toFixed(1)} m`);
console.info(`Sight lookout -> town centre (roofs, 5 m): ${sight(TOWER, config.buildings.lookout.deckHeight + EYE, TOWN_CENTRE, 5)}`);
console.info(`Sight town -> lookout tower top: ${sight([-760, 98], EYE, TOWER, 20)}`);
console.info(`Sight fire site -> lookout tower top: ${sight([-385, -275], EYE, TOWER, 20)}`);
for (const id of Object.keys(MAPS) as MapId[]) console.info(`${id}: square ${MAPS[id].size} m at ${MAPS[id].center.join(', ')}${PLAY_AREAS[id] ? `, play area ${PLAY_AREAS[id]!.length} points` : ', whole square played'}`);
console.info(`Town: ${twBody.houses} houses, ${twBody.stores} stores, ${(twBody.props as unknown[]).length} props; ${views.length} screenshot views`);

// The world document, once every map is complete (the checks above add the trail's fences).
const doc = joinWorld(world, maps);
{
  const errs = validateWorldDoc(doc);
  // The game splits the document back into these levels: it must give them back exactly.
  if (JSON.stringify(splitWorld(doc)) !== JSON.stringify({ world, maps })) errs.push('splitWorld(joinWorld(...)) does not give the levels back');
  if (errs.length) {
    console.error(`Invalid world document:\n  ${errs.join('\n  ')}`);
    process.exit(1);
  }
}
if (!CHECK) {
  writeFileSync(`${root}src/data/world.json`, formatLevelJson(doc));
  writeFileSync(`${root}scripts/shot-views.json`, `${JSON.stringify(views, null, 1).replace(/\n\s+(-?[\d.]+,?)/g, ' $1').replace(/\n\s+\]/g, ' ]')}\n`);
  console.info('Wrote src/data/world.json and scripts/shot-views.json');
}
