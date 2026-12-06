/**
 * Feel and world tunables. Every number a system uses lives here (or in
 * src/art/ for look-related values).
 * Art presets (sky, light, fog, grade) live in src/data/art-presets.json.
 */
export const config = {
  render: {
    /** Fraction of device pixels rendered. Lower for weak GPUs. */
    renderScale: 1,
    maxPixelRatio: 2,
    fov: 70,
    near: 0.1,
    far: 9000,
    /** MSAA samples for the post-processing target (0 disables). */
    msaa: 4,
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
    /** Vegetation chunk edge inside the playable area (bigger = fewer draw calls). */
    vegChunkSize: 200,
    /** Far-LOD terrain chunks around the map's square (m): the detailed ground runs on past the edge. */
    apron: 200,
    /** Chunks within this distance of the map's play area get the near LOD (the rest of the square and the apron are far only). */
    nearMargin: 100,
    /** Fine tree scatter, tree and rock colliders and kit dressing reach this far past the play area (m); beyond it the square scatters at vegetation.cellEdge. */
    detailMargin: 60,
    /** The outer landscape's canopy paint deepens from farCanopy to outerCanopy over this distance (m). */
    canopyFade: 700,
    /** Vertex spacing for near and far terrain LODs. */
    nearRes: 2,
    farRes: 10,
    /** Camera distance at which a chunk switches to the far LOD. */
    terrainLodDistance: 190,
    /** Edge of the vegetation chunks outside the playable area (m). */
    outerVegChunk: 300,
    /** Half-size of the low-detail landscape around the playable area. */
    outerExtent: 2500,
    /** Paved roads run on as ribbons this far past the chunk terrain, over the outer landscape (m). */
    roadReach: 1500,
    /** Vertex spacing of the outer landscape (must divide the chunk size). */
    outerRes: 50,
    /** Depth of the skirts that hide cracks between chunks and LODs. */
    skirtDepth: 6,
    /** How strongly far terrain is painted with forest canopy colour at the apron's outer edge (none inside the map). */
    farCanopy: 0.6,
    outerCanopy: 0.9,
    /** Half-size of the area around the playable centre that gets outer tree instances (beyond: painted canopy only). */
    outerTreeExtent: 1300,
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
    /** Water sits this far below the lowest point of the lake rim. */
    lakeFreeboard: 0.4,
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
  },

  /** Kit ground cover near the player (GroundCover.ts), chosen per spot by habitat. Live. */
  groundCover: {
    enabled: true,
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
  },

  /** Imported town models (src/world/town/): scale, clearances and colliders. */
  town: {
    /** KayKit City Builder Bits: metres per model unit (a car is about 0.94 units long). */
    kaykitScale: 4.3,
    /** Trees and plants keep this far (m) past a building's footprint. */
    yardClearance: 2,
    /** Street furniture blocks the player with a post at most this thick (m). */
    postRadius: 0.25,
    /** Building and car colliders are this fraction of their footprint (eaves, mirrors). */
    colliderShrink: 0.92,
    /** Static props are merged into one mesh per square this big (m): fewer draw calls. */
    propChunk: 64,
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
   * Player movement. Tuned for a slow, deliberate hiker: a walk is an easy
   * stroll, the sprint is a jog you would not keep up for long. Accel/decel
   * are exponential time constants: ~0.12 s gives weight without lag.
   * Going uphill costs speed, going downhill gives a little back.
   */
  player: {
    walkSpeed: 2.6,
    sprintSpeed: 5.3,
    /** Multipliers when walking backwards or purely sideways. */
    backwardFactor: 0.65,
    strafeFactor: 0.85,
    accelTime: 0.12,
    decelTime: 0.1,
    /** Time to reach sprint speed from walk (sprint ramps in, it does not snap). */
    sprintRampTime: 0.45,
    /** Uphill speed x exp(-grade x uphillSlowdown); downhill gains downhillSpeedup per unit grade; clamped. */
    uphillSlowdown: 0.8,
    downhillSpeedup: 0.2,
    minSlopeFactor: 0.45,
    maxSlopeFactor: 1.15,
    /** Grade is measured this far ahead and behind (m) and smoothed with this time constant (s). */
    gradeProbe: 0.9,
    gradeSmoothing: 0.12,
    /** Grounded moves follow the terrain's rise, minus this small press into the ground (m per step). */
    groundStick: 0.002,
    /** Uphill, sprint ramp and acceleration times divide by (1 + grade x boost), grade capped. */
    uphillRampBoost: 1.5,
    uphillRampMaxGrade: 0.6,
    gravity: 16,
    maxFallSpeed: 45,
    allowJump: true,
    /** Take-off speed (m/s): about 0.85 m of air with gravity 16. */
    jumpSpeed: 5.2,
    /** Jump still allowed this long after walking off an edge; a press this early still counts on landing (s). */
    coyoteTime: 0.12,
    jumpBuffer: 0.12,
    /** After take-off, ground contact is ignored this long so the jump is not cancelled (s). */
    jumpGrace: 0.15,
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

  look: {
    sensitivity: 0.0022,
    invertY: false,
    pitchLimitDeg: 85,
  },

  /** Camera feel: subtle, always. Set amounts to 0 or headBob=false to disable. */
  feel: {
    headBob: true,
    /** Vertical and side bob amplitude (metres) at walk speed. */
    bobVertical: 0.021,
    bobLateral: 0.015,
    /** Bob grows with speed (up to bobSpeedCap x the walk amount); sprint multiplies on top. */
    bobSpeedCap: 1.6,
    bobSprintScale: 1.12,
    /** Distance covered per footstep. */
    strideWalk: 0.72,
    strideSprint: 1.05,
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
    sprintFovKick: 4,
    fovSmoothing: 0.25,
    /** Seconds to blend between camera modes. */
    modeBlend: 0.6,
  },

  physics: {
    /** Trees and rocks within this radius of the player get colliders. */
    streamRadius: 60,
    streamRefreshDistance: 5,
    /**
     * The player never gets closer than this to the map's edge (m). Invisible walls stop them about
     * 1.3 m in; this hard limit is a backstop behind them.
     */
    boundsInset: 1,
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

  audio: {
    /** Sound is off for now; flip to true to bring back the bus and footsteps. */
    enabled: false,
    master: 0.8,
    footsteps: 0.55,
  },

  camera: {
    eyeHeight: 1.65,
    /** Default pitch for ?cam captures (degrees, positive = up). */
    shotPitchDeg: 3,
  },

  /** Debug free fly (?debug=1, then ` or the debug panel): a detached camera; turning it off drops the player there. */
  freeCam: {
    speed: 18,
    fastMultiplier: 6,
    lookSensitivity: 0.0022,
  },

  /** Debug minimap (?debug=1, then M) and the editor's overview map. Shows the playable area only, north (-Z) up. */
  minimap: {
    /** On-screen edge in CSS pixels. */
    size: 240,
    /** Baked map resolution (pixels per edge). */
    resolution: 256,
    /** Milliseconds of ground baking per frame, so the first open never hitches. */
    bakeBudgetMs: 4,
    /** Hillshade strength and light direction (x, y, z; normalised at use). */
    hillshade: 0.55,
    light: [-0.6, 0.8, -0.4] as [number, number, number],
    /** Contour line spacing (m) and darkening (0..1). */
    contourStep: 10,
    contourStrength: 0.18,
    waterColor: '#5D8FA0',
    /** Dashed outline of the play area (the ground the player can walk). */
    playAreaColor: 'rgba(255,243,220,.85)',
    treeColor: '#2E3B26',
    rockColor: '#8C8478',
    /** Tree dot radius (map pixels at `resolution`). */
    treeDot: 0.9,
    playerColor: '#FFF3DC',
    /** View-wedge length (m) and opacity. */
    viewLength: 45,
    viewAlpha: 0.22,
    markerColors: {
      playerSpawn: '#7CE07C',
      actorSpawn: '#E07CC5',
      cameraPoint: '#7CC0E0',
    } as Record<string, string>,
    propColor: '#E8D9C0',
    selectedColor: '#FF6B3D',
  },

  /** World editor (/editor). Camera works like a Unity scene view: it orbits, pans and zooms around a pivot. */
  editor: {
    /** Starting camera: height above the spawn marker (m) and pitch (degrees). */
    startHeight: 45,
    startPitchDeg: -30,
    /** Zoom limits: camera distance from its pivot (m). */
    zoomMin: 2,
    zoomMax: 450,
    /** Wheel zoom per notch (100 px of scroll), as a fraction of the distance; trackpads zoom in proportion to how far they scroll. */
    wheelZoom: 0.07,
    /** Alt + left-drag orbit and Alt + right-drag zoom, per pixel. */
    orbitPerPixel: 0.005,
    dragZoomPerPixel: 0.006,
    /** The camera stays this far above the ground (m), at most `maxHeight` above it, and within `boundsMargin` (m) of the playable area. */
    groundClearance: 0.6,
    maxHeight: 450,
    boundsMargin: 150,
    /** Right-drag + wheel steps through these fly speeds (multiples of freeCam.speed), one per notch; `flySpeedDefault` is the starting index. */
    flySpeeds: [0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8],
    flySpeedDefault: 4,
    /** Ctrl/Cmd while dragging the gizmo snaps to these steps. */
    snap: { move: 0.5, rotateDeg: 15, scale: 0.1 },
    /** Focus (F): camera distance per metre of object size. */
    focusDistance: 2.6,
    focusSeconds: 0.35,
    /** Add menu thumbnails: pixel size, and how many render per frame. */
    thumbSize: 128,
    thumbsPerFrame: 4,
    /** Seconds after the last edit before the world (scatter, clearances, grass) rebuilds. */
    rebuildDelay: 0.6,
    /** Duplicate offset (m, +X). */
    duplicateOffset: 2,
    /** Random rotation for newly placed kit models. */
    randomKitRotation: true,
    /** Scale of a newly placed kit model, by kit set (matches the dressing ranges in level.json); others place at 1. */
    placeScale: {
      oak: 0.6,
      broadleaf: 0.85,
      pine: 1.45,
      snag: 0.8,
      granite: 1.4,
      chaparral: 1.2,
      bushFlowering: 1.2,
      grassWispy: 0.6,
      grassTall: 0.6,
      poppy: 0.38,
      wildflower: 0.38,
      groundcover: 0.8,
      pebble: 1.2,
    } as Record<string, number>,
    /** Radius (m) of a newly placed dressing area, and of a new sphere trigger; size of a new box trigger. */
    newAreaRadius: 15,
    newSphereRadius: 3,
    newBoxSize: [4, 3, 4] as [number, number, number],
    /** Ground-ray march step and range (m) for placing and snapping. */
    rayStep: 1.5,
    rayRange: 1500,
    /** Undo depth. */
    historyLimit: 200,
    /** Kit models placed by hand stay visible to this distance (m). */
    kitViewFar: 600,
    /** Dressing-area columns: height (m) and opacity. */
    areaHeight: 3,
    areaOpacity: 0.16,
    areaColor: '#F2C14E',
    triggerColor: '#7CC0E0',
    triggerOpacity: 0.18,
    /** Marker post: head radius (m). */
    markerHead: 0.35,
    selectColor: '#FF6B3D',
  },
};

export type Config = typeof config;
