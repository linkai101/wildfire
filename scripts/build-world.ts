/**
 * Builds the world after reference/world-map/: src/data/world.json and the
 * three maps in src/data/maps/ (lake-lookout, town, fire-camp).
 *
 * Each map is its own level, played and drawn on its own. They are laid out
 * here in one frame (metres, x east, z south; north is -z) where
 * world-map.png puts them (1 px there = 2/3 m), so the highway and the hills
 * between them line up: the shared pieces (the highway, the fire road's link,
 * the hills and woods between maps) are copied into every map they reach.
 * world.json only lists the maps.
 *
 * Buildings and other structures are `structure` placeholders (plain blocks
 * coloured by role). Town houses are generated along the streets (seeded, so
 * the output is stable), skipping any spot that overlaps a road, another
 * building or ground too steep for a plinth. Heights come from the game's own
 * HeightSampler over the town's level.
 *
 *   node scripts/build-world.ts           writes world.json and every map
 *   node scripts/build-world.ts --check   prints the checks, writes nothing
 *
 * Rerunning overwrites the map files, editor changes included.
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
/** Eye height on the lookout's catwalk above the ground at the tower (the deck is at 14 m). */
const LOOKOUT_EYE = 15.9;
/** Distance from the tower's centre to the middle of the catwalk (cab wall 2.3, deck edge 3.4). */
const CATWALK = 3.05;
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
const spawn = (at: Vec2, to: Vec2) => ({ id: 'spawn', kind: 'playerSpawn', position: [r1(at[0]), 0, r1(at[1])], rotationY: yawTo(at, to) });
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
 *  - Lake and Lookout: the trailhead (with the highway past the lot), the
 *    trail and the lookout hill, down to the lake's east shore.
 *  - Fire Camp: the fire road from the highway junction north to the fire,
 *    the cabin, and the lake road to the lake's west shore.
 * The town has none: its whole square is played.
 */
