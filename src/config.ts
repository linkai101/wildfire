/**
 * Feel and world tunables. Every number a system uses lives here (or in
 * src/art/ for look-related values).
 * Art presets (sky, light, fog, grade) live in src/data/art-presets.json.
 */
import type { QualityLevel } from './core/quality';

export const config = {
  /**
   * The pause menu's Graphics levels (src/core/quality.ts). Each sets these
   * values in the sections below; the sections hold High's values. The game starts on graphicsDefault until the player picks
   * another (saved), or on ?quality=.
   */
  graphicsDefault: 'low',
  graphicsQuality: [
    {
      id: 'low',
      name: 'Low',
      settings: {
        render: { renderScale: 0.5, msaa: 0, bloom: false },
        shadow: { mapSize: 1024, radius: 80 },
        vegetation: { lod01: 35, lod12: 120, shadowDistance: 80 },
        grass: { radius: 35, fadeStart: 22 },
        groundCover: { radius: 24 },
      },
    },
    {
      id: 'medium',
      name: 'Medium',
      settings: {
        render: { renderScale: 0.75, msaa: 2, bloom: true },
        shadow: { mapSize: 2048, radius: 100 },
        vegetation: { lod01: 48, lod12: 145, shadowDistance: 120 },
        grass: { radius: 45, fadeStart: 29 },
        groundCover: { radius: 32 },
      },
    },
    {
      id: 'high',
      name: 'High',
      settings: {
        render: { renderScale: 1, msaa: 4, bloom: true },
        shadow: { mapSize: 2048, radius: 120 },
        vegetation: { lod01: 60, lod12: 170, shadowDistance: 170 },
        grass: { radius: 55, fadeStart: 36 },
        groundCover: { radius: 40 },
      },
    },
  ] as QualityLevel[],

  render: {
    /** Fraction of device pixels rendered. Lower for weak GPUs (set by the Graphics level). */
    renderScale: 1,
    maxPixelRatio: 2,
    fov: 70,
    near: 0.1,
    far: 9000,
    /** MSAA samples for the post-processing target (0 disables). */
    msaa: 4,
    /** Bloom in the post stack (off on Low). */
    bloom: true,
    /** Render distance: beyond start (m, horizontal) the world fades into the sky, fully by end. Keep end below world.outerExtent minus half the playable size. */
    horizonFadeStart: 900,
    horizonFadeEnd: 2100,
  },

  shadow: {
    mapSize: 2048,
    /** Half-width in metres of the shadow frustum that follows the camera. */
    radius: 120,
    /** PCF filter radius (soft edge). */
    softness: 4.5,
    bias: -0.0004,
    normalBias: 0.05,
    /** Distance the light sits from its target along the sun direction. */
    distance: 400,
  },

  world: {
    /** Terrain chunk edge in metres. */
    chunkSize: 100,
    /** Tree scatter chunk edge, on a world grid (m). */
    vegChunkSize: 200,
    /** Far-LOD terrain chunks reach at least this far past the areas' squares (m): the detailed ground runs on past them. */
    apron: 200,
    /** Chunks within this distance of the walkable world (the barrier) get the near LOD; the apron beyond is far only. */
    nearMargin: 100,
    /** Fine tree scatter and kit dressing reach this far past an area's play area, tree and rock colliders this far past the bounds (m); beyond it the squares scatter at vegetation.cellEdge. */
    detailMargin: 60,
    /** The outer landscape's canopy paint deepens from farCanopy to outerCanopy over this distance (m). */
    canopyFade: 700,
    /** Vertex spacing for near and far terrain LODs. */
    nearRes: 2,
    farRes: 10,
    /** Camera distance at which a chunk switches to the far LOD. */
    terrainLodDistance: 190,
    /** Near-LOD chunks are built (in the terrain worker) for eligible chunks whose centre is this close to the camera, and dropped a chunk further out (m). */
    nearStreamRadius: 300,
    /** Near-LOD chunks asked of the worker at once (fewer: it turns to the nearest ones sooner when the camera moves). */
    nearInFlight: 2,
    /** The game reports ready (window.__gameReady, for screenshots) once the near terrain around the camera is in, or after this many frames. */
    readyWaitFrames: 600,
    /** The low-detail landscape reaches this far past the chunk terrain (m). */
    outerExtent: 2500,
    /** Paved roads run on as ribbons this far past the chunk terrain, over the outer landscape (m). */
    roadReach: 1500,
    /** Vertex spacing of the outer landscape (must divide the chunk size). */
    outerRes: 50,
    /** Depth of the skirts that hide cracks between chunks and LODs. */
    skirtDepth: 6,
    /** How strongly far terrain is painted with forest canopy colour at the apron's outer edge (none inside the squares). */
    farCanopy: 0.6,
    outerCanopy: 0.9,
    /** Outer tree instances reach this far past the areas' squares (beyond: painted canopy only). */
    outerTreeReach: 1050,
  },

  height: {
    hillScale: 280,
    hillAmp: 9,
    detailScale: 55,
    detailAmp: 1.6,
    /** Valley floor kept around the map's square before the valley walls start (m). */
    basinMargin: 120,
    /** The walls reach full height bowlEnd - bowlStart past the valley floor (m). */
    bowlStart: 210,
    bowlEnd: 1000,
    bowlAmp: 120,
    bowlNoiseScale: 420,
    ridgedAmp: 45,
    ridgedScale: 260,
    lakeDepth: 5,
    /** Drop just inside the shoreline (a small lip, so the edge reads). */
    lakeShelf: 0.35,
    /** Shoreline smoothing step, signed-distance grid cell, and how far past the shore the basin reaches (m). */
    lakeOutlineStep: 3,
    lakeGridCell: 1.5,
    lakeShoreReach: 45,
    /** The shore clamp fades out over the last part of its reach (fraction of the reach where the fade starts). */
    lakeShoreFade: 0.6,
    /** Rise per metre of the lake shore (keeps the shore gentle). */
    shoreSlope: 0.08,
    /** The old high-water line sits this far below the lowest point of the lake rim (the authored outline is that old shore). */
    lakeFreeboard: 0.4,
    /**
     * The lake has dropped (years of drought): the water now sits `lakeDrawdown` m under the old line, and a dried
     * bed `lakeExposed` m wide runs from the old shore down to it. At the old line a small cut bank (`lakeScarp` m
     * high over `lakeScarpWidth` m) shows where the waves used to reach; `lakeBedRipple` m of noise roughs up the bed.
     */
    lakeDrawdown: 3.2,
    lakeExposed: 26,
    lakeScarp: 0.55,
    lakeScarpWidth: 2.5,
    lakeBedRipple: 0.18,
    /** Extra width over which trails blend back into natural ground. */
    pathBlend: 7,
    /** Bank blend beside roads with a smoothed profile (`smooth`), which cut and fill more (m). */
    /** A smoothed road cuts or fills at most this much (m), eased over roadMaxCutEase (m) of its length. */
    roadMaxCut: 5,
    roadMaxCutEase: 80,
    roadBankBlend: 20,
    /** ...widened where the road cuts or fills: this many metres out per metre of height, up to roadBankMax (m). */
    roadBankRun: 7,
    roadBankMax: 90,
    /** Spacing when resampling path splines. */
    pathSampleStep: 4,
    /** How far each path surface sits below its banks at the centreline (m): trails are worn in, roads are level. */
    pathDip: { dirt: 0.12, gravel: 0.05, paved: 0 },
    /**
     * Painted edge of each path surface: full colour out to `inner` x half-width,
     * fading to nothing `outer` metres past the edge. Paved edges are crisp.
     */
    pathEdge: {
      dirt: { inner: 0.6, outer: 0.8 },
      gravel: { inner: 0.8, outer: 0.5 },
      paved: { inner: 0.94, outer: 0.15 },
    },
  },

  vegetation: {
    /** Jittered-grid cell size inside and outside the playable area. */
    cellInner: 5,
    cellOuter: 11,
    /** Outer tree chunks within edgeRing (m) of the map's square use cellEdge instead, so density carries on past the edge. */
    cellEdge: 6,
    edgeRing: 300,
    /** LOD boundaries (metres) and dithered crossfade width. */
    lod01: 60,
    lod12: 170,
    fade: 10,
    /** Refill LOD instance lists after moving this far or turning this much. */
    refreshDistance: 4,
    refreshAngleDeg: 6,
    /** Far cards and the near-instance list refresh after moving this far. */
    farRefreshDistance: 25,
    /** ...or after the sun axes change by this much (sum of component changes). */
    refreshSun: 0.02,
    /** Trees are drawn only inside the view cone, except within this radius (canopies overhead). */
    coneNear: 14,
    /** Extra view-cone angle beyond the refresh angle (degrees), for wide canopies at the frame edge. */
    coneMarginDeg: 8,
    /** Tree shadows (reduced stand-ins) out to this distance, for trees within this margin (m) of the shadow map. */
    shadowDistance: 170,
    shadowMargin: 12,
    /** Trees beyond this are culled. */
    maxDistance: 3000,
    /** 0 = flat, 1 = vertical. Trees avoid steeper ground. */
    maxSlope: 0.5,
    lakeMargin: 4,
    trailMargin: 2.5,
    /** Organic clearings: noise scale, threshold and soft edge. */
    clearingScale: 150,
    clearingThreshold: -0.3,
    clearingSoftness: 0.35,
    scaleMin: 0.7,
    scaleMax: 1.35,
    /** Random per-instance brightness variation. */
    tintJitter: 0.14,
    /** Density multiplier for the outer landscape. */
    outerDensity: 0.9,
    /** Normals flatten toward "up" between these distances (far trees read as silhouettes). */
    flattenStart: 80,
    flattenEnd: 600,
    flattenAmount: 0.35,
  },

  /**
   * Habitats (src/world/habitat.ts): what grows where, for the ground colour
   * and the ground cover. Rebuild to see ground colour changes.
   */
  habitat: {
    /** Forest density is averaged over this radius (m) for the ground's colour, so the forest floor fades in at zone edges. */
    forestBlur: 28,
    /** ...sampled on a grid this fine (m) and interpolated. */
    forestBlurGrid: 8,
    forestFrom: 0.15,
    forestTo: 0.55,
    shoreWidth: 7,
    trailEdgeWidth: 2.2,
    /** Dryness gain from the patch noise, from slopes facing `dryAspect`, and per metre of knoll (hollows are greener). */
    patchGain: 1.2,
    aspectGain: 0.35,
    reliefGain: 0.06,
    /** Radius (m) the relief compares against. */
    reliefRadius: 14,
    /** Direction (x, z) the sunniest, driest slopes face, and how strongly steepness counts. */
    dryAspect: [0.35, 1] as [number, number],
    aspectSteepness: 3,
    /** Litter dabs on the forest floor: noise scale (m) and coverage. */
    litterScale: 6,
    litterAmount: 0.7,
    /** How strongly trail edges look trampled, and the shore wet and green. */
    trampled: 0.55,
    /** Slope (0 flat .. 1 vertical) where the rock colour starts to show on steep ground, and where it is full. */
    rockSlope: [0.28, 0.5] as [number, number],
    /** How much of the steep-ground rock colour shows on a path's own banks (0 = grassed, 1 = full rock). */
    bankRock: 0.2,
    /** How much dirt shows through gravel. */
    gravelDirt: 0.45,
    /**
     * Ground under a paved road is painted road grey this far (m) inside its asphalt edge, so terrain
     * poking through the road (coarse distant chunks) is grey, not grass, and no grey reaches past the edge.
     */
    underRoadInset: 1.5,
    shoreWet: 0.85,
    shoreGreen: 0.6,
    /**
     * The dried lakebed (see height.lakeDrawdown): the bleached ring reaches `ringDepth` m under the old line (and
     * `ringAbove` over it); fainter rings, where the water stood in earlier summers, every `ringSpacing` m down, at
     * `ringFaint`; the cracked mud's mottle; and how far over the water the mud stays damp and dark (m).
     */
    lakebed: { ring: 0.95, ringDepth: 0.7, ringAbove: 0.15, ringSpacing: 0.7, ringFaint: 0.4, mottle: 0.3, damp: 0.8 },
  },

  /** Kit ground cover near the player (GroundCover.ts), chosen per spot by habitat. Live. */
  groundCover: {
    enabled: true,
    /** Out on the dried lakebed, this share of plants (but the reeds at the water) is left out. */
    lakebedBare: 0.9,
    /** Radius around the camera, and the dithered fade width at its edge. */
    radius: 40,
    fade: 10,
    /** Time spent building new tiles per frame (ms; at least one tile), nearest first. */
    buildBudgetMs: 2,
    /** One candidate spot per cell (m). */
    cell: 1.25,
    /** Steepest ground (0 flat .. 1 vertical), how much plants lean with the ground, and sink per unit scale. */
    maxSlope: 0.4,
    followGround: 0.6,
    sink: 0.03,
    /** Plants grow in patches: patch size (m) and how strongly planting chance follows it (0 = even). */
    clumpScale: 7,
    clumping: 0.85,
    /** Per habitat: chance a spot is planted, and the kit sets it draws from (weights). */
    habitats: {
      forestFloor: { density: 0.8, models: { fern: 3, clover: 2, plantLeafy: 1.2, groundcover: 1, mushroom: 0.5 } },
      meadow: { density: 0.45, models: { clover: 3, grassShort: 3.5, groundcover: 1, petals: 0.6, plantLeafy: 0.3 } },
      shore: { density: 0.75, models: { reed: 5, plantLeafy: 1, clover: 1 } },
      trailEdge: { density: 0.22, models: { clover: 2, grassShort: 2, petals: 1 } },
    } as Record<'forestFloor' | 'meadow' | 'shore' | 'trailEdge', { density: number; models: Record<string, number> }>,
    /** Scale range per kit set (kit models come in their own sizes). */
    scale: {
      fern: [0.24, 0.4],
      clover: [0.2, 0.32],
      plantLeafy: [0.18, 0.3],
      groundcover: [0.35, 0.6],
      mushroom: [0.28, 0.45],
      petals: [0.5, 0.9],
      reed: [0.5, 0.75],
      grassShort: [0.35, 0.55],
    } as Record<string, [number, number]>,
  },

  grass: {
    enabled: true,
    /** Out on the dried lakebed, this share of tufts is left out (a few weeds come up in the mud). */
    lakebedBare: 0.94,
    /** Radius around the camera that holds grass tufts, and one candidate tuft per cell (m). */
    radius: 55,
    cell: 0.48,
    /** Tuft buffer size (rebuild); tufts past it are dropped. */
    maxInstances: 60000,
    /** Wind sway multiplier for the tufts. */
    sway: 0.45,
    /** Height multiplier and how quickly tufts shrink to nothing at the edge. */
    height: 1,
    fadeStart: 36,
    /** Tufts take the ground colour from a grid this coarse (m; the near terrain's vertex spacing). */
    colorStep: 2,
    /** Slope (0 flat .. 1 vertical) where tufts start to thin out, and past which none grow: steep banks thin, not bare at a line. */
    slopeThin: 0.2,
    maxSlope: 0.34,
    /** Time spent building new tiles per frame (ms; at least one tile). Missing tiles fill in nearest first. */
    buildBudgetMs: 3,
  },

  wind: {
    strength: 0.22,
    speed: 0.9,
    gust: 0.45,
  },

  ridges: {
    seed: 11,
    radii: [2700, 3500, 4400, 5600],
    /** Peak height above y=0 for each layer. */
    heights: [480, 800, 1150, 1600],
    /** How jagged each layer's silhouette is (0..1). */
    roughness: [0.6, 0.5, 0.4, 0.3],
    /** Small pine-like teeth on the nearest layers. */
    treeJag: [6, 0, 0, 0],
    segments: 900,
    baseY: -400,
  },

  /**
   * Town buildings (src/world/props/buildings.ts): simple massing for now. A
   * building's footprint comes from its level params; these set height, roof
   * and colour. Colours are sRGB hex; walls pick one by the building's seed.
   */
  buildings: {
    storeyHeight: 3,
    /** Wall height = storeys x storeyHeight; houses get 1 or 2 storeys, this share get 2. */
    twoStoreyShare: 0.35,
    /** Roof rise as a fraction of the building's depth, and eave overhang (m). */
    roofPitch: 0.32,
    overhang: 0.5,
    /** Plinth that hides gaps where the ground slopes, reaching this far below the base (m). */
    plinthDepth: 1.2,
    plinthHeight: 0.35,
    siding: ['#D8C6A0', '#B9C2B0', '#C9A27A', '#E2D7C0', '#A8B4BE', '#C98F6E'],
    trim: '#EFE6D2',
    roofs: ['#4A4E5E', '#6A4E44', '#5C6650', '#3E4656'],
    door: '#5A3E2B',
    shop: { storeys: 1.4, parapet: 1.1, awningDepth: 2.2, awningA: '#B8452E', awningB: '#EFE6D2', awningStripes: 9 },
    fireStation: { storeys: 2, wall: '#A8483A', bayDoor: '#D8CFC0', bays: 3, bayHeight: 3.6 },
    rangerStation: { storeys: 1.2, wall: '#7A5A3A', roof: '#3E5040', porchDepth: 2.4 },
    bridge: { deckThickness: 0.35, railHeight: 1.0, postSpacing: 2.2 },
    /** Downtown row buildings (town.jpg): brick or painted clapboard, flat roofs, a sidewalk out front. */
    storefront: {
      groundFloor: 4.2,
      upperFloor: 3.4,
      /** Sidewalk from the front wall to the kerb (m), and its height above the road. */
      sidewalkDepth: 3.7,
      sidewalkHeight: 0.15,
      sidewalk: '#B4ACA0',
      kerb: '#8A847E',
      brick: ['#9A4A36', '#8A5240', '#A8603F', '#7C4638', '#94604A'],
      painted: ['#D8C6A0', '#B9C2B0', '#E2D7C0', '#A8B4BE', '#C9A27A', '#9FB0A0', '#D6B98E'],
      trim: '#EFE6D2',
      trimDark: '#3A3634',
      signs: ['#2E4A3E', '#5A2E2E', '#2E3A56', '#3A3634'],
      awnings: ['#B8452E', '#2E5A4A', '#3E4A6E', '#B08A3A'],
      awningChance: 0.45,
      falseFront: 1.6,
      parapet: 0.9,
    },
    streetLamp: { height: 4.2, post: '#2C3632', glass: '#F6E2AE' },
    /**
     * The town's fire station (src/world/props/firehouseLayout.ts; mesh and colliders both read that
     * layout). Station space: origin at the footprint's centre, +Z the front (Main Street), +X east.
     * A two-bay apparatus hall on the east side, its gable to the street, with roll-up doors (`bays`:
     * each door's centre x and whether it is open) and a walk-in door in its east wall to the training
     * ground; the crew's two-storey quarters on the west, set back `wing.front`; a hose tower at the
     * quarters' back corner. Inside the hall (walkable): the engine's bay (`engineBay`, its centre
     * `engineZ` along Z, nose to the doors), turnout lockers on the east wall, a hose shelf and a
     * workbench on the back wall, and the orientation corner in the west bay: a notice board on the
     * party wall and two rows of chairs facing it. Furniture collides at least `blockHeight` tall.
     */
    firehouse: {
      footprint: [26, 17] as [number, number],
      wall: 0.3,
      /**
       * Top of the hall's floor over the ground (m). The floor is the station's concrete apron (a driveway path,
       * scripts/build-world.ts) running in under the hall, so this is the road's lift (config.roads.lift): the slab's
       * collider is level with the concrete drawn, and the engine stands on the same.
       */
      slabTop: 0.07,
      /** The hall: its x span, wall height at the eaves, roof rise per metre of half-span, eave overhang (m). */
      hall: { x: [-1.5, 13] as [number, number], eave: 6.2, pitch: 0.55, overhang: 0.45 },
      bays: [
        { x: 2.3, open: true },
        { x: 9.2, open: true },
      ],
      bayDoor: { width: 4.4, height: 4.4, jamb: 0.25 },
      /** Which bay the engine lives in, and its centre along Z (front at engineZ + length / 2). */
      engineBay: 1,
      engineZ: 1.5,
      /** The walk-in door in the hall's east wall (open), centre z, width and height. */
      sideDoor: { z: -4.6, width: 1.2, height: 2.3 },
      /** The quarters: x span, front wall z (set back from the footprint's front), storeys, wall height, roof. */
      wing: { x: [-13, -1.5] as [number, number], front: 6.6, storeys: 2, storey: 2.9, pitch: 0.42, overhang: 0.5, porch: 1.5 },
      /** The hose tower: x and z spans, top of its walls. */
      tower: { x: [-5.4, -1.5] as [number, number], z: [-8.5, -4.6] as [number, number], top: 15.5 },
      /** Inside the hall. Sizes are [width along the wall, height, depth out from it] (m). */
      lockers: { z: [-2.2, 7.6] as [number, number], size: [0.95, 2.0, 0.62] as [number, number, number] },
      hoseShelf: { x: [-0.9, 5.6] as [number, number], size: [0, 1.9, 0.7] as [number, number, number] },
      workbench: { x: [6.6, 10.6] as [number, number], size: [0, 0.95, 0.8] as [number, number, number] },
      board: { z: 0.4, width: 3.2, height: 1.3, bottom: 1.0 },
      chairs: { x: [2.4, 3.7] as [number, number], z: [-1.0, 0.4, 1.8] as number[], size: 0.5 },
      blockHeight: 1.1,
      colors: {
        brick: '#A8483A',
        brickDark: '#8A3B31',
        quarters: '#D9C7A4',
        trim: '#EFE6D2',
        roof: '#4A4E5E',
        door: '#D8CFC0',
        doorDark: '#B9AE9C',
        doorGlass: '#3A4452',
        floor: '#B7B0A4',
        inside: '#D7CCB8',
        steel: '#6E7774',
        locker: '#7F8C87',
        turnout: '#D7AE45',
        turnoutPants: '#5E6646',
        helmet: '#C4472F',
        hose: '#D9C79A',
        wood: '#9C7A55',
        board: '#F1EEE6',
        boardPins: ['#C4472F', '#3E6C8C', '#D7AE45', '#5E7F55'],
        chair: '#3E5C6E',
        lamp: '#F6E2AE',
        emblem: '#C4472F',
      },
    },
    /**
     * The training ground's props (src/world/props/training.ts): drill tower, drafting tank, cones, drums,
     * pallets, hose rack, flagpole, fences, storage container, burn prop and the station's sign.
     */
    training: {
      /** The drill tower: footprint, storeys and storey height, parapet, the stair tower on its east side. */
      drillTower: { footprint: [6, 6] as [number, number], storeys: 4, storey: 3.2, parapet: 1.0, stairWidth: 2.4, penthouse: [2.4, 2.6] as [number, number], concrete: '#A9A398', concreteDark: '#8C867C', stain: '#6E6A64', opening: '#2E2C30', steel: '#5B605E', pipe: '#C4472F', shutter: '#B8452E' },
      /** The portable folding tank the engine drafts from: size, wall height, water depth (m). */
      dropTank: { size: [3.6, 3.6] as [number, number], height: 0.85, water: 0.72, vinyl: '#3F6F96', vinylDark: '#2F5676', frame: '#8E9592', water1: '#5E97A0' },
      cone: { height: 0.72, radius: 0.19, base: 0.4, orange: '#E2632E', white: '#F1ECE2' },
      drum: { radius: 0.29, height: 0.88, colors: ['#9A4A36', '#3E6C8C', '#3A3C3E', '#6E7F5A'] },
      pallet: { size: [1.2, 0.14, 1.0] as [number, number, number], wood: '#B39268' },
      hoseRack: { length: 3.4, height: 2.0, spread: 1.4, wood: '#8A6A4A', hoses: ['#D9C79A', '#C9B47E', '#D8CDB0'] },
      flagpole: { height: 9, flag: [1.6, 1.0] as [number, number], pole: '#E4E0D8', red: '#B8392F', white: '#F1ECE2', blue: '#2E3E62', sway: 0.6 },
      fence: { height: 1.15, postSpacing: 2.5, post: 0.14, rail: 0.08, sink: 0.6, wood: '#9C8466' },
      container: { size: [6.1, 2.6, 2.44] as [number, number, number], color: '#6E7F5A', dark: '#56654A' },
      propHouse: { footprint: [3.6, 3.0] as [number, number], height: 2.6, ply: '#D2B88E', char: '#3A3230', frame: '#8A6A4A' },
      sign: { width: 3.2, height: 1.1, base: 0.6, brick: '#A8483A', board: '#EFE6D2', stripe: '#C4472F' },
    },
    /**
     * What the lake's drop left high and dry (src/world/props/lakeside.ts): weathered wood, the old water's stain.
     * The dock: length, width, deck height over its origin on the old shore, how far its piles reach under it,
     * plank width, gap and thickness, the share of planks gone, pile size and spacing, and how far under the deck
     * the stain line runs. The staff gauge: post height and the stain's height over its base (set per gauge), post
     * and board sizes, where the board starts, a tick every `tick` m.
     */
    lakeside: {
      wood: '#9C9282',
      woodDark: '#6E665C',
      stain: '#5E5E44',
      dock: { length: 16, width: 2.2, deck: 0.45, pileDepth: 2.6, plank: 0.24, gap: 0.03, thick: 0.05, missing: 0.06, pile: 0.18, pileSpacing: 2.6, stainBelowDeck: 0.25 },
      gauge: { height: 2.6, stain: 1.6, post: 0.12, boardWidth: 0.16, boardThick: 0.025, from: 0.2, tick: 0.1, tickHeight: 0.035, board: '#ECE8DC', ink: '#26262C', red: '#B04430', stainAmount: 0.55 },
    },
    /**
     * Fire lookout tower (src/world/props/lookoutLayout.ts; mesh and colliders
     * both read that layout). A tapered timber frame of braced bays; inside it
     * a square-spiral stair, one flight per bay along each face in turn with a
     * landing at each corner, comes up through a hatch in the catwalk. Tower
     * space: +Z is the front, where the open bay lets you in.
     */
    lookout: {
      /** Top of the catwalk floor above the ground (m); scripts/build-world.ts puts the lookout views on it. */
      deckHeight: 14,
      deckThickness: 0.22,
      /** Half the frame's width at the ground and under the deck (m). */
      baseHalf: 5.3,
      topHalf: 3.85,
      bays: 4,
      /** Member sizes (m): legs, horizontal girts, diagonal braces, joists. */
      leg: 0.34,
      girt: 0.2,
      brace: 0.14,
      joist: 0.12,
      /** Concrete piers under the legs: half-width and height above the ground; `below` (m) hides uneven or coarse ground. */
      pier: { half: 0.5, above: 0.35, below: 1.8 },
      /**
       * Half-widths of the catwalk deck and of the cab on it (m): a catwalk
       * runs round the cab, and the stair comes up through it, its outer
       * handrail in line with the catwalk railing. The deck's edge covers the
       * legs' tops (topHalf + leg / 2).
       */
      deckHalf: 4.02,
      cabHalf: 2.9,
      /** Cab: wall below the sills, window band, roof rise (m). */
      cabWall: 1.0,
      windowHeight: 1.5,
      /**
       * The cab's window wall: each side is `windowBays` equal bays between
       * corner posts; the door fills one bay of the front (solid wall round
       * it). Sizes (m): mullion post and corner post (square), the head beam
       * over the windows, and the sill: a ledge `sillDepth` deep inside the
       * wall, `sillLip` proud outside, `sillThick` thick. `bareWalls`: walls with no ledge inside (the kitchen's:
       * its worktops stand flush against it and are its sill).
       */
      windowBays: 5,
      frame: { post: 0.08, corner: 0.16, head: 0.2, sillDepth: 0.2, sillLip: 0.04, sillThick: 0.04, bareWalls: ['left'] as ('front' | 'right' | 'back' | 'left')[] },
      roofRise: 1.7,
      /**
       * The roof: its eaves reach `roofOverhang` x the catwalk's half-width,
       * and stand on a slab `roofThickness` (m) thick (a fascia at the edge and
       * a flat soffit under the overhang), the hipped pyramid on top.
       */
      roofOverhang: 1.03,
      roofThickness: 0.16,
      /**
       * Stair (scenery for now: colliders close its foot and its
       * head, and interactions take you up and down). Centreline distance
       * from the middle, clear width, riser aimed for. It climbs inside the
       * frame, beside the cab, and comes up through an opening in the catwalk.
       */
      stairOffset: 3.5,
      stairWidth: 0.96,
      riser: 0.17,
      /** Handrail and catwalk railing height (m). */
      railHeight: 1.0,
      /**
       * Invisible colliders that keep the player on the catwalk: the railing's
       * (and the stair opening's guard rails') collider stands this high (m)
       * above the deck, well over a jump from the deck or the rail top.
       */
      catwalkBlock: 2.4,
      /** The opening in the catwalk over the top flight: how high (m) its stopping collider stands above the deck. */
      hatchBlock: 2.4,
      /**
       * The invisible block over the foot of the stair: its height (m) above
       * the ground, how far (m) it runs up the first flight (past where the
       * treads and handrails are out of a jump's reach from the ground), and
       * how far (m) it reaches past each side of the stair (over the handrails).
       */
      gateBlock: 4.0,
      gateDepth: 2.4,
      gateWiden: 0.15,
      /**
       * Cab door: its wall, the bay it is in (0 at the wall's left end, seen
       * from outside), and its width and height (m). In an end bay it hangs at
       * the corner and stands open flat against the next wall (whose sill
       * ledge stops short of it). On the right wall, bay 0 is its front end,
       * round the corner from the stair head.
       */
      door: { wall: 'right' as 'front' | 'right' | 'back' | 'left', bay: 0, width: 0.82, height: 2.0 },
      /** Window glass: tint and opacity (a separate see-through material; panes laid out by the frame). */
      glass: { color: '#D6E8EC', opacity: 0.3 },
      concrete: '#9A938A',
      /**
       * Inside the cab. Windows are open frames; colliders stand in for the
       * glass. `furniture` is the lookoutInterior prop (procedural, placed with
       * the tower): cab-space centre (x, z) on the floor and size (x, height,
       * z) in metres; everything but the rug blocks. `models` are placed by
       * scripts/build-world.ts as `model` props (the Cartoon Office and Food
       * packs, and KayKit Furniture's bed): model, cab-space centre, turn (the
       * model's front starts toward +Z) and height above the floor.
       */
      interior: {
        wall: 0.1,
        ceiling: 2.6,
        /**
         * Furniture in the cab (the fire finder, and `model` props with
         * `interior: true`: desk, counters, table, chairs...) collides at least
         * this tall (m), above any jump, so no one stands on a table or counter.
         */
        blockHeight: 2.2,
        colors: { ceiling: '#C9AE84', brass: '#B08A3A', rug: '#8A5A44', paper: '#E8DFC8', mapInk: '#7A6A55' },
        furniture: [
          { kind: 'firefinder', at: [0, 0], size: [0.9, 1.12, 0.9] },
          { kind: 'rug', at: [0.6, -1.95], size: [2.3, 0.012, 1.7] },
        ] as { kind: 'firefinder' | 'rug'; at: [number, number]; size: [number, number, number] }[],
        models: [
          // The desk against the back wall (office pack), the filing cabinet in the corner beside it.
          { model: 'office_desk', at: [0.6, -2.41], turn: 0 },
          // Pushed in: the seat under the desk, the arms just short of its edge (a smaller footprint to walk round).
          { model: 'office_chair', at: [0.5, -1.94], turn: Math.PI },
          { model: 'office_lamp', at: [0.05, -2.58], turn: 0, y: 0.74 },
          { model: 'office_phone', at: [1.08, -2.48], turn: 0.35, y: 0.74 },
          { model: 'office_papers', at: [0.58, -2.35], turn: 0.15, y: 0.74 },
          // Taller than the sill, so clear of its ledge.
          { model: 'office_cabinet', at: [2.3, -2.22], turn: 0 },
          { model: 'office_papers', at: [2.3, -2.22], turn: 0.3, y: 1.33 },
          { model: 'office_bin', at: [1.78, -2.53], turn: 0 },
          // A single bed (KayKit Furniture) in the middle of the right wall, its head toward the back, flush
          // against the wall (under the sill's ledge).
          { model: 'furniture_bed', at: [2.29, 0], turn: 0 },
          // The kitchen along the left wall, across from the door (food pack): fridge in the
          // back corner, then counter, stove, sink, their backs flush against the wall (it has no
          // ledge inside: frame.bareWalls); worktops 0.9 m, the stove's 0.94.
          { model: 'kitchen_fridge', at: [-2.33, -2.12], turn: Math.PI / 2 },
          { model: 'kitchen_counter', at: [-2.29, -1.14], turn: Math.PI / 2 },
          { model: 'kitchen_stove', at: [-2.29, -0.14], turn: Math.PI / 2 },
          { model: 'kitchen_sink', at: [-2.29, 0.86], turn: Math.PI / 2 },
          { model: 'kitchen_board', at: [-2.17, -1.12], turn: Math.PI / 2 - 0.08, y: 0.9 },
          { model: 'kitchen_knife', at: [-2.11, -1.02], turn: Math.PI / 2 - 0.35, y: 0.95 },
          { model: 'kitchen_pot', at: [-2.41, -0.36], turn: Math.PI / 2 - 0.2, y: 0.94 },
          { model: 'kitchen_pan', at: [-2.09, 0.02], turn: Math.PI / 2 + 0.6, y: 0.94 },
          // Something is frying.
          { model: 'kitchen_banana', at: [-2.09, 0.0], turn: Math.PI / 2 - 0.4, y: 0.955 },
          // Papers on the back window sill, over the desk.
          { model: 'office_papers', at: [1.5, -2.72], turn: 0.1, y: 1.04 },
          // An empty crate on the floor past the sink.
          { model: 'kitchen_crate', at: [-2.25, 1.72], turn: Math.PI / 2 - 0.05 },
          // The water cooler in the front left corner beside the plant, facing in (clear of the sill ledge).
          { model: 'office_cooler', at: [-1.8, 2.38], turn: Math.PI },
          // The table along the front wall between the cooler and the open door, flush against it,
          // a chair tucked in at each end (nothing reaches past the table into the room).
          { model: 'kitchen_table', at: [0.2, 2.34], turn: Math.PI / 2 },
          { model: 'kitchen_chair', at: [-0.48, 2.34], turn: Math.PI / 2 },
          { model: 'kitchen_chair', at: [0.88, 2.34], turn: -Math.PI / 2 },
          { model: 'kitchen_plate', at: [0.08, 2.12], turn: Math.PI / 2, y: 0.76 },
          { model: 'kitchen_bowl', at: [0.44, 2.48], turn: Math.PI / 2, y: 0.76 },
          { model: 'office_plant', at: [-2.36, 2.36], turn: 0.4 },
        ] as { model: string; at: [number, number]; turn: number; y?: number }[],
        /**
         * The desk lamp's light (a local light in the stylised material, see
         * art.localLights) and its glowing bulb: cab-space centre, height
         * above the floor, colour, strength, reach (m), bulb and halo radius (m). `on: false`: the lamp is off
         * (no light, no glow).
         */
        lamp: { on: false, at: [0.34, -2.58] as [number, number], y: 1.02, color: '#FFC27A', intensity: 1.0, radius: 2.0, bulb: 0.035, halo: 0.22 },
      },
    },
  },

  /**
   * Paved roads (src/world/Roads.ts), built from the "Modular Roads" pack
   * (public/models/roads/): its straight tile's cross-section bent along each
   * road, its T piece at junctions and its dead end, with the pack's textures.
   * Rebuild to see changes.
   */
  roads: {
    /** Sample spacing along the road (m). */
    step: 1,
    /** Asphalt height above the ground (m), plus this much per metre of half-width (wider roads win overlaps). */
    lift: 0.07,
    liftPerMetre: 0.002,
    /** The pack's curb and sidewalk heights (above its asphalt) times this. */
    heightScale: 0.7,
    /** Tile length along the road: the pack's 12 m tile scaled with the road's width, times this (spaces the dashes). */
    tileStretch: 1,
    /**
     * Textures (public/models/roads/<name>.png): roads without sidewalks, streets, main streets (sidewalk at
     * least `mainSidewalk` m), dead ends. All have white edge lines and yellow centre lines, the American way.
     */
    textures: { open: 'Road1_B_white', street: 'Road1_B_dotted_yellow', main: 'Road1_B_white', end: 'Road6_B' },
    mainSidewalk: 2.5,
    /** Where one road runs on into another: the asphalt eases to the wider one's width, and sidewalks grow out of the edge, over this distance (m). */
    taper: 30,
    /** Multiplies the textures (a warm tint keeps the pack's greys in the palette). */
    tint: '#F2EBE3',
    /** Depth offset that keeps the ribbon over coarse far terrain. */
    polygonOffset: -4,
    /**
     * The ribbon's depth is pulled toward the camera by this fraction of its
     * distance (its screen position is unchanged), so coarse far terrain
     * between its vertices never covers it.
     */
    depthPull: 0.003,
    /** Grass, ground cover and dressing stay this far (m) past the drawn road edge (sidewalk, or the asphalt plus this shoulder). */
    shoulderWidth: 0.4,
    plantGap: 0.5,
    /** Segments around a turnaround (paths with `culdesac`). */
    culdesacSegments: 64,
    /** Curb corners at junctions: radius (m) and segments round each. */
    cornerRadius: 6,
    cornerSegments: 12,
    /** Widths (tile metres) of the edge-line and (each side of the middle) centre-line strips, left plain where the lines break. */
    edgeStrip: 0.7,
    centreStrip: 0.45,
    /** u of the white edge-line paint in the street texture (crosswalks and stop bars are painted with it), and its height over the asphalt (m). */
    paintU: 0.262,
    paintLift: 0.012,
    /**
     * Zebra crosswalks across each side street, in line with the main road's sidewalk (and across a main
     * street beside each junction): band width, bar and gap (m), clearance from the main road's edge and
     * from the asphalt edges (m); the stop bar behind it: gap and width (m).
     */
    crosswalk: { width: 3, bar: 0.55, gap: 0.55, clear: 0.4, edge: 0.3, stopGap: 0.6, stopWidth: 0.45 },
    /** Cell size (m) of the grid that finds the road surface under a prop. */
    surfaceCell: 4,
    /** Texture filtering: anisotropy for the road textures (the GPU's maximum caps it). */
    anisotropy: 8,
    /**
     * Unpaved roads (dirt or gravel paths with a `look`), from the "Modular
     * Roads - Dirt roads" pack: its straight 6 m tile's cross-section (a flat
     * deck between sloping shoulders whose texture edge is ragged) swept along
     * the road like the paved tile, stretched to the road's `width` (edge to
     * edge), the texture laid tile by tile. Paths without a look (the trails)
     * stay painted into the ground.
     */
    dirt: {
      /** The pack's straight tile (public/models/roads/<tile>.glb). */
      tile: 'Dirt_Road_1_6m',
      /**
       * Looks: the pack texture, a tint (multiplies it, keeping the pack's greens and browns in the
       * palette), and whether its wheel ruts show (false: a yard or pull-out, each side of the texture
       * from its ragged outer row to `plainV` in from it at the middle, short of the ruts).
       */
      looks: {
        stony: { texture: 'Dirt_Road_1_512p_Texture_2', tint: '#F6E2C6', ruts: true },
        grassy: { texture: 'Dirt_Road_1_512p_Texture_4', tint: '#F2DDA0', ruts: true },
        yard: { texture: 'Dirt_Road_1_512p_Texture_2', tint: '#F6E2C6', ruts: false },
        /** A footpath (the lookout trail): plain dirt, no pebbles, its middle a little darker where it is walked. */
        footpath: { texture: 'Dirt_Road_1_512p_Texture_1', tint: '#F4DCC0', ruts: false, plainV: 0.21 },
      } as Record<string, { texture: string; tint: string; ruts: boolean; plainV?: number }>,
      plainV: 0.19,
      /** A free end (one on no other road) rounds off over this share of the road's half-width (capped at half its length). */
      endRound: 0.9,
      /** Height of the deck over the ground (m). The shoulders' outer edge sits `edgeSink` m under the ground, so the ragged edge meets the grass. */
      lift: 0.035,
      edgeSink: 0.03,
      /** A road whose end lies on another unpaved road sits this much lower there (m), so the other draws over the strip they share. */
      branchDrop: 0.015,
      /** Where a road's end meets another road it is wider at the mouth by `flare` of its half-width each side, narrowing over `flareLength` road widths: the tracks spread out. */
      flare: 0.3,
      flareLength: 2,
      /** Where a road's end lies on another road it starts this far inside that road's edge (m): a paved road's drawn edge, an unpaved one's deck (inside its ragged shoulder). */
      overlap: 0.4,
      /** Tile length along the road: the pack's 6 m tile scaled with the road's width, times this. */
      tileStretch: 1.25,
      /** Resampling step along an unpaved road (m). */
      step: 1.5,
    },
    /**
     * Parking lots (paved paths with `parking`), from the "Modular Roads -
     * Parking" pack: an aisle down the path with a row of 90° stalls on each
     * side, `width` being the whole lot. Texture regions are in its UVs.
     */
    parking: {
      texture: 'Road7_B',
      /** One stall: u from its open end (at the aisle) to the middle of its head line, v from line centre to line centre. */
      stallU: [0.02, 0.5] as [number, number],
      stallV: [0.211, 0.43] as [number, number],
      /** A plain patch for the aisle and the aprons (u, v). */
      plain: [0.03, 0.3] as [number, number],
      /** Default stall size (m): width along the aisle, and depth. */
      stall: [2.75, 5.5] as [number, number],
      /** Plain asphalt at each end of the stall rows (m). */
      endApron: 3,
      /** Height of the lot over the ground (m), and of the paint on it. */
      lift: 0.09,
      /** The accessible stall's symbol, painted in the stall nearest the far end on the right: its texture region (u, v) and size on the ground (m, along the stall's depth and across). */
      accessible: { texture: 'Road5_Shoulder3_B', u: [0.395, 0.6] as [number, number], v: [0.69, 0.86] as [number, number], size: [1.5, 1.25] as [number, number], from: 0.35 },
      /**
       * The curb round a lot (the base tile's curb and a band of its walk): the band's width (m), the
       * corners' radius (m), how far a path's opening reaches past its edges (m; a road's is its own
       * width), the rim's sample spacing (m), and how far (m) either side of a path's opening the curb
       * drops to the lot's level (a dropped curb, so it ends without a step; 0 for a square end).
       */
      curb: { walk: 0.45, corner: 2.5, gapPad: 0.3, step: 0.5, ramp: 1.5 },
    },
  },

  /** Imported town models (src/world/town/): scale, clearances and colliders. */
  town: {
    /** KayKit City Builder Bits: metres per model unit (a car is about 0.94 units long). */
    kaykitScale: 4.3,
    /** KayKit Furniture Bits: metres per model unit (the single bed is 3 units long: 1.86 m). */
    furnitureScale: 0.62,
    /**
     * The log cabin (asset-inbox/log_cabin, FBX in centimetres): metres per unit, how much bigger it is
     * drawn (`grow`), and the turn (about +Y)
     * that brings its front door to +Z. Its texture is not used: each triangle takes a flat colour by the
     * part of the texture layout its UVs fall in (`regions`, u0 v0 u1 v1 with v up, first match wins;
     * anything else is `logs`), and the door and window meshes take their own.
     */
    logCabin: {
      scale: 0.01,
      /** Grown beyond the model's own size: across (x, z) and in height (more across, so the door stays door-sized). */
      grow: [1.4, 1.15] as [number, number],
      turn: 0,
      /** The front door: `shut`, `open` (swung into the cabin on its hinge by `doorSwing` degrees) or `none` (an open doorway). */
      door: 'open' as 'shut' | 'open' | 'none',
      doorSwing: 100,
      /** With the door open or gone, a plank floor inside: width and depth, and its top, in the model's units (cm, before `grow`). */
      floor: [476, 476, 4] as [number, number, number],
      /**
       * Its collider, in the model's units (cm, before `grow`; the door's wall at +z): the walls' outer half-width and
       * thickness, the doorway's half-width and top, the walls' top, and the roof's top (a box over the walls, under
       * the gable). The doorway is filled with a block the player cannot pass and the hose's water can, so the water
       * reaches inside where the door was.
       */
      collider: { half: 268, wall: 36, doorHalf: 47, doorTop: 193, wallTop: 215, roofTop: 330, base: -22 },
      colors: { logs: '#A9794B', logEnds: '#C49866', planks: '#6E4A33', panels: '#5E5A57', door: '#5A3A28', window: '#3E4652' } as Record<string, string>,
      regions: [
        { part: 'panels', box: [0.375, 0, 1, 0.535] },
        { part: 'logEnds', box: [0, 0.71, 0.435, 1] },
        { part: 'planks', box: [0.375, 0.535, 1, 1] },
      ] as { part: string; box: [number, number, number, number] }[],
    },
    /** Trees and plants keep this far (m) past a building's footprint. */
    yardClearance: 2,
    /** Street furniture blocks the player with a post at most this thick (m). */
    postRadius: 0.25,
    /** Building and car colliders are this fraction of their footprint (eaves, mirrors). */
    colliderShrink: 0.92,
    /** Static props are merged into one mesh per square this big (m): fewer draw calls. */
    propChunk: 64,
    /**
     * Road signs (`sign_*` models): the pack's plate on the pack's post. Plate scale (its plates are
     * about 1 m across), the height of the plate's lowest edge (m), how far the post stands behind
     * the plate's mount (m, before the plate scale) and how far below the plate's top it stops (m).
     */
    signs: { plate: 0.75, clearance: 1.55, postBehind: 0.13, postBelowTop: 0.05 },
    /** Textured models (signs, the trailhead's fixtures) share one atlas: each texture in a cell this big (px) with a gutter of repeated edge (px). */
    atlas: { cell: 256, gutter: 6 },
    /** Textured models: texels with less alpha than this are cut out. */
    atlasAlphaTest: 0.5,
  },

  /**
   * Placeholder structures (`structure` props, src/world/props/placeholders.ts):
   * plain blocks until real buildings replace them. Per role: wall colours
   * (one picked per building), roof colour and shape, and the default size.
   * Rebuild to see changes.
   */
  placeholders: {
    plinthHeight: 0.3,
    /** How far the plinth reaches below the base, hiding sloping ground (m), and its colour. */
    plinthDepth: 1.2,
    plinth: '#8A7E70',
    overhang: 0.4,
    /** Gable rise as a fraction of the roof's depth, and the thickness of flat roofs. */
    roofPitch: 0.3,
    flatRoof: 0.35,
    /** Random brightness shift per building (fraction). */
    colorJitter: 0.06,
    awning: { colorA: '#B8452E', colorB: '#EFE6D2', stripe: 1.2, depth: 2, height: 2.9 },
    roles: {
      house: { walls: ['#D9C9A3', '#CDBB98', '#C9B48E', '#D6C3A6', '#BFB59A'], roofColor: '#6A5A4E', roof: 'gable', height: 3.4, footprint: [11, 9] },
      shop: { walls: ['#E3BD84', '#D9AE73'], roofColor: '#5E5048', roof: 'flat', height: 4.6, footprint: [18, 12] },
      fireStation: { walls: ['#D98E68'], roofColor: '#5A4A44', roof: 'flat', height: 6.5, footprint: [26, 17] },
      careHome: { walls: ['#DDBFA3'], roofColor: '#6A5A50', roof: 'gable', height: 6, footprint: [37, 22] },
      barn: { walls: ['#B98A55'], roofColor: '#5E4A3E', roof: 'gable', height: 6, footprint: [26, 14] },
      cabin: { walls: ['#B48650'], roofColor: '#6E3E30', roof: 'gable', height: 3, footprint: [11, 8] },
      hut: { walls: ['#C99A5A'], roofColor: '#A8483A', roof: 'gable', height: 2.8, footprint: [6, 5] },
      shed: { walls: ['#B8B0A2'], roofColor: '#6A6662', roof: 'flat', height: 3.2, footprint: [14, 8] },
      trailer: { walls: ['#D8D2C4'], roofColor: '#B8B2A6', roof: 'flat', height: 2.6, footprint: [9, 2.6] },
      tank: { walls: ['#D6D2C8'], roofColor: '#D6D2C8', roof: 'none', height: 1.4, footprint: [4.5, 1.6] },
      woodpile: { walls: ['#8A6440'], roofColor: '#8A6440', roof: 'none', height: 1.3, footprint: [6, 1.6] },
      dock: { walls: ['#9A7650'], roofColor: '#9A7650', roof: 'none', height: 0.3, footprint: [3, 16] },
      gate: { walls: ['#B8452E'], roofColor: '#B8452E', roof: 'none', height: 0.25, footprint: [6, 0.25] },
      sign: { walls: ['#8A6440'], roofColor: '#4A5A44', roof: 'flat', height: 2, footprint: [2.4, 0.3] },
    } as Record<string, { walls: string[]; roofColor: string; roof: 'gable' | 'flat' | 'none'; height: number; footprint: [number, number] }>,
  },

  water: {
    rippleScale: 0.35,
    rippleSpeed: 0.5,
    foamWidth: 0.35,
    /** Light (sky ambient + sun) at which the shore foam shows its full colour; less light dims it (night). */
    foamLightRef: 0.55,
    shallowDepth: 2.5,
    fresnelPower: 3,
    glitter: 0.8,
    /** Surface grid spacing (m, rebuild). */
    gridSize: 2,
    /** Brush strokes: length and width (m), direction (radians), slow drift (m/s). */
    strokeLength: 13,
    strokeWidth: 2.4,
    strokeAngle: 0.35,
    strokeDrift: 0.15,
    /** Stroke edge softness (0.5 = no edges), how much strokes lift toward the sky, and their light/dark swing. */
    strokeSoftness: 0.14,
    strokeSkyLift: 0.16,
    strokeValue: 0.12,
    /** Broad colour patches: size (m) and how far they push the depth colour. */
    patchScale: 40,
    patchAmount: 0.35,
    /** Lighter band in the shallows (depth, m). */
    rimWidth: 0.9,
    /** Gentle rise and fall of the whole lake: amplitude (m) and period (s). */
    bobAmount: 0.06,
    bobPeriod: 5,
  },

  /**
   * Player movement. Tuned for a slow, deliberate hiker: a walk is a steady
   * hiking pace, the hurry a jog you would not keep up for long. Accel/decel
   * are exponential time constants: ~0.15 s is a body getting going (under
   * half a second to full pace) and settling to a stop, with weight but no lag.
   * Going uphill costs speed, going downhill gives a little back.
   */
  player: {
    walkSpeed: 2.4,
    sprintSpeed: 4.8,
    /** Multipliers when walking backwards or purely sideways. */
    backwardFactor: 0.65,
    strafeFactor: 0.85,
    accelTime: 0.15,
    decelTime: 0.12,
    /** Time constant from walk to sprint speed and back (sprint ramps in over a few strides, it does not snap). */
    sprintRampTime: 0.55,
    /** Uphill speed x exp(-grade x uphillSlowdown); downhill gains downhillSpeedup per unit grade; clamped. */
    uphillSlowdown: 0.8,
    downhillSpeedup: 0.2,
    minSlopeFactor: 0.45,
    maxSlopeFactor: 1.15,
    /** Grade is measured this far ahead and behind (m) and smoothed with this time constant (s). */
    gradeProbe: 0.9,
    gradeSmoothing: 0.12,
    /**
     * Grounded moves follow the terrain's rise, minus this small press into
     * the ground (m per step). Not on a structure (see structureClearance):
     * pressing into a flat floor makes Rapier's controller catch now and then
     * (a step all but stops, then speed ramps back); snap-to-ground keeps the
     * player on it instead.
     */
    groundStick: 0.002,
    /**
     * A catch: a step that gives less than `catchShare` of the asked-for move while touching only the ground
     * (every contact's normal at least `catchGroundNormal` up) is taken again without pressing down.
     */
    catchShare: 0.8,
    catchGroundNormal: 0.7,
    /**
     * Feet more than this (m) above the terrain stand on a structure (a deck,
     * the lookout's catwalk and cab, a floor): there the terrain under it
     * neither slows nor lifts the player; the floor counts as level.
     */
    structureClearance: 0.3,
    /** Uphill, sprint ramp and acceleration times divide by (1 + grade x boost), grade capped. */
    uphillRampBoost: 1.5,
    uphillRampMaxGrade: 0.6,
    gravity: 16,
    maxFallSpeed: 45,
    /**
     * There is no jumping. The lookout's colliders still stand clear of a jump at this take-off speed (m/s, about
     * 0.85 m of air), a safety margin tests/lookoutWalk.test.ts checks, in case one ever comes back.
     */
    jumpSpeed: 5.2,
    capsuleRadius: 0.3,
    height: 1.8,
    eyeHeight: 1.65,
    /** Kinematic character controller. */
    skinOffset: 0.01,
    autostepHeight: 0.35,
    autostepMinWidth: 0.2,
    maxSlopeClimbDeg: 50,
    minSlopeSlideDeg: 55,
    snapToGround: 0.3,
  },

  /**
   * Interactions (src/core/interactions.ts): level triggers tagged `interact`
   * and `goto:<marker id>` (and `prompt:<text>`). In reach and looked at, the
   * prompt shows; the interact key fades out, moves the player to the
   * `arrival` marker and fades back in.
   */
  interact: {
    /** Largest angle (degrees) between the view and the direction to the trigger's centre. */
    maxAngleDeg: 40,
    /** Or the view ray passes this close (m) to the centre. */
    focusRadius: 0.8,
    /** Fade to `fadeColor` (s), hold while the player is moved, fade back in. */
    fadeOut: 0.55,
    hold: 0.3,
    fadeIn: 0.7,
    fadeColor: '#0E0C12',
    /** The small text prompt at the bottom of the screen ("E  Climb up"); off for a bare screen. */
    prompt: true,
  },

  look: {
    sensitivity: 0.0022,
    invertY: false,
    pitchLimitDeg: 85,
  },

  /** Camera feel: subtle, always. Set amounts to 0 or headBob=false to disable. */
  feel: {
    headBob: true,
    /**
     * Head-bob (src/player/movement.ts headBob), locked to the footsteps: the head is lowest as each foot lands
     * and sways toward the foot it stands on, one side per step. Amplitudes (metres) at a walk; slower than a walk
     * it fades out with speed. Hurrying, the steps come faster, so the bob is not made bigger: the vertical stays
     * about the walk's and the sway narrows (the feet land under the body), these times the walk amounts.
     */
    bobVertical: 0.022,
    bobLateral: 0.014,
    bobSprintVertical: 1,
    bobSprintLateral: 0.6,
    /**
     * The vertical bob is a vaulting arc, sharp at the bottom where the foot lands (0 a smooth wave, 1 bouncing
     * arcs): crisp at a walk, rounder hurrying (the knees soak up the landing).
     */
    bobWalkCusp: 0.85,
    bobSprintCusp: 0.4,
    /** A slight nod (degrees) down as each foot lands. */
    bobPitchDeg: 0.15,
    /** Distance covered per footstep (m): a walk at about 2.4 steps a second, a hurry at about 3.1. */
    strideWalk: 1,
    strideSprint: 1.55,
    /** Slight camera roll (degrees) into strafes and with each step. */
    strafeRollDeg: 0.55,
    stepRollDeg: 0.15,
    /** Idle breathing: pitch sway (degrees) and breaths per second. */
    breathPitchDeg: 0.18,
    breathRate: 0.22,
    /** Landing dip: metres per m/s of impact speed, capped, spring back rate. */
    landingDipPerSpeed: 0.035,
    landingDipMax: 0.28,
    landingMinSpeed: 2.5,
    landingSpring: 9,
    /** Extra FOV at full sprint, and how fast it follows. */
    sprintFovKick: 3,
    fovSmoothing: 0.25,
    /** Seconds to blend between camera modes. */
    modeBlend: 0.6,
  },

  physics: {
    /** Trees and rocks within this radius of the player get colliders. */
    streamRadius: 60,
    streamRefreshDistance: 5,
    /**
     * The player never gets closer than this to the bounds' edge (m). Invisible walls stop them about
     * 1.3 m in; this hard limit is a backstop behind them.
     */
    boundsInset: 1,
    /** The terrain collider covers the bounds and this much more (m), in whole terrain chunks. */
    boundsTerrainMargin: 20,
    /** Players may wade until the water is this deep. */
    lakeWadeDepth: 0.55,
    /** Grid cell (m) of the deep-water blockers. */
    lakeBlockerCell: 2,
    /** Trunk collider height (they only need to block a walking capsule). */
    trunkHeight: 4,
    groundFriction: 0.9,
  },

  /**
   * Kit models (Stylized Nature MegaKit) used for level dressing. Each kit
   * material renders as a palette tint over the kit's baked AO; `mapColor`
   * mixes in the texture's own colour (0 = tint only, the texture is just a
   * cut-out shape; 1 = full texture colour). Live in the tuning panel except
   * `aoFloor` and `sway`, which apply on world rebuild.
   */
  kit: {
    /** Fade-out distance (m) per category, and the dithered fade width. */
    far: { tree: 900, bush: 260, rock: 500, grass: 85, flower: 85, ground: 50 },
    fade: 14,
    /** Placed models without shadows are drawn only inside the view cone, except within this radius. */
    coneNear: 5,
    /** Dressing may sit this close above the water line (m), so shore grass reaches the water. */
    waterClearance: 0.06,
    /** Wind sway at the tips, as a multiple of config.wind.strength. */
    sway: { tree: 0.35, bush: 0.25, grass: 0.45, flower: 0.5, rock: 0, ground: 0 },
    /** Baked AO from the kit is remapped to [aoFloor, 1]. */
    aoFloor: 0.45,
    /** Random per-instance brightness variation. */
    tintJitter: 0.1,
    /** Base scale per kit set in the tree scatter (kit twisted oaks are ~17 m tall at 1). Rebuild. */
    treeScale: { oak: 0.55, broadleaf: 0.9, pine: 1.25 } as Record<string, number>,
    /** Far tree cards baked from the kit models: texture width, and bake shading (underside, top). Rebuild. */
    /** Base scale of the scattered kit boulders (config.vegetation rocks). Rebuild. */
    scatterRockScale: 0.8,
    impostor: { size: 256, shadeLow: 0.72, shadeHigh: 1.08 },
    /** Mid-distance tree LOD cut from the kit model: bark kept, leaf cards kept, leaf card growth. Rebuild. */
    lod1: { barkKeep: 0.18, leafKeep: 0.25, leafGrow: 1.75 },
    /** Shadow-only tree stand-in, cut the same way but coarser (shadows are soft). Rebuild. */
    shadowLod: { barkKeep: 0.12, leafKeep: 0.12, leafGrow: 2.3 },
    /** Alpha cut-off for leaf and petal cards, and alpha gain per mip level (keeps distant canopies full). */
    alphaTest: 0.42,
    mipAlphaBoost: 0.3,
    materials: {
      Bark_TwistedTree: { tint: '#C29A7C', mapColor: 1 },
      Bark_NormalTree: { tint: '#B88A68', mapColor: 1 },
      Bark_Pine: { tint: '#A87A5E', mapColor: 1 },
      Bark_DeadTree: { tint: '#E2D6C6', mapColor: 1 },
      Leaves_TwistedTree: { tint: '#5C8030', mapColor: 0 },
      Leaves_Broadleaf: { tint: '#6A9A34', mapColor: 0 },
      Leaves_NormalTree: { tint: '#6F7A33', mapColor: 0 },
      Leaves_Pine: { tint: '#62844E', mapColor: 0 },
      Leaves_Chaparral: { tint: '#5E6E36', mapColor: 0 },
      Leaves_Stem: { tint: '#8FA050', mapColor: 0.45 },
      Leaves: { tint: '#FFFFFF', mapColor: 1 },
      Flowers: { tint: '#FFF4E6', mapColor: 1 },
      Flowers_Poppy: { tint: '#FF9A3C', mapColor: 0.3 },
      Grass: { tint: '#A6B058', mapColor: 0 },
      Leaves_Clover: { tint: '#B4C488', mapColor: 0.75 },
      Leaves_Fern: { tint: '#7E9A52', mapColor: 0.55 },
      Mushrooms: { tint: '#F2E8DC', mapColor: 1 },
      Petals: { tint: '#FFE6D2', mapColor: 1 },
      Rocks: { tint: '#DCD4C4', mapColor: 0.72 },
      PathRocks: { tint: '#C4B8A4', mapColor: 0.4 },
    } as Record<string, { tint: string; mapColor: number }>,
  },

  /**
   * Wildfire (src/fire/). Fires are authored per stage (src/data/fire-scenes.json,
   * FireDirector), not simulated. Look values are live in the debug panel's
   * Wildfire section; grid sizes apply on the next scene load.
   */
  fire: {
    /** Detail grid cell (m) over the barrier (the walkable world), plus `margin` around it. */
    cell: 2,
    margin: 60,
    /** Coarse grid cell (m) over the whole world: fires beyond the barrier, seen from afar. */
    farCell: 12,
    /** The coarse grid covers every map's square grown by this much (m). */
    farReach: 900,
    /** Area outline noise: width (m) and feature size (1/m). */
    edgeNoise: 5,
    edgeNoiseScale: 0.07,
    /** Scorch ring outside an area (m). */
    fringe: 9,
    /** Patchiness noise feature size (1/m), for coverage below 1. */
    patchScale: 0.06,
    defaultIntensity: 0.7,
    /** Seconds a state change takes when none is given (0 = instant). */
    transition: 0,
    /** Per-cell random delay as a fraction of the transition (organic fades). */
    transitionJitter: 0.35,
    /** Char (0..1) the ground reaches in each state. */
    char: { burning: 0.85, smouldering: 1, burned: 1, scorched: 0.3 } as Record<string, number>,
    /** Heat of smouldering ground, as a fraction of its intensity. */
    smoulderHeat: 0.24,
    /** Heat under this counts as out. */
    outHeat: 0.04,
    /** Seconds of steam after a cell is put out. */
    steamSeconds: 6,
    /** Burn texture uploads per second while anything changes. */
    uploadHz: 15,
    /** Seconds between flame/smoke/ember site refreshes (and on moving `refreshDistance` m). */
    refreshSeconds: 0.5,
    refreshDistance: 12,

    /** Ground, wood and leaves in burned ground (src/art/StylisedMaterial.ts). */
    look: {
      charColor: '#231C1C',
      ashColor: '#6E655F',
      scorchColor: '#6A4426',
      /** Scorched foliage (browned needles and leaves). */
      leafScorchColor: '#8A5428',
      /** How much the burn colour replaces the surface (char, scorch). */
      charAmount: 0.92,
      scorchAmount: 0.55,
      /** Ash patches across char (0..1) and their noise size (1/m). */
      ash: 0.45,
      ashScale: 0.3,
      /** Fraction of burned trees that keep (browned) leaves; the rest stand as bare snags. */
      leafKeep: 0.3,
      /** Char where leaves start to drop, and where they are all gone. */
      leafDropStart: 0.5,
      leafDropEnd: 0.9,
      /** Grass and small plants burn away above this char. */
      plantBurnAway: 0.45,
      /** Embers in hot ground: colour, strength, and flicker speed. */
      emberColor: '#FF6A1E',
      ember: 1.1,
      emberFlicker: 3,
      /** Fire light on everything near flames: colour, strength, and how far it reaches (m, the glow blur). */
      lightColor: '#FF7A2E',
      light: 0.7,
      lightReach: 18,
      /** How quickly fire light saturates with the amount of fire near (bigger = a small fire lights more). */
      lightGain: 5,
    },

    flames: {
      /** Most flame cards drawn. */
      max: 1800,
      /** Flame cards per burning cell at full heat, within `near` m (fewer, larger beyond). */
      density: 0.35,
      /** Least chance of a flame on a hot cell within `near` m (small spot fires always show flame). */
      minNear: 0.45,
      /** Of those, the fraction in forest that crown (tall flames in the trees). */
      crownShare: 0.25,
      near: 120,
      /** Flames are drawn out to this distance (m). */
      far: 1600,
      /** Flame height (m) at intensity 0 and 1 on open ground; crown fire in forest. */
      heightLow: 0.8,
      heightHigh: 3.2,
      crownHeight: 11,
      /** Forest density above which a hot cell (heat over `crownHeat`) crowns. */
      crownForest: 0.35,
      crownHeat: 0.65,
      /** Card width as a fraction of height. */
      width: 0.85,
      /** Flicker speed and brightness. */
      speed: 1.4,
      brightness: 1.1,
      /** How much a flame hides what is behind it (0 = pure glow, 1 = opaque). */
      body: 0.35,
      /** Far flames: scale multiplier past `near`. */
      farScale: 2.6,
      /** How much fog hides flames (they glow through haze). */
      fog: 0.45,
      coreColor: '#FFF1B8',
      midColor: '#FF9A2E',
      tipColor: '#C8361A',
    },

    smoke: {
      /** Most smoke puffs drawn (each a soft card). */
      max: 2400,
      /** Column top above the ground (m) at intensity 1, and its base radius. */
      columnHeight: 520,
      columnRadius: 14,
      /** Puffs per column at intensity 1 (at least `overlap` puffs per puff size of rise, so a column never breaks into beads). */
      puffs: 140,
      overlap: 3.5,
      /** Seconds for a puff to rise to the top. */
      life: 55,
      /** Puff size (m) at the base and at the top. */
      sizeBase: 14,
      sizeTop: 120,
      /** Lean in the wind: horizontal drift per metre of rise per m/s. */
      lean: 0.09,
      /** Ground smoke: low wisps over burning cells near the camera. */
      wisps: 260,
      wispHeight: 26,
      wispSize: 9,
      wispRange: 260,
      opacity: 0.45,
      litColor: '#E8D2BE',
      shadeColor: '#5C4E52',
      /** Smoke lit from below by flames (shows at dusk and night). */
      glowColor: '#FF7A30',
      glow: 1.2,
      /** Height (m) over which the glow fades up the column. */
      glowReach: 70,
      /** Steam where fire is put out: colour, rise (m) and puff size (m). */
      steamColor: '#F2EEE8',
      steamHeight: 7,
      steamSize: 4,
      /** How much fog fades smoke. */
      fog: 0.6,
    },

    embers: {
      max: 900,
      /** Drawn within this distance (m). */
      range: 90,
      /** Seconds aloft, rise height (m), point size (px at 10 m). */
      life: 4,
      rise: 14,
      size: 3.2,
      color: '#FFB04A',
    },

    haze: {
      /** Haze added by fire near the camera: full at this heat-weighted area (m²) within `reach` m. */
      reach: 400,
      fullArea: 6000,
      /** Most the automatic haze reaches. */
      autoMax: 0.6,
      /** Seconds to settle to a new haze. */
      settle: 3,
      color: '#9C7058',
      /** Fog density multiplier at full haze, and how much the sun's glow dims. */
      fogBoost: 2.4,
      sunDim: 0.6,
    },

    /** Wind when a scene sets none: degrees toward (from north), m/s. */
    wind: { direction: 60, speed: 4 },

    /**
     * Debug tools, aimed where the view meets the ground (within aimRange m, else aheadDistance m ahead):
     * spot fire radius and intensity; hold-F suppression radius and rate (per second); how far from the
     * aim point "Put out" looks for a spot fire.
     */
    debug: { spotRadius: 2.5, spotIntensity: 0.6, suppressRadius: 4, suppressRate: 1.5, putOutSearch: 10, aimRange: 80, aimStep: 0.5, aheadDistance: 12 },
  },

  /**
   * Vehicles (src/vehicles/, placed per stage by src/data/vehicles.json).
   * The fire engine is a wildland engine: a crew cab, a compartment body with
   * the pump panel at the back, a hose reel, hard suction hoses and a ladder
   * on top. Model space: metres, origin on the ground under its middle, +Z
   * forward, +X the driver's (left) side. Rebuild (reload) to see changes.
   */
  vehicles: {
    /** Trees and dressing keep this far (m) from a `vehicleSpot` marker. */
    spotClearance: 8,
    fireEngine: {
      length: 8.2,
      /** Body (compartments) and cab widths (m). */
      bodyWidth: 2.45,
      cabWidth: 2.3,
      /** Axle positions along Z (m), wheel radius, tyre width, and the distance between the left and right tyres' centres. */
      frontAxle: 2.6,
      rearAxle: -1.85,
      wheelRadius: 0.55,
      tyreWidth: 0.42,
      track: 1.95,
      /** The rear tyres are drawn this much wider (paired). */
      rearTyreScale: 1.45,
      /** Frame rails: top of the frame (m); body and cab floors sit on it. */
      frameTop: 0.85,
      /** Hood: front and back heights; cab roof height; where the cab ends (back wall z) and the windshield foot (z). */
      hood: { front: 1.72, back: 1.92, nose: 3.92, width: 1.8 },
      cab: { roof: 2.8, back: -0.75, windshieldFoot: 1.85, windshieldTop: 1.55 },
      /** The compartment body: top height and the compartment door band (bottom, top). */
      body: { top: 2.36, doorBottom: 1.46, doorTop: 2.24, compartments: 3 },
      /** Water tank (litres, about 500 gal), and how fast a hydrant or a primed draft refills it (litres per second; about 240 gpm). */
      tankCapacity: 1900,
      refillRate: 15,
      /** Seconds the primer takes to pull water up the hard suction before a draft runs (real pumps: a few seconds to half a minute). */
      primeTime: 6,
      colors: {
        body: '#B8392F',
        roof: '#ECE4D4',
        stripe: '#F2E2B0',
        trim: '#8F8D89',
        chassis: '#302E31',
        aluminium: '#BEBAB1',
        aluminiumDark: '#8E8B85',
        window: '#3A4452',
        tyre: '#2C2A2E',
        hub: '#BDB6A8',
        headlight: '#F5E7B8',
        taillight: '#F0603E',
        lightbarRed: '#E0473A',
        lightbarWhite: '#F4EEE0',
        hose: '#D9C79A',
        brass: '#C9A24A',
        suctionHose: '#26252A',
      },
    },
    /**
     * Water sources (for later hose and pump play): a hydrant counts within
     * `hydrantReach` m of an intake; drafting needs water at least `minDepth`
     * deep within `suctionLength` m (level) of the intake, with the intake at
     * most `maxLift` m above the water. `searchStep`: sampling step (m).
     */
    water: { hydrantReach: 12, suctionLength: 6, maxLift: 3, minDepth: 0.5, searchStep: 0.5 },
    /**
     * Driving the engine (src/vehicles/driving.ts): top speed forward and back (m/s; 16 is about
     * 58 km/h), throttle, brake and coasting deceleration (m/s²), steering (most wheel
     * angle in radians, the share left at top speed, turn rate in radians/s). You can get out below
     * `exitSpeed` m/s; the door is in reach within `reach` m.
     */
    driving: {
      maxSpeed: 16,
      maxReverse: 4.5,
      accel: 3.2,
      brake: 9,
      coast: 1.2,
      maxSteer: 0.6,
      steerAtSpeed: 0.4,
      steerRate: 1.4,
      exitSpeed: 1.5,
      reach: 2.6,
      /** Hitting something: the truck stops dead below this speed (m/s), else bounces back at this share of its speed. */
      bounce: 0.15,
      /** Obstacles are tested this high above the wheels (m), so kerbs and roots do not stop it. */
      clearance: 0.45,
      /**
       * Hills: steepest ground it will drive onto (radians of tilt, about 36°, past which a loaded engine
       * risks tipping); the share of top speed left climbing that (low gear); and the share of gravity it
       * feels along the slope off the pedals (it runs on downhill, rolls back on a steep climb). Parked
       * (you got out) it does not move: the parking brake goes on.
       */
      maxSlope: 0.63,
      hillSpeed: 0.2,
      roll: 0.4,
      gravity: 9.81,
      /** Getting out: the player stands this far (m) out from the door's anchor, and the door counts as aimed at within `focus` m. */
      exitOut: 0.5,
      focus: 0.6,
      /**
       * The third-person camera: it looks at a point `height` m over the truck's centre from `distance`
       * m behind, `pitch` radians above (mouse moves it round, within `minPitch`..`maxPitch`), and follows
       * the truck's heading at `follow` (per second). After `recenterDelay` s with no mouse while moving, it
       * swings back behind at `recenter` (per second). It stays `groundClear` m over the ground.
       */
      camera: { distance: 12, height: 2.4, pitch: 0.24, minPitch: -0.05, maxPitch: 1.1, follow: 3, recenterDelay: 1.5, recenter: 1.2, groundClear: 0.8 },
    },
  },

  /**
   * The hose (src/hose/): the engine's booster line, pulled off the reel and
   * walked out (the water comes on with it), sprayed through an adjustable
   * combination nozzle. Values follow a wildland booster line: 1" hose,
   * about 61 m (200 ft) on the reel, about 25 gpm at the nozzle.
   */
  hose: {
    /** Hose on the reel (m); the laid line can be no longer. Hose radius (m) and colour. */
    length: 61,
    radius: 0.06,
    color: '#D9C79A',
    /** The laid hose keeps a point every `spacing` m of the walked path; walking back over it within `pickUp` m takes the slack back. */
    spacing: 1,
    pickUp: 1.2,
    /** Seconds from charging the line until there is full pressure at the nozzle, and to lose it when shut. */
    chargeTime: 2,
    bleedTime: 0.6,
    /** Hard suction hose: radius (m) and colour. */
    suction: { radius: 0.065, color: '#26252A' },
    /**
     * Nozzle patterns: water speed leaving the tip (m/s), cone half-angle (degrees), flow (litres per
     * second, taken from the tank), and what it does where it lands: wetting radius (m) and how fast it
     * puts fire out there (field suppression per second). A 1" booster line's straight stream reaches about
     * 20 m at its best angle (about 35°) and 9 m held level from the hip; fog about 7 m at best, but wide.
     * Drag slows the water (per second).
     */
    nozzle: {
      straight: { speed: 19, spread: 2, flow: 1.6, radius: 1.3, rate: 1.6 },
      fog: { speed: 9.5, spread: 22, flow: 1.9, radius: 2.8, rate: 1.1 },
      drag: 0.42,
      gravity: 9.81,
    },
    /**
     * The nozzle in hand: offset from the eye (m: right, down, forward), and its colours. The hose runs back
     * from it under the arm, `carry` m below the eye and `carryBack` m behind it, then down to the ground
     * behind the feet, so from the eye it is out of sight ahead.
     */
    hand: { offset: [0.22, -0.24, 0.5] as [number, number, number], carry: 0.75, carryBack: 0.25, body: '#2E2C30', tip: '#C9A24A', coupling: '#6E6A62', bail: '#B8392F' },
    /**
     * Aiming: the nozzle points where you look, lifted `lift` radians (held a little high to carry the water),
     * kept between `minElevation` and `maxElevation`, one-to-one with the view so it is easy to fine-tune. It
     * follows the view over `smooth` s. Each step's water flies its own path (`flightStep` s steps, at most
     * `maxFlight` s) and is stopped by trees, rocks, buildings and the truck.
     */
    aim: { lift: 0.12, minElevation: -1.0, maxElevation: 0.6, smooth: 0.05, flightStep: 0.02, maxFlight: 4 },
    /**
     * Water drawn, in the world's flat-shaded style, lit like the smoke (sun side `lit`, away `shade`, with a
     * glint of sun) and fogged like everything else, after the smoke so it shows through it:
     *  - `core`: the straight stream's rope of water, a faceted tube along its path that thickens from `r0` to
     *    `r1` m and breaks up `breakup` of the way to where it lands (at most `maxTime` s out); fog's cone,
     *    out `fogTime` s, widening with its spread from `fogR0` m; `wobble` m of shimmer. It runs through the water in flight, so it bends as the nozzle sweeps.
     *  - `spray`: droplets. Most at once, emitted per second at full flow, size (m) and growth as the stream
     *    breaks up, opacity, life (s), and the share that splash on landing. Droplets show from where the core
     *    breaks up.
     *  - `mist`: soft puffs where the stream breaks up (or the fog opens) and lands (per second at full flow, each), size and
     *    growth, opacity, life (s), and its own drag and (light) gravity, so it hangs and drifts.
     */
    water: {
      lit: '#F3FAFC',
      shade: '#A2BDCC',
      glint: 0.6,
      /** Sun shining through the water when you look toward it (backlit spray glows). */
      scatter: 0.9,
      /** Particles fade out this close to the camera (m): droplets, mist. */
      nearFade: [0.5, 1.6] as [number, number],
      mistNearFade: [1.2, 4] as [number, number],
      core: { r0: 0.018, r1: 0.055, breakup: 0.45, maxTime: 0.7, alpha: 0.5, fogTime: 0.14, fogR0: 0.03, fogAlpha: 0.16, wobble: 0.008 },
      spray: { max: 1800, rate: 900, size: 0.022, grow: 2, opacity: 0.6, life: 2.2, splash: 0.3 },
      /** `fogOut`: with fog, mist starts this far out from the tip (m). */
      mist: { max: 320, rate: 45, impactRate: 35, size: 0.3, grow: 4, opacity: 0.1, life: 1.6, drag: 2.4, gravity: -0.25, fogOut: 1.4 },
    },
    /** Engine interactions: reach (m) around the stowed nozzle (take out / put away the hose) and the intake. */
    reach: { reel: 2.8, intake: 2.6 },
    /** The engine's reel, panel and intake sit close together: the view ray must pass this close (m) to count as aimed at one. */
    focusRadius: 0.25,
    /**
     * Laying on the ground: the tube is resampled every `sample` m along a smoothed path and kept `lift` m
     * clear of the drawn ground and roads. Off the reel it runs over the top at `dropX` (m, model x, clear of
     * the discharges), down the back, where the nozzle hangs on the tailboard when stowed; pulled out, it
     * goes over the tailboard and touches the ground `dropOut` m behind it.
     */
    lay: { sample: 0.3, lift: 0.012, dropX: 0.9, dropOut: 0.7 },
    /**
     * The part of the truck you are aimed at glows: colour, fill and edge opacity, a slow breathing pulse
     * (cycles per second, and how much it dims at its lowest, 0..1), padding (m), and how long it takes to
     * fade in or out (s; 0: instant).
     */
    highlight: { color: '#FFD98A', fill: 0.09, edge: 0.45, pulse: 0.6, pulseDepth: 0.15, pad: 0.05, fade: 0 },
    /**
     * On-screen hints at the bottom centre: the controls while holding the hose, the water tank while the
     * hose is out with the water on or while filling from the lake, and a warning when you try to spray with
     * no water coming, which stays up `hintLinger` seconds after you let go.
     */
    hint: true,
    hintLinger: 2.5,
  },

  audio: {
    /** Sound is off for now; flip to true to bring back the bus and footsteps. */
    enabled: false,
    master: 0.8,
    footsteps: 0.55,
  },

  /**
   * The main and pause menus (src/ui/Menu.ts). Behind the main menu the world shows from `view`, held still (x,
   * height above the ground, z, yaw, pitch in radians: on the lake's old dock, looking across the water to the
   * lookout on its hill; no scene plays until one is picked). Panels fade over `fade` s. Free roam picked from the
   * main menu starts there, the player on the dock where the view stands, with the engine at `freeRoamEngine`.
   */
  menu: { view: [-277, 3.24, -15, -1.07, 0.05] as [number, number, number, number, number], fade: 0.35, freeRoamEngine: 'engine_lake' },
  ui: {
    /**
     * The control hints at the bottom centre (src/ui/hintDock.ts), stacked: `bottom` % up from the screen's foot,
     * `gap` px apart; a hint's slot opens or closes over `slide` s and it fades over `fade` s. What sits above them
     * (the interact prompt, the subtitles) keeps `clear` px off the top of the stack.
     */
    dock: { bottom: 4.5, gap: 12, slide: 0.3, fade: 0.3, clear: 14 },
  },
  camera: {
    eyeHeight: 1.65,
    /** Default pitch for ?cam captures (degrees, positive = up). */
    shotPitchDeg: 3,
  },

  input: {
    /**
     * A held key whose keyup was lost is let go of once its repeats stop (src/core/keyRepeat.ts): after `lost`
     * spacings with none, at least `min` s, or `first` s while only one repeat has come.
     */
    repeat: { lost: 3, min: 0.15, first: 0.5 },
  },

  /**
   * The scene editor's view (src/editor/SceneEditor.ts). The map looks straight down; the wheel zooms by
   * exp(`zoom` x pixels scrolled), between `minAbove` and `maxAbove` m over the ground. Fitting the scene leaves
   * `fit` times its size and at least `fitMin` m across, above a `toolbar` (px) at the bottom. The eye view turns
   * `look` radians per pixel dragged; "Aim look here" takes the ground in the middle out to `aimFar` m. A waypoint
   * dropped or dragged within `snap` m of the scene's path goes onto it (farther, it stays where it is put; its
   * legs still follow the path within story.guide.snap).
   */
  editorMap: {
    snap: 1.5,
    zoom: 0.0015,
    minAbove: 15,
    maxAbove: 1500,
    fit: 1.3,
    fitMin: 80,
    toolbar: 80,
    look: 0.004,
    aimFar: 600,
  },

  /** Debug free fly (?debug=1, then ` or the debug panel): a detached camera; turning it off drops the player there. */
  freeCam: {
    speed: 18,
    fastMultiplier: 6,
    lookSensitivity: 0.0022,
  },

  /** Minimap, shown in free roam (M puts it away and brings it back; the debug panel holds it on anywhere): the land around the viewer, who stays in the middle; north (-Z) up. */
  minimap: {
    /** On-screen edge in CSS pixels, its gap to the screen's corner, and the key hint's gap over it and opacity. */
    size: 240,
    edge: 8,
    hintGap: 6,
    hintOpacity: 0.85,
    /** Metres shown across the map. */
    viewSpan: 400,
    /** The walkable world and this much around it (m) is baked, at `metresPerPixel`. */
    margin: 200,
    metresPerPixel: 2,
    /** Tree dots are drawn this many times finer than the ground. */
    treeScale: 2,
    /** Milliseconds of ground baking per frame, so the first open never hitches. */
    bakeBudgetMs: 4,
    /** Beyond what is baked. */
    offMapColor: '#3A3040',
    /** Hillshade strength and light direction (x, y, z; normalised at use). */
    hillshade: 0.55,
    light: [-0.6, 0.8, -0.4] as [number, number, number],
    /** Contour line spacing (m) and darkening (0..1). */
    contourStep: 10,
    contourStrength: 0.18,
    waterColor: '#5D8FA0',
    /** Dashed outline of the bounds (the barrier, or an activity's). */
    boundsColor: 'rgba(255,243,220,.85)',
    treeColor: '#2E3B26',
    rockColor: '#8C8478',
    /** Tree dot radius (baked ground pixels). */
    treeDot: 0.9,
    playerColor: '#FFF3DC',
    /** View-wedge length (m) and opacity. */
    viewLength: 45,
    viewAlpha: 0.22,
  },

  /**
   * The fire finder in the lookout's cab (src/lookout/FireFinder.ts): standing at it, the eye goes to the rear
   * sight's peep over `blend` s, `back` m behind it (inside the camera's near plane, so the plate is not drawn and
   * the eye looks through it) and `rise` m over it, with a view `fov` degrees high. The
   * mouse turns the sights (`turn` of its look, so aiming is fine) and tips the view (up to `pitchUp` and down to
   * `pitchDown` degrees); it is the way to aim. The left and right keys (not shown in the hint) also turn them,
   * `keyTurn` degrees a second. A reading taken shows for `readingShow` s.
   */
  fireFinder: {
    blend: 0.7,
    back: 0.05,
    rise: 0,
    fov: 30,
    turn: 0.35,
    pitchUp: 14,
    pitchDown: 10,
    keyTurn: 24,
    readingShow: 2.4,
    /** The world's north on the map table: a dark wedge on the paper and a brass pin on the ring. */
    northMark: { length: 0.12, width: 0.03 },
  },

  /** Scenes and missions (src/story/, docs/story.md). */
  story: {
    /** The pause menu lists every scene, done or not (development); off, only those done and the current one. */
    unlockAll: true,
    /** The radio's pacing (src/story/radio.ts, all seconds). */
    radio: {
      /** Silence before a conversation (and between two), and before each line after the first. */
      gap: 1.2,
      lineGap: 0.55,
      /** Reading time before Space goes on: base + per character, at most max. */
      readBase: 0.7,
      readPerChar: 0.028,
      readMax: 3,
      /** The player's answer going out: base + per character. */
      talkBase: 0.9,
      talkPerChar: 0.04,
      /** Choices show this long before one can be sent. */
      choiceDelay: 0.6,
      /** Where the player may ask more questions, the last option once one is asked: going on without asking more. */
      done: '(Continue)',
    },
    /**
     * A guided view (CameraRig.viewGuide): how far the mouse can look off it (radians, a soft limit), how long the
     * view takes to settle on a new aim (s), and, once the mouse rests `returnDelay` s, how long it takes to drift back (s).
     * Put at a free waypoint with a look (its start, a cut), the view is held on it at least `holdMin` s, until its first
     * conversation is over or on its last line, or the player walks `holdRelease` m away.
     */
    view: { yaw: 0.6, pitch: 0.35, settle: 1.1, returnDelay: 1.6, return: 1.4, holdMin: 2.5, holdRelease: 1.5 },
    /**
     * Guided movement through a scene's waypoints (src/story/guide.ts, sceneScript.ts). The walk: slowing to a stop
     * (m/s²), the least pace before arriving (m/s), how close counts as arrived (m), the point it heads for (m ahead),
     * how far either side of the last progress the route is searched (m). The view: eye height (m), looking at the
     * route `ahead` m on, `aheadHeight` m above the ground there; a waypoint's look cue turns in over `lookEase` m
     * before it. A leg follows the scene's path when both its waypoints are within `snap` m of it, easing off and onto
     * it over `offPathBlend` m where a waypoint is a little off it. A free waypoint:
     * the next counts as reached within `reach` m (and `reachHeight` m of its floor, so a deck overhead is not reached
     * from under it); a talk "at the edge" plays once the player has been within
     * `edgeWarn` m of the bounds for `edgeTime` s, farther than `edgeClear` m from the next waypoint. A scene's
     * pace is between `minPace` and `maxPace` m/s (the player's own walk is player.walkSpeed, a sprint sprintSpeed).
     */
    guide: {
      decel: 0.8,
      creep: 0.25,
      arrive: 0.4,
      pursuit: 2.5,
      window: 12,
      eye: 1.6,
      ahead: 14,
      aheadHeight: 1.1,
      lookEase: 14,
      snap: 6,
      offPathBlend: 8,
      reach: 3,
      reachHeight: 1.5,
      edgeWarn: 1.2,
      edgeTime: 4,
      edgeClear: 8,
      minPace: 0.5,
      maxPace: 5,
    },
    /**
     * A free waypoint's look goal: met once the view has kept on the point for `lookHold` s, within `lookWithin`
     * degrees of it across and `lookPitch` up or down (a column of smoke counts anywhere along it).
     */
    goal: { lookWithin: 10, lookPitch: 18, lookHold: 0.8, driveWithin: 5 },
    /**
     * A sight goal (a fire finder reading on a place): the reading must be within `within` degrees of the bearing to
     * it (unless the waypoint says otherwise); its hint points `hintUp` m above the ground there (a column's foot,
     * hidden behind a ridge, is no help).
     */
    finder: { within: 3, hintUp: 220 },
    /**
     * A scene's end that goes on to the next `here` (its `next.transition`) goes on from where the player stands if
     * they are within `chainReach` m of that scene's first waypoint, else after a fade (the Trail's climb runs on into First Smoke).
     */
    chainReach: 6,
    /** A cut (skipping ahead): fade out, hold dark, fade in (s), and the colour. */
    cut: { fadeOut: 0.9, hold: 0.7, fadeIn: 1.3, color: '#120E18' },
    /**
     * Hints (src/story/hints.ts, HintMarker.ts, src/ui/HintPointer.ts): where a scene wants the player to go or look.
     * The beacon: a soft column of light `height` m tall, `width` m across, with a ring on the ground; it breathes
     * (`pulse` of its brightness, `pulseRate` Hz), shows over `fadeIn` s, and fades out from `near + fade` m to
     * `near` m away. Motes drift along the way there: `spacing` m apart (at most `max`), at `speed` m/s, floating
     * `height` m up and bobbing `bob` m, fading over `ends` m at either end of the way and within `camera` m of the eye. The pointer at the screen's
     * edge: `margin` in from it (of the half screen), shown once the place has been out of view `delay` s.
     */
    hint: {
      color: '#FFD49A',
      beacon: { height: 6, width: 1.6, opacity: 0.7, ring: 1.3, ringOpacity: 0.85, pulse: 0.25, pulseRate: 0.45 },
      fadeIn: 1.5,
      near: 2.5,
      fade: 4,
      motes: { spacing: 1.4, max: 32, speed: 1.3, height: 0.9, bob: 0.12, size: 0.12, opacity: 0.9, ends: 2.5, camera: 2.5 },
      /**
       * A spot (something close by, indoors or on a deck): a soft glow `size` m across, `height` m over the floor
       * when it marks a place to go, with `motes` circling it `radius` m out at `speed` rad/s; it fades out from
       * `near + fade` m to `near` m from the eye. Something to use within `ground` m of the ground (outdoors: a gate,
       * a stair's foot) gets the beacon instead, which shows from afar.
       */
      spot: { size: 0.7, opacity: 0.55, height: 1.0, motes: 6, radius: 0.45, speed: 0.7, moteSize: 0.05, near: 0.9, fade: 1.4, ground: 2.5 },
      pointer: { margin: 0.14, delay: 1.2 },
    },
    /**
     * The title card at the start of a scene: wait, fade in, hold, fade out (s); coming in, it rises `rise` px
     * and its letters close up from `track` em wider than they settle.
     */
    titleCard: { delay: 1.2, fadeIn: 1.6, hold: 2.6, fadeOut: 1.6, rise: 14, track: 0.08 },
    /**
     * At the start of a scene, while its title shows, the player is held still (no walking, no looking about) for
     * `still` s from when the title would begin (after anything it waits for); the scene's waypoints wait too.
     */
    grace: { still: 4.2 },
    /**
     * The quiet hint ("W A S D  Walk   Mouse  Look", src/story/freeWatch.ts, src/ui/FreeHint.ts) each time the
     * player is let go after being held at least `after` s: `delay` s later, for `hold` s or until they have walked
     * `walked` s (going faster than `moving` m/s), at `opacity` (in the hint dock, config.ui.dock).
     */
    freeHint: { after: 1, delay: 0.5, hold: 5, walked: 1.6, moving: 0.5, opacity: 0.85 },
    /**
     * Pages (src/story/pages.ts, src/ui/PageScreen.ts): words on a field of colour. Reading time before Space goes
     * on (base + per character, at most max, s); choices show `choiceDelay` s before one can be taken. The screen:
     * its own colour (a page can give another, `colorFade` s to change), the words' colour, each page's words fading
     * in over `textIn` s, an answer typing itself into its sentence at `typePerChar` s a letter, and the screen, as the last page is gone on from, holding `outHold` s and then fading out over `out` s (a scene that runs on from pages waits for it before its title and radio).
     */
    pages: { readBase: 1.1, readPerChar: 0.03, readMax: 4, choiceDelay: 0.9, typePerChar: 0.055, color: '#2A2131', text: '#F3E3CA', accent: '#F2B46F', colorFade: 2.2, textIn: 1.1, out: 5.5, outHold: 1.8 },
    /**
     * People in the world (src/story/Actors.ts), stood at `actorSpawn` markers by a scene's world state, and talked
     * to with E (the trigger `actor:<id>`): the name in the prompt, standing height (m), how close the prompt shows
     * (m, around the chest), how near they turn to face the player (m) and how fast (rad/s), and their colours.
     */
    actors: {
      hank: {
        prompt: 'Talk to Hank',
        height: 1.84,
        reach: 2.6,
        face: 8,
        turn: 2.4,
        colors: { shirt: '#2E3E5C', trousers: '#2B2A30', boots: '#3A2A20', skin: '#C9926E', hair: '#B8B2A8', cap: '#24324D', badge: '#E8C46A', belt: '#1E1A18' },
      },
    },
  },
};

export type Config = typeof config;