const PLAY_AREAS: Partial<Record<'lake-lookout' | 'town' | 'fire-camp', Vec2[]>> = {
  'lake-lookout': [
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
  'lake-lookout': { name: 'Lake and Lookout', ...squareAround(PLAY_AREAS['lake-lookout']!) },
  town: { name: 'Town', center: [-890, 80] as Vec2, size: 500 },
  'fire-camp': { name: 'Fire Camp', ...squareAround(PLAY_AREAS['fire-camp']!) },
};
/** The lake and lookout's woods (its square before play areas), kept so the forest looks the same from every map. */
const LAKE_WOODS = square([0, 0], 700);
/** The highway's long profile is evened out over this many metres (LevelPath.smooth). */
const HIGHWAY_SMOOTH = 320;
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
const WIDTH = { highway: 7.5, street: 7, lane: 4.5, fireRoad: 5, lakeRoad: 4, trail: 2.2, trailNarrow: 1.6 };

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
const LAKE_CENTRE: Vec2 = [-165, -20];
/** On the east shore, below the lookout hill, looking west over the lake. */
const LAKE_SHORE_VIEW: Vec2 = [-28, -60];
const LAKESIDE_DIP = { center: [-40, -80] as Vec2, radius: 120, amount: -14 };
const LAKE: Vec2[] = [
  [-157, -129], [-89, -107], [-55, -71], [-54, -18], [-55, 46], [-75, 71],
  [-121, 82], [-204, 71], [-259, 36], [-282, -18], [-268, -71], [-218, -114],
];
const LOT: Vec2 = [158, -6];
/** From the highway into the lot. */
const LOT_DRIVE: Vec2[] = [[170, 11], [162, -1]];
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
const TRAIL: Vec2[] = [[152, -12], [140, -21], [122, -30], [104, -37]];
for (let d = SPIRAL.startDeg; d <= SPIRAL.startDeg + SPIRAL.turnDeg + 1e-6; d += SPIRAL.stepDeg) TRAIL.push(spiralAt(d));
const BEETLE: { center: Vec2; radii: Vec2 } = { center: [-111, -182], radii: [72, 42] };
const BIG_MEADOW: { center: Vec2; radii: Vec2 } = { center: [-225, 155], radii: [72, 28] };
/** Toward the town and the fire site from the lookout, for the sparse view corridor down the hill. */
const VIEW = { from: 140, to: 200, near: 22, far: 175, density: 0.12 };

function lakeLookout() {
  const patches = [
    { kind: 'raise', center: TOWER, radius: TOWER_HILL.base.radius, amount: TOWER_HILL.base.amount },
    { kind: 'raise', center: TOWER, radius: TOWER_HILL.cone.radius, amount: TOWER_HILL.cone.amount },
    { kind: 'raise', center: LAKE_CENTRE, radius: 175, amount: -4 },
    // The hill's west flank eases down to the lake shore (without it the shore cuts a bank into the hill).
    { kind: 'raise', center: LAKESIDE_DIP.center, radius: LAKESIDE_DIP.radius, amount: LAKESIDE_DIP.amount },
    { kind: 'raise', center: [-200, -250], radius: 110, amount: 14 },
    { kind: 'raise', center: [250, 230], radius: 120, amount: 10 },
    { kind: 'flatten', center: TOWER, radius: 16, falloff: 0.45 },
    { kind: 'flatten', center: LOT, radius: 45, falloff: 0.2 },
  ];
  const paths = [
    path('trail_main', TRAIL, WIDTH.trail, 'dirt', { smooth: TRAIL_SMOOTH }),
    path('lot_trailhead', [[144, 4.5], [172, -16.5]], 14, 'paved', { markings: false }),
    path('lot_drive', LOT_DRIVE, 6, 'paved', { markings: false }),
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
  const dressing = {
    areas: [
      areaTemplate('summit', TOWER),
      areaTemplate('summit_core', TOWER),
      { ...areaTemplate('lakeside', [-60, 60]), radius: 80 },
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
    ],
  };
  // On the catwalk, mid-way along the side that faces the view best (the corner posts stay out of the middle of the frame).
  const towerRot = props[0].rotationY as number;
  const catwalk = (to: Vec2): Vec2 => {
    const dx = to[0] - TOWER[0], dz = to[1] - TOWER[1];
    const axes: Vec2[] = [[Math.sin(towerRot), Math.cos(towerRot)], [Math.cos(towerRot), -Math.sin(towerRot)]];
    let best: Vec2 = axes[0], dot = -Infinity;
    for (const [ax, az] of axes) for (const sgn of [1, -1]) {
      const d = (ax * dx + az * dz) * sgn;
      if (d > dot) [dot, best] = [d, [ax * sgn, az * sgn]];
    }
    return [TOWER[0] + best[0] * CATWALK, TOWER[1] + best[1] * CATWALK];
  };
  const markers = [spawn([LOT[0] - 6, LOT[1] - 2], TOWER)];
  const views = [
    view('lookout', catwalk(TOWN_CENTRE), TOWN_CENTRE, LOOKOUT_EYE),
    view('lookout_fire', catwalk(FIRE_SITE), FIRE_SITE, LOOKOUT_EYE),
    view('lookout_lake', catwalk(LAKE_CENTRE), LAKE_CENTRE, LOOKOUT_EYE),
    view('summit', [TOWER[0] - 10, TOWER[1] + 6], LAKE_CENTRE),
    view('trail', TRAIL[8], LAKE_CENTRE),
    view('trailhead', [LOT[0] - 4, LOT[1] + 4], TOWER),
    view('lake_shore', LAKE_SHORE_VIEW, [-230, -20]),
    view('beetle_kill', [BEETLE.center[0] + 40, BEETLE.center[1] + 30], BEETLE.center),
    view('lake_east', [-110, 80], [-230, -60]),
  ];
  return { patches, paths, zones, props, dressing, markers, triggers: [], lake: LAKE, views };
}

// ================================================================ map 3: fire camp

const FIRE_SITE: Vec2 = [-398, -263];
const TURNAROUND: { center: Vec2; r: number } = { center: [-397.5, -247], r: 9.5 };
const CABIN: Vec2 = [-452, -154];
/** The lake road: off the fire road, east through the woods to a pull-out on the bank above the lake's west shore. */
const LAKE_ROAD: Vec2[] = [[-408.6, -2], [-386, -7], [-362, -3], [-342, -8], [-328, -10]];
/** At the top of the bank, looking out over the west shore (open ground runs down to the water). */
const LAKE_PULLOUT: Vec2[] = [[-333, -8], [-321, -12]];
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
    // A low knoll under the fire site, so it shows against the hill from the lookout.
    { kind: 'raise', center: [-394, -268], radius: 50, amount: 7 },
    { kind: 'flatten', center: [-455, -153], radius: 26, falloff: 0.5 },
    { kind: 'flatten', center: [-400, -245], radius: 24, falloff: 0.5 },
    // The engine shed's pad, cut into the knoll's flank.
    { kind: 'flatten', center: [-414, -236.5], radius: 15, falloff: 0.45 },
  ];
  const paths = [
    path('fire_road', road, WIDTH.fireRoad, 'gravel'),
    path('turnaround', loop, 4.5, 'gravel'),
    path('cabin_drive', [[-445, -154], [-425, -152.5], [-404, -150]], 3.5, 'gravel'),
    path('lake_road', LAKE_ROAD, WIDTH.lakeRoad, 'gravel', { smooth: LAKE_ROAD_SMOOTH }),
    path('lake_pullout', LAKE_PULLOUT, 8, 'gravel'),
  ];
  const zones = [
    // Thick forest up the hill; along the highway the valley's open woodland (world.json) carries on.
    zone('forest', [[FIRE_WOODS.minX, FIRE_WOODS.minZ], [FIRE_WOODS.maxX, FIRE_WOODS.minZ], [FIRE_WOODS.maxX, 40], [FIRE_WOODS.minX, 40]], SPECIES, 0.85, 400),
    zone('cabin_clearing', ellipse([-461, -153], [34, 23], 14), MEADOW_SPECIES, 0.02, 401),
    zone('landing_clearing', ellipse([-398, -244], [26, 26], 12), MEADOW_SPECIES, 0.03, 402),
    zone('fire_clearing', ellipse(FIRE_SITE, [16, 13], 10), MEADOW_SPECIES, 0, 403),
    // Open oak ground where the lake road comes out above the west shore.
    zone('west_shore', ellipse([-298, -15], [40, 48], 14), MEADOW_SPECIES, 0.06, 404),
  ];
  const props = [
    structure('cabin', CABIN, Math.PI / 2, 'cabin', { footprint: [11.5, 8], label: 'Cabin' }),
    structure('woodpile', [-466, -144], 0, 'woodpile', { label: 'Woodpile' }),
    structure('propane_tank', [-439, -145], 0, 'tank', { shape: 'tank', label: 'Propane tank' }),
    structure('landing_shed', [-414, -236.5], Math.PI / 2, 'shed', { footprint: [14, 8], label: 'Engine landing' }),
  ];
  const dressing = {
    areas: [{ ...areaTemplate('lakeside', [-285, -15]), id: 'lakeside_west', radius: 70 }],
    // The whole shoreline; only the stretch near the play area is dressed (config.world.detailMargin).
    paths: [pathTemplate('shore_reeds'), pathTemplate('shore_stones')],
  };
  // The player starts on the highway at the fire road's mouth.
  const markers = [spawn([-392, 100], [-404, 60])];
  const views = [
    view('junction', [-380, 112], [-405, 40]),
    view('lake_road', [-395, -5], [-300, -15]),
    view('lake_pullout', [-324, -11], [-160, -10]),
    view('west_shore', [-292, -24], [-120, 10]),
    view('road_in', [-408, -60], [-400, -200]),
    view('cabin', [-418, -152], CABIN),
    view('landing', [-388, -252], [-414, -236.5]),
    view('fire_site', [-385, -275], TOWER),
  ];
  const triggers = [
    { id: 'fire_site', shape: 'sphere', position: [FIRE_SITE[0], 1, FIRE_SITE[1]], size: [14], tags: ['fireSite'] },
  ];
  return { patches, paths, zones, props, dressing, markers, triggers, views };
}

// ================================================================ map 2: town

const TOWN_STREETS: Record<string, Vec2[]> = {
  main_street: [[-871, -95], [-870, -10], [-870, 87], [-869, 180], [-868, 272]],
};
const TOWN_LANES: Record<string, Vec2[]> = {
  lane_nw_1: [[-1090, -32.5], [-1001, -41], [-918, -45], [-872, -42]],
  lane_nw_2: [[-1092, 19], [-1001, 22], [-918, 15], [-872, 18]],
  lane_west: [[-1090, -32], [-1095.5, 24.4], [-1091, 94], [-1087, 181]],
  lane_ne_1: [[-868, -43.6], [-807, -48], [-751, -39.5], [-729, -24]],
  lane_ne_2: [[-868, 8], [-807, 2], [-751, 10.6], [-723, 24]],
  lane_sw_1: [[-1089, 131], [-1015, 140], [-946, 147], [-872, 147]],
  lane_se_1: [[-866, 145], [-807, 148], [-739, 137]],
  lane_sw_2: [[-1085, 179], [-1001, 202], [-932, 210.5], [-872, 209]],
  lane_se_2: [[-866, 208], [-807, 215], [-729, 194]],
  lane_sw_diag: [[-1018, 140], [-1027.5, 169], [-1016.4, 200]],
};
const FIRE_STATION: Vec2 = [-1040, 71.7];
const PADDOCK = { min: [-714, 163] as Vec2, max: [-652, 230] as Vec2 };

function town(sampler: { height(x: number, z: number): number }) {
  const m = MAPS.town;
  const patches = [
    { kind: 'flatten', center: [-900, 80], radius: 300, falloff: 0.6 },
    { kind: 'flatten', center: FIRE_STATION, radius: 30, falloff: 0.5 },
  ];
  const paths = [
    ...Object.entries(TOWN_STREETS).map(([id, pts]) => path(id, pts, WIDTH.street, 'paved')),
    ...Object.entries(TOWN_LANES).map(([id, pts]) => path(id, pts, WIDTH.lane, 'gravel')),
    path('fire_station_apron', [[FIRE_STATION[0], 82], [FIRE_STATION[0], 91]], 16, 'paved', { markings: false }),
  ];

  // Landmarks first (reference positions), then houses along every street.
  interface B { id: string; role: string; x: number; z: number; rot: number; w: number; d: number; params: Obj }
  const blds: B[] = [];
  const land = (id: string, role: string, at: Vec2, rot: number, w: number, d: number, params: Obj = {}) =>
    blds.push({ id, role, x: at[0], z: at[1], rot, w, d, params: { footprint: [w, d], ...params } });
  land('fire_station', 'fireStation', FIRE_STATION, 0, 26, 17, { label: 'Fire station' });
  land('care_home', 'careHome', [-788, 42], 0, 37.5, 22, { label: 'Care home' });
  land('shop_01', 'shop', [-922, 68], 0, 20, 13, { awning: true, label: 'Shop' });
  land('shop_02', 'shop', [-850, 67.5], 0, 18, 13, { awning: true, label: 'Shop' });
  land('shop_03', 'shop', [-826, 69], 0, 18, 13, { awning: true, label: 'Shop' });
  land('shop_04', 'shop', [-893, 108], Math.PI, 19, 13, { awning: true, label: 'Shop' });
  land('shop_05', 'shop', [-846, 109], Math.PI, 19, 13, { awning: true, label: 'Shop' });
  land('barn', 'barn', [-695, 178], 0, 26, 14, { label: 'Barn' });
  land('trailer', 'trailer', [-672, 214], 0.3, 9, 2.6, { label: 'Trailer' });

  const lines = [
    { id: 'highway', half: WIDTH.highway / 2, line: HIGHWAY },
    ...paths.map((p) => ({ id: p.id, half: p.width / 2, line: p.points as Vec2[] })),
  ];
  const HOUSE = { width: [10, 15] as Vec2, depth: [8, 12] as Vec2, setback: [5, 9] as Vec2, gap: [11, 24] as Vec2 };
  const GAP = { road: 1.5, building: 3, edge: 22 };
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
  function fits(b: { x: number; z: number; rot: number; w: number; d: number }): boolean {
    const pts = footprintPoints(b);
    let lo = Infinity, hi = -Infinity;
    for (const [x, z] of pts) {
      if (Math.abs(x - m.center[0]) > half - GAP.edge || Math.abs(z - m.center[1]) > half - GAP.edge) return false;
      if (x > PADDOCK.min[0] - 4 && x < PADDOCK.max[0] + 4 && z > PADDOCK.min[1] - 4 && z < PADDOCK.max[1] + 4) return false;
      const h = sampler.height(x, z);
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
      for (const l of lines) if (nearest(x, z, l.line).d < l.half + GAP.road) return false;
    }
    if (hi - lo > 1.1) return false;
    for (const o of blds) {
      const c = Math.cos(o.rot), s = Math.sin(o.rot);
      for (const [x, z] of pts) {
        const dx = x - o.x, dz = z - o.z;
        const lx = dx * c - dz * s, lz = dx * s + dz * c;
        if (Math.abs(lx) < o.w / 2 + GAP.building && Math.abs(lz) < o.d / 2 + GAP.building) return false;
      }
    }
    return true;
  }
  let n = 0;
  function houseRow(line: Vec2[], halfWidth: number, from = 0, to = 1) {
    const wk = walker(line);
    for (const side of [1, -1]) {
      let s = wk.length * from + range(HOUSE.gap) / 2;
      while (s < wk.length * to - 4) {
        const w = range(HOUSE.width), d = range(HOUSE.depth);
        const p = wk.at(s + w / 2);
        const nx = -p.tz * side, nz = p.tx * side; // away from the street
        const off = halfWidth + range(HOUSE.setback) + d / 2;
        const b = { x: p.x + nx * off, z: p.z + nz * off, rot: facing(-nx, -nz), w, d };
        if (fits(b)) {
          n++;
          blds.push({ id: `house_${String(n).padStart(3, '0')}`, role: 'house', ...b, params: { footprint: [r1(w), r1(d)], variant: n } });
          s += w + range(HOUSE.gap);
        } else s += 3;
      }
    }
  }
  for (const pts of Object.values(TOWN_LANES)) houseRow(pts, WIDTH.lane / 2);
  houseRow(TOWN_STREETS.main_street, WIDTH.street / 2);

  const props = blds.map((b) => structure(b.id, [b.x, b.z], b.rot, b.role, b.params));

  const core: Vec2[] = [[-1112, -62], [-860, -72], [-722, -62], [-712, 40], [-732, 132], [-722, 226], [-1112, 228]];
  const zones = [
    zone('forest', square(m.center, m.size), SPECIES, 0.85, 500),
    // Thinner toward the east, so the town shows from the lookout.
    zone('east_woods', [[-760, -170], [-640, -170], [-640, 330], [-760, 330]], SPECIES, 0.5, 503),
    zone('town_yards', core, { oak: 0.7, pine: 0.3 }, 0.1, 501, 0),
    // Open fields on the town's east side: from the edge of town the lookout hill rises over the far treeline.
    zone('east_fields', EAST_FIELDS.town, MEADOW_SPECIES, 0, 504),
    zone('paddock', [[PADDOCK.min[0], PADDOCK.min[1]], [PADDOCK.max[0], PADDOCK.min[1]], [PADDOCK.max[0], PADDOCK.max[1]], [PADDOCK.min[0], PADDOCK.max[1]]], MEADOW_SPECIES, 0, 502),
  ];
  const dressing = {
    areas: [],
    paths: [
      { ...streetTrees, id: 'main_street_trees', path: 'main_street', seed: 81, from: 0, to: 1, spacing: 20, offset: [5.5, 8] },
      { ...streetTrees, id: 'lane_sw_1_trees', path: 'lane_sw_1', seed: 82, spacing: 18, offset: [3.5, 5.5], chance: 0.5 },
      { ...streetTrees, id: 'lane_nw_1_trees', path: 'lane_nw_1', seed: 83, spacing: 18, offset: [3.5, 5.5], chance: 0.5 },
      { ...vergeGrass, id: 'main_street_verge', path: 'main_street', seed: 84, offset: [4, 6] },
    ],
  };
  const markers = [spawn([-842, 96], [-1000, 92])];
  const views = [
    view('main_street', [-866, 200], [-870, -60]),
    view('highway_west', [-760, 98], [-1100, 92]),
    view('fire_station', [-1018, 100], FIRE_STATION),
    view('shops', [-905, 92], [-830, 70]),
    view('barn', [-735, 150], [-690, 185]),
    view('to_lookout', [-700, 105.5], TOWER),
  ];
  return { patches, paths, zones, props, dressing, markers, triggers: [], houses: n, views };
}

// ================================================================ templates (from the original world's dressing)

const original = JSON.parse(readFileSync(`${root}src/data/backups/level-original.json`, 'utf8'));
function areaTemplate(id: string, center: Vec2) {
  const a = original.dressing.areas.find((x: { id: string }) => x.id === id);
  return { ...a, center };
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
const { composeWorld, mergeGround, validateWorld } = await vite.ssrLoadModule('/src/world/worldDef.ts');
const { validateLevel } = await vite.ssrLoadModule('/src/world/levelValidate.ts');
const { formatLevelJson } = await vite.ssrLoadModule('/src/world/levelFormat.ts');
const { playAreaOf, polygonDistance, nearestEdge } = await vite.ssrLoadModule('/src/world/playArea.ts');
await vite.close();

type MapId = keyof typeof MAPS;
const all = Object.values(MAPS).map(({ center: [cx, cz], size }) => [cx - size / 2, cz - size / 2, cx + size / 2, cz + size / 2]);
const [minX, minZ, maxX, maxZ] = [0, 1, 2, 3].map((k) => (k < 2 ? Math.min : Math.max)(...all.map((r) => r[k])));
const VALLEY_REACH = 350;


const world = {
  version: 1,
  maps: Object.entries(MAPS).map(([id, mm]) => ({ id, name: mm.name })),
  start: 'lake-lookout',
  patches: worldPatches,
  paths: [path('highway', HIGHWAY, WIDTH.highway, 'paved', { smooth: HIGHWAY_SMOOTH })],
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
/** Map `id`'s ground as the game builds it: the whole world's, with `maps` standing for every map. */
const groundOf = (maps: Record<string, Obj>, id: MapId, keepPath?: (p: { id: string }) => boolean) => {
  const ctx = composeWorld(world, maps, id, opts);
  const g = mergeGround(maps[id], ctx);
  return new HeightSampler(keepPath ? { ...g, paths: g.paths.filter(keepPath) } : g, config.height, ctx.basin);
};

const llBody = lakeLookout();
const fsBody = fireCamp();
const ll = level('lake-lookout', llBody);
const fsm = level('fire-camp', fsBody);
const draft: Record<string, Obj> = { 'lake-lookout': ll, 'fire-camp': fsm, town: level('town', { ...town({ height: () => 0 }), props: [] }) };
// The trailhead lot sits at the level of the smoothed highway where its drive joins, so the drive is flat.
{
  const lot = (ll.terrain.patches as { kind: string; center: Vec2; height?: number }[]).find((p) => p.kind === 'flatten' && p.center === LOT)!;
  const join = nearest(LOT_DRIVE[0][0], LOT_DRIVE[0][1], HIGHWAY);
  for (let i = 0; i < 3; i++) lot.height = r3(groundOf(draft, 'lake-lookout', (p) => p.id === 'highway').nearestPath(join.px, join.pz).y);
}
// The town's houses need the town's ground (the whole world's): build it once without them.
seed = 7;
const twBody = town(groundOf(draft, 'town'));
const maps: Record<string, Obj> = { 'lake-lookout': ll, town: level('town', twBody), 'fire-camp': fsm };
const views = [
  ...llBody.views.map((v) => ({ map: 'lake-lookout', ...v })),
  ...twBody.views.map((v) => ({ map: 'town', ...v })),
  ...fsBody.views.map((v) => ({ map: 'fire-camp', ...v })),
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
  for (const p of resampleSpline(TRAIL, 5) as Vec2[]) within('lake-lookout', 'the trail', p, 15);
  for (const p of resampleSpline([...FIRE_ROAD, FIRE_SITE], 5) as Vec2[]) within('fire-camp', 'the fire road', p, 10);
  for (const p of resampleSpline(LAKE_ROAD, 5) as Vec2[]) within('fire-camp', 'the lake road', p, 10);
  if (out.length) {
    console.error(`Outside the play area:\n  ${[...new Set(out)].join('\n  ')}`);
    process.exit(1);
  }
}

const llSampler = groundOf(maps, 'lake-lookout');
const H = (p: Vec2) => llSampler.height(p[0], p[1]);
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
const trail = grade(TRAIL, H, 4);
{
  const fsSampler = groundOf(maps, 'fire-camp');
  const end = LAKE_PULLOUT[1];
  const lr = grade(LAKE_ROAD, (p) => fsSampler.height(p[0], p[1]), 6);
  if (process.argv.includes('--steep')) for (const x of lr.steep) console.info(`  lake road steep ${(x.g * 100).toFixed(0)}% at ${x.at.map((v) => v.toFixed(0)).join(', ')}`);
  console.info(`Lake road: ${lr.text}; pull-out ${(-fsSampler.waterDepth(end[0], end[1])).toFixed(1)} m above the water, ${fsSampler.lake.distance(end[0], end[1]).toFixed(1)} m from the shore`);
}
if (process.argv.includes('--steep')) for (const x of trail.steep) console.info(`  steep ${(x.g * 100).toFixed(0)}% at ${x.at.map((v) => v.toFixed(0)).join(', ')}`);
console.info(`Trail: ${trail.text}`);
console.info(`Lake shore view: ${(-llSampler.waterDepth(...LAKE_SHORE_VIEW)).toFixed(2)} m above the water`);
for (const id of Object.keys(MAPS) as MapId[]) {
  const sm = groundOf(maps, id);
  const { center: [cx, cz], size } = MAPS[id];
  const inside = HIGHWAY.filter(([x, z]) => Math.abs(x - cx) <= size / 2 && Math.abs(z - cz) <= size / 2);
  if (inside.length > 1) console.info(`Highway in ${id}: ${grade(inside, (p) => sm.height(p[0], p[1]), 8).text}`);
}
/** How deep a smoothed path cuts into (or stands above) the land it crosses; `--cuts` lists every 10 m. */
function cuts(id: string, line: Vec2[]) {
  const bare = groundOf(maps, 'lake-lookout', (p) => p.id !== id);
  const cut = (resampleSpline(line, 10) as Vec2[]).map(([x, z]) => ({ at: [x, z], d: bare.height(x, z) - llSampler.height(x, z) }));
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
console.info(`Lookout ${H(TOWER).toFixed(1)} m; lot ${H(LOT).toFixed(1)} m; water ${llSampler.waterLevel.toFixed(1)} m; town ${H(MAPS.town.center).toFixed(1)} m`);
console.info(`Sight lookout -> town centre (roofs, 5 m): ${sight(TOWER, LOOKOUT_EYE, TOWN_CENTRE, 5)}`);
console.info(`Sight town -> lookout tower top: ${sight([-760, 98], EYE, TOWER, 20)}`);
console.info(`Sight fire site -> lookout tower top: ${sight([-385, -275], EYE, TOWER, 20)}`);
for (const id of Object.keys(MAPS) as MapId[]) console.info(`${id}: square ${MAPS[id].size} m at ${MAPS[id].center.join(', ')}${PLAY_AREAS[id] ? `, play area ${PLAY_AREAS[id]!.length} points` : ', whole square played'}`);
console.info(`Town: ${twBody.houses} houses, ${(twBody.props as unknown[]).length} structures; ${views.length} screenshot views`);

if (!CHECK) {
  writeFileSync(`${root}src/data/world.json`, formatLevelJson(world));
  for (const [id, l] of Object.entries(maps)) writeFileSync(`${root}src/data/maps/${id}.json`, formatLevelJson(l));
  writeFileSync(`${root}scripts/shot-views.json`, `${JSON.stringify(views, null, 1).replace(/\n\s+(-?[\d.]+,?)/g, ' $1').replace(/\n\s+\]/g, ' ]')}\n`);
  console.info(`Wrote src/data/world.json, ${Object.keys(maps).map((id) => `maps/${id}.json`).join(', ')} and scripts/shot-views.json`);
}
