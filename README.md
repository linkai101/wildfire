# Wildfire: base game

A first-person walk through a quiet wilderness at golden hour, built with Three.js + TypeScript + Vite. The look is painterly and nearly textureless, aiming at the feel of Firewatch. All art is procedural and original.

The plan is in [`PLAN.md`](PLAN.md).

**Status:**

- **M0 (art checkpoint)** is built: sky, fog, lighting, post, six art presets, debug panel, terrain, ridgelines, lake, procedural props and vegetation, and the screenshot harness.
- **M1 (walking) is mostly built:**
  - Rapier physics.
  - A grounded first-person walker with head-bob, landing dip and sprint.
  - Surface-aware procedural footsteps (sound is switched off for now: `config.audio.enabled`).
  - Jumping.
  - The title and pause menu, and the input context stack.
- **The game has three separate maps** (California foothills, after `reference/world-map/`), picked from the title and pause menu. See [Maps](#maps).
  - **Trail** (`lake-lookout`, 700 m): the lookout tower on a tall forested hill, a trail of about 800 m winding up it from the trailhead lot (an irregular spiral, no steeper than about 22%), and the lake.
  - **Town** (`town`, 500 m): Main Street is the highway's stretch through town (east–west), wider and with curbed sidewalks. Its middle is a strip of about 45 stores with street lights, benches, planters and parked cars, and the fire station stands on it with the open yard east of it kept clear. Residential streets leave it square and straight, then curve away to the north and south, with a cross lane and side courts, and end in cul-de-sacs ringed by houses: about 100 houses facing the street, spaced well apart, each with a driveway (some with a car). Cars parked on Main Street face the way traffic drives on their side. A dirt farm road leaves Main Street's east end for the barn to the north. Open fields lie on the east side, from which the lookout hill and tower show over the treeline.
  - **Fire Camp** (`fire-camp`, 500 m): the highway along its south side, the fire road leaving it at a junction and running north past a cabin to a landing (a turnaround with a second cabin beside it) below the fire site's knoll.
  - The town's houses, church and barn come from the "Low-poly Buildings & Village" pack. Its stores, street furniture and cars come from KayKit City Builder Bits (CC0). See [Town models](#town-models). Other buildings (the fire station, the cabin) are still placeholder blocks. All trees and the dressing come from the Stylized Nature MegaKit (CC0).
- **Still open in M1:** an integrated-GPU performance pass.
- **Wildfire** (see [Wildfire](#wildfire)): authored fires per stage (burning, smouldering, burned, scorched areas), flames, smoke columns, embers, burn scars on ground and trees, fire light and smoke haze, and the base for putting fires out. Presets in the debug panel.
- **Vehicles** (see [Vehicles](#vehicles)): a procedural fire engine, put on the map from the debug panel, that you can drive in third person (see [Driving](#driving)).
- **Hoses** (see [Hoses and drafting](#hoses-and-drafting)): take the hose out at the back of the engine (the water comes on with it), put out spot fires with a straight stream or fog, and fill the tank from the lake in one step.
- **The world editor** is at `/editor` (see [World editor](#world-editor)): place, move, rotate, scale and delete kit models, props, markers, triggers and dressing areas, with undo and save to the open map's file.
- The narrative scaffolding comes in M3.

## Run

```sh
npm install
npm run dev        # http://localhost:5173
npm run build      # typecheck + production build into dist/
npm run typecheck
npm run test       # Vitest (pure logic only)
npm run shots      # Playwright screenshots into screenshots/ (+ contact.png)
```

`npm run shots` options:

```sh
npm run shots -- --map town                          # one map's views only
npm run shots -- --preset dusk                       # one preset from every view
npm run shots -- --only lake_shore                   # one view
npm run shots -- --biome californiaFoothills
npm run shots -- --cam "x,heightAboveGround,z,yawRad,pitchDeg;..."   # scouting shots
npm run shots -- --editor --map town                 # the world editor -> screenshots/town__editor.png
npm run shots -- --map fire-camp --fire ridge-run    # with a wildfire scene loaded (-> ...__fire-ridge-run.png)
npm run shots -- --map fire-camp --engine engine_lake   # with the fire engine at a spot (-> ...__engine-engine_lake.png)
```

The harness starts Vite, opens headless Chromium (ANGLE/Metal on macOS), waits for `window.__gameReady`, and saves a PNG for every view of every map (`<map>__<view>__<preset>.png`). The views are camera positions in `scripts/shot-views.json`, written by `scripts/build-world.ts` (`view(...)` in each map's section) and opened with `?cam=`. It also writes a labelled `screenshots/contact.png`. Compare the shots with `reference/` after every visual change.

## Controls

| Action | Key |
| --- | --- |
| Capture mouse / look | click **Begin**, then mouse |
| Walk / hurry | WASD or arrows / hold Shift |
| Jump | Space |
| Use (climb the lookout tower, climb down, the fire engine's hose, suction intake and driver's door) | E, when its prompt shows |
| Spray (while holding the hose nozzle) | hold left mouse |
| Nozzle: straight stream / fog | R or right mouse |
| Driving: drive / reverse (S brakes first), steer, look round | W / S, A / D, mouse |
| Exit the engine (when nearly stopped) | E |
| Pause (volume, sensitivity, invert Y, head-bob) | Esc |

The interact prompt is the only on-screen text in play, apart from the controls hint while you hold the hose or drive; `interact.prompt: false` hides it. Menu settings persist in `localStorage`. Jumping is `player.allowJump` (with coyote time and a jump buffer).

### Debug keys (only with `?debug=1`)

| Action | Key |
| --- | --- |
| Debug panel | H |
| Stats overlay (fps, draw calls, triangles, position, player state) | F3 |
| Minimap of the playable area (north up; player arrow and view wedge) | M |
| Free fly: toggle / up / down / fast | ` (backquote) / Space or E / Q or C / Shift |
| Wildfire: light a spot fire / put fire out (hold), both where you look | I / F |
| Put the fire engine where you look (moves it if it is out) | G |

Without the flag none of these exist, and the keys do nothing. While the debug panel is open, Esc frees the mouse for the panel instead of pausing; click the game to look around again. Free fly goes anywhere. Turning it off drops the player on the ground under the camera, unless that is deep water or outside the play area (then the player stays where they were). The level editor is a separate route (`/editor`), not a key.

The minimap (`src/debug/Minimap.ts`) covers only the playable square. Its ground is baked from the same fields as the terrain (ground colour, hillshade, 10 m contours, the lake) a few milliseconds per frame, so the first open never hitches; it fills in over about 1.5 s. Every tree and rock is a dot. Settings are in `config.minimap`.

## Routes

- `/`: the game. `/editor`: the world editor (`/editor/` redirects to it).
- Any other page redirects to `/`. Missing files (models, textures, audio) stay real 404s, so optional-asset checks keep working.
- In dev and preview this is done in `vite.config.ts` (`appType: 'mpa'` plus a small routes plugin). Deployed, `vercel.json` (clean URLs, no trailing slash) and `public/404.html` do the same.

## Query strings

- `?preset=dusk` starts on an art preset (`morning`, `midday`, `goldenHour`, `dusk`, `night`, `smokeOrange`).
- `?biome=californiaFoothills` overrides the level biome.
- `?cam=x,h,z,yaw,pitch` is a deterministic capture from any position. `h` is the height above the ground and pitch is in degrees.
- `?debug=1` turns on the debug tools: the debug panel, the stats overlay, the minimap and free fly.
- `?fire=ridge-run` loads a wildfire scene from `src/data/fire-scenes.json` at start.
- `?engine=engine_station` parks the fire engine at that vehicle spot at start (see [Vehicles](#vehicles)).

## Debug panel

Open the game with `?debug=1` and press **H** (`src/debug/DebugPanel.ts`). It is a small translucent box in the same style as the stats overlay, with three sections:

- **Tools**: free fly, stats overlay, minimap and collider lines, each with an ON/OFF tag.
- **Time of day**: a dropdown of art presets (it blends live) and the blend time.
- **Settings**: render scale and field of view. To add more, add entries to the `SETTINGS` list at the top of the file.
- **Engine**: a dropdown of this map's vehicle spots ("No engine" takes it away) and **Place here** (same as G). There is one engine: placing it again moves it.
- **Fire**: a dropdown of fire scenes (`src/data/fire-scenes.json`; "No fire" clears), **Spot fire** (same as I) and **Put out** (puts out the spot fire nearest where you look, at once; hold F to put fire out gradually). Both aim where the view meets the ground (`config.fire.debug`). Fire look values are in `config.fire`.

All UI text (debug panel, pause menu, stats overlay) uses the **Kulim Park** Google Font (SIL Open Font License), loaded in `index.html` and exposed as the CSS variable `--font`.

Other tunables are no longer in the panel. Edit them in `src/config.ts`, `src/art/` or `src/data/art-presets.json`.

`ArtDirector.apply(name, seconds)` blends presets in code. The sequencer will use it later.

## How the look is built

- **`src/art/StylisedMaterial.ts`**: the one material factory, a Lambert extended through `onBeforeCompile`. It provides:
  - half-Lambert wrap from a low sun and a hemisphere ambient
  - violet-teal shadow tint that keeps luminance (never black)
  - sun rim light
  - the colour-fog patch
  - wind sway from the `aSway` attribute
  - camera-facing silhouette cards
  - normal flattening with distance
  - dithered LOD crossfade bands
  - up to `LOCAL_LIGHTS` (4) small local lights, such as the cab's desk lamp: set by `World` from props' `lights`, a smooth falloff to their reach, no shadows (`uLocalPos`, `uLocalColor`)
  - see-through surfaces (`opacity`), such as window glass: drawn after the opaque world without writing depth
- **`src/art/glsl.ts`**: the sky gradient function, shared by the sky dome and the fog, so distant geometry dissolves into exactly the sky behind it. It adds exp² distance fog, valley height fog and a haze that desaturates and lightens far geometry. A horizon fade (`render.horizonFadeStart`/`horizonFadeEnd`, metres from the camera) dissolves the edge of the terrain and the outer forest fully into the sky, so the end of the world is never visible.
- **`src/art/Sky.ts`**: 4-stop gradient, sun glow and disc, painted cumulus lit from the sun side, and stars.
- **`src/world/Ridgelines.ts`**: 4 backdrop silhouette rings. Each is blended further toward the sky colour behind it, with mist pooling at the base.
- **`src/art/Post.ts`**: bloom, grade (lift/gamma/gain, saturation, contrast, warm highlights and teal shadows), vignette and grain, merged into one pass.
- **`src/art/Lighting.ts`**: one 2048 shadow map that follows the camera, snapped to texels.

## Movement and physics (M1)

- **`src/physics/PhysicsWorld.ts`** sets up Rapier:
  - a heightfield built from `HeightSampler` (the terrain mesh uses the same triangle diagonal)
  - boundary walls
  - invisible blockers over lake water deeper than `physics.lakeWadeDepth` (one box per run of deep cells, so the lake can be any shape)
  - static prop colliders (rocks, buildings, and the whole lookout tower: see [Lookout tower](#lookout-tower))
- **Streamed colliders:** trees and scattered rocks get colliders only within `physics.streamRadius` of the player.
- **The loop:** simulation runs at a fixed 60 Hz, and the camera is interpolated between steps.
- **`src/player/PlayerController.ts`** is a kinematic capsule driven by Rapier's character controller (autostep, snap-to-ground, slope limits).
  - Its speed responds to direction (strafing and walking backwards are slower) and to the slope underfoot. Uphill speed falls off exponentially with grade (`player.uphillSlowdown`, floored at `minSlopeFactor`), so steep climbs are slower but never a crawl.
  - Sprint ramp-up and acceleration are quicker uphill (`player.uphillRampBoost`).
  - **Ground following ("friction"):** when grounded, each step moves along the terrain (the vertical part is the ground's own rise or fall) rather than falling under gravity. Standing still on a slope holds position, and walking across a slope does not drift downhill. All of this is the terrain's: with the feet more than `player.structureClearance` above it (on a deck, the lookout's catwalk or cab) the floor counts as level, so the hill under a structure neither slows the player nor lifts them (`onTerrain` in `src/player/movement.ts`). There the step is not pressed down into the floor either (`groundStick` is the terrain's only): pressing into a flat floor makes Rapier's controller catch now and then, a stutter in the walk; snap-to-ground keeps the player on it.
  - It emits `footstep` events on the stride and a `player:landed` event.
  - The maths is in `src/player/movement.ts`, which is pure and tested.
- **`src/player/CameraRig.ts`** has player, free and cinematic modes, with blended switches. The player mode adds:
  - stride-locked head-bob
  - breathing
  - strafe and step roll
  - a sprint FOV kick
  - a spring landing dip
- **Audio:** `src/audio/Footsteps.ts` synthesises footsteps per surface (grass, dirt, rock, wood, water) with Web Audio. There are no sample files. Sound is off for now; set `config.audio.enabled` to `true` to turn it back on.
- **Asset inbox:** drop downloaded 3D asset kits into `asset-inbox/` (gitignored apart from its README). The ones in use are copied into `public/models/` (see `public/models/CREDITS.md`).
- **Tuning:** every feel number is in `config.player`, `config.look`, `config.feel` and `config.physics`.

## World

- **`src/world/HeightSampler.ts`**: the single source of ground height (noise, valley walls, authored patches, trails and the lake basin). The terrain mesh and the physics heightfield both use it.
- **The lake** (`src/world/lakeShape.ts`): the shoreline is a closed spline through `terrain.lake.outline`, with a signed-distance field cached on a grid. The basin deepens with distance from the shore, so coves and points keep their shape.
- **`src/world/Water.ts`**: a painterly lake on a smooth surface (no visible polygons). Long, stretched noise "brush strokes" lift some streaks toward the reflected sky. Broad colour patches vary the shallow-to-deep gradient. The sun's glint lands only on the strokes, and the shore gets a lighter rim and a soft foam line, lit by the sky and sun (or moon) so it dims at night (`water.foamLightRef`). The surface bobs gently up and down (`water.bobAmount`, `water.bobPeriod`). The mesh reaches a little past the shore, and the terrain hides the overlap, so the waterline stays clean as it rises and falls. Settings are in `config.water` (stroke length, width, angle, drift, contrast and bob).
- **`src/world/Terrain.ts`**: 100 m chunks with 2 m and 10 m LODs plus skirts, and a coarse outer landscape. Far terrain is painted with forest canopy colour.
- **`src/world/Vegetation.ts`**: deterministic scatter from level zones and noise clearings. Every tree and scattered rock is a kit model. Instances are stored once and the LOD meshes (one `InstancedMesh` per variant, LOD and part) are refilled around the camera. Trees have 3 LODs:
  - near (up to `vegetation.lod01`): the full kit model (twisted oaks, broadleaf trees, pines);
  - mid (up to `vegetation.lod12`): a reduced copy cut from the same model by `src/world/kit/kitLod.ts` (largest bark pieces plus a subset of enlarged leaf cards, `kit.lod1`);
  - far: a card baked from the model itself at load (`src/world/kit/impostor.ts`, `kit.impostor`).
  - Scattered rocks are kit granite (`kit.scatterRockScale`). Trees placed by level dressing or `kit` props also go through here (species `kit:<model>`), so they get the same LODs.
  - Culling: near and mid trees are drawn only inside the view cone (widened for pitch; `vegetation.coneNear` keeps a radius around the player). Tree shadows come from shadow-only stand-ins (a coarser cut, `kit.shadowLod`, on the sun's shadow-only layer), for trees whose shadow can reach the shadow map. Far cards and the near-candidate list refresh every `vegetation.farRefreshDistance`; the rest refreshes every `refreshDistance` or `refreshAngleDeg`.
- **`src/world/habitat.ts`** (pure, tested): what grows at a point. It blends forest floor, open meadow, lake shore and trail edge, and adds a dryness value from patch noise, slope aspect (`habitat.dryAspect`) and hollows versus knolls. The forest density it reads is averaged over `habitat.forestBlur` metres, so the forest floor fades in rather than changing colour at a zone's edge. Far terrain gets no painted canopy inside the map (every tree is drawn there); it fades in across the apron. Settings are in `config.habitat`.
- **Ground colour** (`WorldFields.groundColor`) follows the habitat:
  - green in hollows, shade and near water, gold on sunny knolls;
  - a browner forest floor with dabs of litter;
  - trampled, dusty grass beside trails;
  - a damp green band, then wet mud, at the lake shore;
  - paths by `surface`: dirt trails (worn a little below their banks), gravel streets, and sun-faded asphalt with crisp edges on the paved road (`palette.gravel`, `asphalt`, `asphaltWorn`; `height.pathDip`, `height.pathEdge`). Footsteps follow the surface.
- **`src/world/Grass.ts`**: tufts tinted to the ground in a `grass.radius` (55 m) radius on a `grass.cell` (0.48 m) grid, up to `grass.maxInstances`, tiled and cached. Tiles stream in nearest first within `grass.buildBudgetMs` per frame (`src/world/tileStream.ts`, pure, tested), so walking or flying never builds a whole row of tiles in one frame; above `grass.radius` over the ground nothing is built. A tuft's colour and slope come from a `grass.colorStep` grid over its tile (the terrain's own vertex spacing); on steep ground tufts thin out from `grass.slopeThin` and stop at `grass.maxSlope`, so a bank thins rather than going bare at a line. Rock colour shows on steep ground over `habitat.rockSlope`. Tufts, ground cover and dressing keep `roads.plantGap` clear of a paved road's drawn edge (shoulder or sidewalk), so nothing pokes through a road. Wind sway is scaled per material: `grass.sway` for tufts and `kit.sway` per kit category (tree, bush, grass, flower).
- **`src/world/GroundCover.ts`**: kit plants within `groundCover.radius`, chosen per spot by habitat. Ferns, clover, leafy plants and mushrooms grow on the forest floor. Clover, short grass and fallen petals grow in meadows, reeds along the shore, and clover and petals on trail edges. They grow in patches (`groundCover.clumping`). Each habitat's mix and density, and each set's scale.
- **`src/world/props/`**: procedural lookout tower, rock props and the town's simple buildings (`house`, `shop`, `fireStation`, `rangerStation`, `bridge`, and downtown's `storefront` and `streetLamp`). Their size comes from `params.footprint`, and storeys, roofs and colours from `config.buildings`. They are original designs, built from primitives with vertex colours. (The earlier procedural pines and oaks are gone; trees are kit models.)
- **Lookout tower:** see [Lookout tower](#lookout-tower).
- **Placeholder structures** (`src/world/props/placeholders.ts`, prop type `structure`): a block on a plinth with a gable, flat or no roof, a lying tank, an optional striped awning. `params.role` (house, shop, fireStation, careHome, barn, cabin, shed, tank, dock, ...) picks the colour, default size and roof from `config.placeholders.roles`, so the town reads from afar. They stand in until real models are made.
- **Roads** (`src/world/Roads.ts`): every paved road is built from the "Modular Roads - Base" pack, and the dirt roads and the parking lot from its PLUS packs (Dirt roads, Parking), (`public/models/roads/`, copied from `asset-inbox/` with `node scripts/import-roads.ts`; see `public/models/CREDITS.md`), with the pack's own textures, draped over the ground. `src/world/RoadKitAssets.ts` loads the pieces once at boot; `src/world/roadKit.ts` (pure, tested) reads the cross-section of the pack's straight tile and maps it onto other widths.
  - Every road is the pack's straight tile (`Road1`) bent along its spline, the way the pack's own curve pieces are that tile bent. Its asphalt, curb and sidewalk are each stretched to the road's `width` and `sidewalk`, and the texture is laid tile by tile (`roads.tileStretch`). Every road has white edge lines and a yellow centre line, the American way: the highway (asphalt only) and Main Street (sidewalks of at least `roads.mainSidewalk` m) a double yellow line (`Road1_B_white`), streets a yellow dashed one (`Road1_B_dotted_yellow`). The curb and sidewalk heights are the pack's times `roads.heightScale`.
  - Junctions: where a road's end meets another road (`src/world/junctions.ts`, pure, tested) the through road runs on unbroken; across the side street's mouth its curb and walk open and its edge line breaks. Rounded curb corners (`roads.cornerRadius`, the tile's curb and walk swept round an arc) join the two sidewalks. The side street starts at the through road's edge with a stop bar on the incoming lane (`roads.crosswalk`), its lines starting behind the bar, and, where the through road has sidewalks, a zebra crosswalk in line with them; Main Street also gets a crosswalk across it beside each junction. On a curving road each corner is fitted to the road's local direction (`junctions.cornersOnLine`). The mouth between the corners is one piece of plain asphalt meeting the through road's edge, the corners and the side street's start edge to edge: road pieces never overlap, so none z-fight. Props on roads and sidewalks stand on their surface (`Roads.heightAt`). Lines are broken by drawing strips of the tile's asphalt (`roadKit.tagFaces`: edge, lane, centre, walk) with a plain u. Streets leave their parent square and straight, then ease into their curve (`scripts/build-world.ts`, `leadIn`).
  - Where one road runs on into another (the highway into Main Street), the asphalt eases to the wider width and the curb and sidewalk grow out of the edge over `roads.taper` m. A curbed road that just stops gets the pack's dead end (`Road6_End`).
  - Cul-de-sacs (`"culdesac": true`): a round turnaround at the path's first point, `width` across: the tile's curb and sidewalk swept round it around an asphalt disc, opening where the street enters with rounded curb corners into the street's own (`junctions.ringFillets`).
  - Driveways (`"driveway": true`) are flat strips of the pack's concrete; `"markings": false` paths (aprons) of its plain asphalt.
  - Parking lots (`"parking": { "aisle": 7 }`, paved): `width` is the whole lot. An aisle runs down the path, with a row of 90° stalls each side (`roads.parking.stall`, laid out by `roadKit.stallRun`), each one cell of the Parking pack's stall texture stretched to the stall, and plain aprons at the ends (`endApron`). The last stall on the right driving in is marked for accessible parking. The base tile's curb and a band of its walk run round the lot (`roads.parking.curb`), its corners rounded (the asphalt clipped to match), open where a road or path ends in the lot; beside a path's opening the curb drops to the lot over `curb.ramp` m, so it ends without a step. A lot ends square: the ground under it is painted road grey and kept bare of grass only within its rectangle, not round past its ends as a road's would be (`HeightSampler`). The trailhead lot is one: its entrance (`"lines": false`, a road in plain asphalt that keeps its junction) leaves the highway at a T, and the lot starts where the junction's rounded corners end.
  - Unpaved roads (dirt or gravel paths with a `look`): the Dirt roads pack's straight tile has a deck between sloping shoulders with ragged edges. Its cross-section (`roadKit.extractRibbon`) is swept along the path and stretched to its `width`, the deck `roads.dirt.lift` over the ground and the shoulders' outer edge `edgeSink` under it. Looks (`roads.dirt.looks`): `stony` (pebbly dirt ruts, the fire road), `grassy` (a two-track with grass between, the cabin drive, the lake road and the farm road), `yard` (no ruts, for pads: the cabin yard, the lake pull-out, the farmyard) and `footpath` (plain dirt, the lookout trail). An end that lies on another road starts just inside its edge (`overlap`; a paved road's drawn edge, a lot's rectangle, an unpaved one's deck) and flares (`flare` of its half-width, over `flareLength` widths). An unpaved road only ends on one that is a loop or at least as wide, so a road runs into a pad and not the other way round; bring a road into a pad's side, not its end. A free end rounds off (`endRound`). A path whose last point is its first is a loop (the turnaround at the fire road's end). These paths are not painted into the ground and do not dip it; the grass keeps off them.
  - The road material pulls its depth toward the camera by `roads.depthPull` of the distance (the screen position is unchanged), so coarse far terrain between the ribbon's vertices never covers a road. A path's `smooth` (metres) evens out its long profile: the ground under it follows a moving average of the land, cutting through rises and filling dips, but never more than `height.roadMaxCut` from the land, so a road climbs over a hill's shoulder instead of running through it in a trench. The banks (`height.roadBankBlend`) stay grassed (`habitat.bankRock`); a paved road's banks widen with the cut (`roadBankRun` metres per metre, up to `roadBankMax`). Where banks overlap (two turns of the trail, a junction) the heights blend toward the nearer path, so there is no step between them, and other paths meet a smoothed road at its level. The highway uses 320 m and the lookout trail 80 m. Settings are in `config.roads`. A gravel or dirt path without a `look` stays painted into the ground (none does now).
- **`src/world/kit/`**: kit models (Quaternius Stylized Nature MegaKit, CC0) in `public/models/kit/`.
  - `manifest.ts` lists each model's category (tree, bush, grass, flower, rock, ground), its collision, and named sets such as `oak`, `chaparral` and `poppy`.
  - `KitLibrary.ts` loads them at boot. `KitDressing.ts` draws one `InstancedMesh` per model part for bushes, grass, flowers and stones, refilled with what is inside each category's fade distance (`kit.far`) and, for models that cast no shadow, the view cone. Dressing trees go to `Vegetation`.
  - Colour comes from `config.kit.materials`: a palette tint over the kit's baked AO, with `mapColor` mixing in the texture's own colour (leaf, needle and petal textures are cut-out shapes only; bark and rock use their painted texture, as in the kit's preview images in `reference/`). Tints, fade distances and the alpha cut-off are set in `config.groundCover`.
  - To re-import or add models, edit the lists in `scripts/import-kit.ts` and `manifest.ts`, then run `node scripts/import-kit.ts`.

## Town models

- **Files:** `node scripts/import-town.ts` copies the models listed in `src/world/town/townManifest.ts` from `asset-inbox/` into `public/models/town/`:
  - `village/`: the houses, church and barn from "Low-poly Buildings & Village" (GLB, metres, vertex colours);
  - `kaykit/`: stores, street furniture and cars from KayKit City Builder Bits (glTF and one palette texture). KayKit is scaled by `config.town.kaykitScale` (metres per model unit).
  - `cabin/`: the log cabin (FBX in centimetres, from `asset-inbox/log_cabin`), the fire camp's two cabins. Its texture is not used: each triangle takes a flat colour by the part of the texture's layout its UVs fall in (logs, log ends, plank roof, panels), and the door and windows their own (`town.logCabin`).
  - `signs/`, `parking/` and `dirt/`: road signs, the pay station, bin and log barrier from the Modular Roads PLUS packs (GLB with a texture each). A sign is its plate plus the pack's post, assembled at load: the plate `town.signs.plate` m wide, its bottom `clearance` m up, the post behind it. These props keep their textures: `TownModels.ts` packs every texture into one atlas (`town.atlas`), so they still merge into the town's few meshes.
  - `office/` and `food/`: the lookout cab's furniture and kitchen from the Cartoon Office Pack and Cartoon Food Pack (same maker; FBX and one atlas each, via three's `FBXLoader`). They are laid out for Roblox: 4.5 units per metre, and as `FBXLoader` reads them the fronts face +X (the office pack's README says −X), so the loader scales them and turns them to face +Z (`CARTOON_TURN`). The manifest's `file` names the pack's file where it differs from the model name.
- **Loading:** `src/world/town/TownModels.ts` loads them at boot in the game and the editor. Each becomes one vertex-coloured geometry, so it uses the shared stylised prop material. KayKit's palette texture and the cartoon packs' atlases are baked into vertex colours (no texture is drawn). FBX puts UV v = 0 at the image's bottom and glTF at its top, so the atlas lookup flips v for the cartoon packs.
- **Placing:** a prop `{ "type": "model", "params": { "model": "cottage_red" } }` places one. Every model faces +Z and stands with its lowest point on y = 0 (cars sit `roads.lift` up, on the road surface).
  - Buildings and cars block the player with their footprint box (`town.colliderShrink`); street furniture and road signs block with a thin post; fixtures (bin, pay station, log barrier) with their shrunk box.
  - Trees keep `town.yardClearance` away.
  - Furniture (`furniture`: desk, chairs, cabinet, counters, stove, fridge, table, crate) blocks with its shrunk box; small things on tops (`tabletop`) do not block.
  - The editor's Add menu lists each model under Houses, Stores, Buildings, Street furniture, Road signs, Cars and Interior.
- **Draw calls:** the game merges all static props into one mesh per `town.propChunk` square, so the whole town is a few dozen draw calls.

## Maps

Each map is its own level in `src/data/maps/<id>.json` (schema in `src/world/levelTypes.ts`), loaded, played and edited on its own.

- **Play area:** `terrain.playArea` is the polygon the player may walk (without one, the whole square). Invisible walls stand on its edges, and the player is also held `physics.boundsInset` inside it (`src/world/playArea.ts`, pure, tested). The debug minimap and the editor's overview map show it dashed.
  - **Trail:** the trailhead (the stretch of highway and the curbed parking lot, with a stop sign, log barriers and a bin), the trail from the lot's far end (it leaves straight out through the curb's opening, onto ground eased down to the lot by `LOT_CUT`; `LOT_PAD` levels the lot itself after the paths) and the lookout hill, down to the lake's east shore. Log fences line the trail's downhill side where it crosses a steep slope (`TRAIL_FENCE` in `scripts/build-world.ts`).
  - **Fire Camp:** the highway at the fire road's junction (a stop sign and a rough-road sign), the stony fire road north to the landing below the fire (a turnaround with a log cabin at its west side, on ground levelled into the natural grade: `LANDING_PAD`), the log cabin by the road with its drive and yard, and the grassy lake road east to a pull-out above the lake's west shore.
  - **Town:** its whole square. Stop signs where the streets meet Main Street, speed limit 25 at both ends of town, and east of town the farm road north from the highway to the farmyard in front of the barn.
  - The middle of the lake is in neither play area. There is no road south from the highway to the lake.
- **Detail follows the play area:** the square (`terrain.center`, `terrain.size`) is fitted around it. Only chunks within `world.nearMargin` of the play area get the near terrain LOD. Fine tree scatter (`vegetation.cellInner`), tree and rock colliders and kit dressing reach `world.detailMargin` past it; the rest of the square scatters at `vegetation.cellEdge`.

The rest of the world is still there in the distance, so the lookout sees the town and the town sees the lookout (`composeWorld` in `src/world/worldDef.ts`):
- **One landscape:** the ground is shaped by `world.json`'s shared patches, paths and zones, then every map's in menu order. The active map's outer landscape is therefore the real rest of the world.
- **Scenery:** the other maps' props stand where they are as one merged mesh with no colliders or shadows. Only what reads from afar comes along (`isScenery`): buildings and structures, not kit models, interiors, street furniture, signs, fixtures, cars or props marked `"detail": true` (the woodpile). The other maps' roads, dirt roads, pads and the trailhead lot are drawn by Roads, within `world.roadReach`, so the three maps show one continuous world.
- **No seam:** the detailed chunks run `world.apron` past the square (near LOD only within `world.nearMargin`). The coarse outer mesh is lined up with them and stitched to their edge. Its canopy paint deepens over `world.canopyFade`, and its trees use `vegetation.cellEdge` within `vegetation.edgeRing`. Paved roads run on `world.roadReach` past the chunks. `src/data/world.json` lists them (id and name, in menu order) and names the start map (`src/world/worldDef.ts`, pure, tested).

- **Pick a map** in the title or pause menu (the page reloads on it), or open `?map=town`. The editor has the same menu in its toolbar. Without one the game opens `world.start` (`lake-lookout`).
- **Where a map is:** `terrain.center` and `terrain.size` give its square (a whole number of `world.chunkSize` chunks). Squares may overlap (the lake lies in two). The valley walls rise `height.basinMargin` past the edge of all the maps together.
- **The lake** is held by the Trail map and comes to the Fire Camp through the world (`composeWorld`). Both maps dress the shoreline (`"path": "@lake"`); each keeps only the stretch near its own play area.
- **Generated:** `node scripts/build-world.ts` writes `world.json` and the three maps from the layout in code (the play areas, the lookout trail, the town's streets, stores, houses, driveways and street furniture), plus `scripts/shot-views.json`. In the town it fails if a screenshot view or the spawn stands inside a building. It fails if a spawn, a screenshot view, the trail, the fire road or the lake road falls outside its map's play area. The maps are laid out in one frame as in `world-map.png`. What lies between them (the highway, which becomes Main Street through the town, and the hills and woods) is in `world.json`. It prints the trail's, the lake road's and the highway's grades, the lake-shore view's height above the water and the sightlines between the landmarks. `--check` writes nothing. Hand edits in the editor are lost if you regenerate.
- **Backups:** `src/data/backups/level-original.json` is the single-map world from before the split.

### Level data

- **Prop and marker heights:** for props and markers, `position[1]` is an offset above the ground at (x, z). This keeps them on the terrain when terrain settings change.
- **Biome:** `biome` selects the palette and scatter rules in `src/art/palette.ts`. `speciesRemap` lets the same zones become oak country in `californiaFoothills`, and `groveThreshold` leaves most ground open with trees in groves.
- **Patches and zones:** a `flatten` patch levels to the ground as shaped by the patches listed before it (put it after the `raise` it sits on). With `"overPaths": true` it is a building pad, levelled after the paths, so a trail or road ending beside it cannot tilt it (the lookout tower stands on one). A zone's `clearings` (0..1) sets how much the biome's clearing noise opens it, so a hillside can stay solid forest.
- **Dressing:** `dressing.areas` scatter kit models in clusters inside a circle. Each layer sets models (set or model names, with weights), cluster count and size, scale, spacing, slope and trail limits, sink and tilt. `clearVegetation` keeps procedural trees out of the circle. `dressing.paths` line a level path, for example the stepping stones up to the tower. `"path": "@lake"` lines the shoreline instead, with offsets running away from the water (shore grass and stones). Placement is deterministic (`src/world/dressing.ts`, tested).
- **Kit props:** a prop with `"type": "kit"` and `"params": { "model": "TwistedTree_2" }` places one kit model by hand. A set name such as `"oak"` picks a member. A negative `position[1]` sinks it into the ground.

## Lookout tower

`src/world/props/lookoutLayout.ts` (pure, tested) lays out the tower in tower space (+Z is the front). The mesh (`buildLookoutTower` in `buildings.ts`) and the colliders (`lookoutCollision`) are both built from it, so what you see is what you walk on. Sizes are in `config.buildings.lookout`.

- **Frame:** four legs lean in from concrete piers to the deck. A girt runs round each bay level, and X braces fill every bay face. The front's bottom bay is the way in, with knee braces only. The face the top flight runs along has no braces in its top bay, and its top girt stops short of the stair, which comes up through the deck there (a test samples every flight against every member).
- **Stair:** a square spiral inside the frame. One flight per bay runs along a face from corner to corner, with a landing at each corner: up the right face from the front, across the back, down the left, then along the front, beside the cab, up through an opening in the catwalk.
  - It runs `stairOffset` out from the middle, between the cab and the frame. Each bay is split into equal risers near `riser`: 21 risers of 0.167 m, treads of 0.30 m, about 29°, 0.96 m clear between the handrails.
  - For now it is scenery: an invisible block shuts its foot (`gateBlock` tall and running `gateDepth` up the first flight, `gateWiden` past each side, so you cannot jump round, over or onto it; nothing is drawn), an invisible collider (`hatchBlock`) stops you walking down from the catwalk, and the player goes up and down by interaction (below).
- **Catwalk:** narrow (`deckHalf`): its railing is in line with the stair's outer handrail, and its edge just covers the legs' tops (`topHalf` + half a leg). It runs round the cab; at the front the stair opening fills it. The opening is long enough for the stair's handrails to come up through it, with a guard rail across its low end; its top end is where the stair arrives.
- **Cab:** it takes most of the deck (`cabHalf`), with the stair coming up beside it. It is part of the same map, not a separate one, so the view out is the map itself.
  - The shell (`cabFrame` in the layout, tested so no two pieces overlap) is an even grid of `windowBays` bays per side: plank walls below the sills, a sill ledge (`frame.sillDepth` inside), corner posts and mullions, and a head beam. Every window bay has a pane (`frame.glass`), drawn with a see-through glass material (`glass.color`, `glass.opacity`; `PropDef.glass`, no shadows, so sun still falls inside). The walls' colliders run up to the head beam, and the ledges collide too.
  - The door is in a bay (`door.bay`) of a wall (`door.wall`): the shell is laid out with the door in the front and turned a quarter turn at a time onto its wall. Solid wall round it and a casing. In an end bay it hangs on the corner jamb and stands open flat against the next wall, whose sill ledge stops short of it. Now it is at the right wall's front end, round the corner from the stair head, standing open against the front windows. A ceiling and a hipped roof: the roof stands on an eave slab `roofThickness` thick (a fascia round the edge and a flat soffit over the catwalk), its eaves `roofOverhang` x the catwalk's half-width; the ceiling and roof come from the layout (`L.ceiling`, `L.roof`), shared by the mesh and the colliders.
- **Getting up:** two interactable triggers and two `arrival` markers, written by `scripts/build-world.ts` from the layout (see [Interactions](#interactions)). At the gate, E ("Climb up") fades to the catwalk at the stair head, facing along the catwalk toward the door (a quarter turn left of the way the stair climbs). At the stair head, E ("Climb down") fades back to the foot of the tower, facing out.
- **Cab interior:**
  - `lookoutInterior` (built by `buildLookoutInterior`, placed with the tower so a scene can swap or remove it): a fire finder and a rug under the desk, from `interior.furniture`. The fire finder is an original model of the Osborne-style instrument: a square wooden stand with an apron and a low shelf, and a round map table on it (a paper map with range rings and cross lines in `colors.mapInk`, a brass azimuth ring ticked every 10°, a front sight with cross hairs and a rear peep sight on opposite sides, and two handles). It collides as a cylinder; and the desk lamp's light (`interior.lamp`, `PropDef.lights`): a local light in the stylised material, with a glowing bulb and a soft halo under the lamp's shade.
  - Anything taller than the sill (filing cabinet, water cooler, plant) stands clear of the ledge.
  - The furniture is ordinary `model` props, so it can be moved in the editor. `build-world` places it from `interior.models` (model, cab-space centre, turn, height above the floor).
    - The room: the kitchen along the wall across from the door, the desk against the back wall with the filing cabinet in the corner beside it, and the table along the front wall between the water cooler and the open door. The fire finder stands in the middle.
    - Cartoon Office Pack: the desk (with lamp, phone, papers and mug; chair pushed in; bin), the filing cabinet, the water cooler and the plant side by side in the front left corner.
    - Cartoon Food Pack: the kitchen (fridge in the back corner, counter, stove, sink), its backs flush under the sill ledge so the tap and fridge clear it; cookware, a cutting board with vegetables, bread and a mug on the tops, a banana in the pan; a crate of produce; a table for two flush against the front wall, a chair tucked in at each end, with a plate, a mug and a bowl of apples.
  - Interior props carry `params.interior`, so the other maps leave them out of their distant scenery.
  - Tests check that everything fits inside the walls, that nothing overlaps, and that the door's swing stays clear.
- **Collision:** every frame member is its own box hull. Each flight is a sloped slab through its tread nosings. Landings, the deck, the cab walls and sill ledges, the open door, the gate and the stair-head block are boxes, and every rail is a thin wall; on the catwalk the rails' walls stand `catwalkBlock` high, so you cannot jump off. The ceiling and the roof's slab are boxes and its pyramid a hull, so no jump goes through them. In the cab the window sills, the fire finder and every `interior` furniture model collide at least `interior.blockHeight` tall: nobody climbs onto a ledge, a table or a counter. `tests/lookoutWalk.test.ts` walks a capsule with the game's controller settings: the gate holds at the stair's foot, and jumping at the stair from the front or either side never lands you on it; jumping at the railing all round the catwalk never gets you off it; from the arrival spot at the stair head you cannot walk down the stair; the open catwalk never snags a step (no stutter in the walk); and you walk right round the catwalk, in at the corner door and out again, held in by the walls and the railing. Mid-face, the bottom bay's X crosses just above head height, so you can walk under it there, as in life; near the legs the braces block.
- **Ground:** the tower stands on a pad (`flatten` with `overPaths`). `build-world` fails if the ground under its footings varies by more than 5 cm. In the other maps the summit is drawn by the coarse outer mesh (50 m vertices), which sags below the true hilltop. There the tower keeps its true height, so it stays on the skyline, and its piers reach down to the coarse ground (`Terrain.coarseHeight`, `world.footingMargin`).
- **Views:** `scripts/build-world.ts` puts the `lookout`, `lookout_fire` and `lookout_lake` screenshot views on the catwalk at `deckHeight` + eye height, on the side that faces the target best. `lookout_cab`, `lookout_cab_desk`, `lookout_cab_kitchen` and `lookout_cab_table` look round the cab, and `lookout_firefinder` looks down at the fire finder; `lookout_stair` looks at the stair opening from the catwalk's front corner; `lookout_door` round the corner from the stair head to the door; `lookout_tower` at the whole tower; `lookout_gate` at the stair's foot from where you arrive back on the ground.

## Interactions

`src/core/interactions.ts` (pure, tested) with the fade in `Game.updateInteraction`. Settings are in `config.interact`.

- **Data:** a trigger is interactable when its tags include `interact`. `goto:<marker id>` names an `arrival` marker (its y is the feet's height above the ground there, its rotation the way you face). `prompt:<text>` is the prompt's wording. Both are edited in the editor like any trigger and marker.
- **In reach:** the eye is inside the trigger's volume, and the view points at its centre (within `maxAngleDeg`, or the view ray passes within `focusRadius`). The one nearest the middle of the view wins. A quiet "E  Climb up" shows low in the frame (`InteractPrompt`).
- **Using:** E pushes the `cinematic` input context, fades to `fadeColor` (`fadeOut`), moves the player during the `hold`, fades back in (`fadeIn`), pops the context and emits `interact` on the event bus (`{ trigger, to }`). A trigger without `goto` only emits the event, for later scripting.

## Wildfire

`src/fire/`. Fires are **authored, not simulated**: each stage of the game says what burns, where, how hard, and when it changes. Nothing spreads on its own. Settings are in `config.fire`.

- **Data** (`fireTypes.ts`, pure): a *fire scene* has areas, smoke columns, wind and haze. An **area** is a circle or polygon in world metres with a **state**:
  - `burning`: flames, with char under them;
  - `smouldering`: burned out, with embers and thin smoke;
  - `burned`: a cold black scar;
  - `scorched`: singed only (browned leaves, dark ground).

  Options: `intensity` (flame height and density, glow, smoke), `coverage` (patchy fire below 1), `edge` (ragged outline width), `fringe` (scorch ring outside), `smoke` (column scale, 0 = none), `extinguishable` and `resistance` (see below), and `spreadFrom` (the next state change sweeps out from this point instead of fading in everywhere). A **smoke column** on its own (`columns`) stands anywhere, for fires beyond the maps.
- **Scenes:** `src/data/fire-scenes.json` holds the debug presets: smoke report, spot fires, fire site ablaze, ridge run, aftermath. They are validated on load and by the tests.
- **API** (`FireDirector.ts`, pure, tested; `game.fire`), for stages, sequences and tools:

  ```ts
  fire.loadScene(scene, { transition: 8 });            // replace everything (clear() for none)
  fire.setArea({ id, shape, state: 'burning', intensity: 0.9, spreadFrom: [x, z] }, { transition: 30 });
  fire.setState('east-flank', 'smouldering', { transition: 60 });
  fire.addSpotFire(x, z, { radius: 2 });              // a small fire the player can put out
  fire.setColumn({ id: 'far-smoke', position: [x, z], height: 600 });
  fire.setWind(directionDeg, speed); fire.setHaze(0.4);
  fire.extinguish(x, z, radius, amount);              // a tool calls this each step with amount × dt
  fire.putOut(id);                                     // a whole extinguishable area at once
  fire.nearestSuppressible(x, z, maxDistance);        // the spot fire a tool or prompt should target
  fire.canSuppress(x, z); fire.nearestFire(x, z, r); fire.heatAt(x, z); fire.burnAt(x, z);
  ```

  Events on the game bus: `fire:scene`, `fire:area`, `fire:spot`, `fire:suppressed` (`affected`, `blocked`, `cellsOut`), `fire:out` (an area was put out completely).
- **Putting fires out:** only areas with `extinguishable: true` respond (spot fires by default). Each call lowers heat in every cell the radius reaches (any part of the cell), less toward the edge and divided by the area's `resistance`. Cells that drop below `outHeat` go out and steam for `steamSeconds`. Cells about to ignite are wetted too, so a wet line holds. When all of an area is out, it becomes `burned` and `fire:out` is sent. Big fires (not extinguishable) report `blocked` cells, so a tool can tell the player it is hopeless. Relighting an area (`setState(id, 'burning')`) clears its suppression.
- **Grids** (`FireField.ts`, pure, tested): areas are rasterised into heat, char, suppression and steam per cell.
  - The **fine grid** (`fire.cell`, 2 m) covers the loaded map's square plus `fire.margin`. Flames, wisps, embers, steam and suppression are here.
  - The **coarse grid** (`fire.farCell`, 12 m) covers every map's square plus `fire.farReach`. Fires on other maps show from it, so the lookout sees the fire camp's fire.
  - State changes ease over the transition, with per-cell jitter or the `spreadFrom` sweep.
- **Drawing** (`FireRenderer.ts`, three draws plus texture uploads only when the grids change):
  - **Burn maps:** the grids as textures that every stylised material reads (`burn` option in `src/art/StylisedMaterial.ts`).
    - Ground, buildings and rocks char per pixel, with ash drifts and flecks, a scorch ring and glowing ember flecks where hot.
    - Bark chars.
    - Leaves brown, then drop. `look.leafKeep` of burned trees keep brown leaves; the rest stand as bare snags, shadows included.
    - Grass and small plants burn away.
    - Far tree cards darken and thin.
    - **Fire light** (the heat, blurred to `look.lightReach`) lights everything near flames.
  - **Flames** (`Flames.ts`): procedural flickering cards that lean downwind. Every hot cell has a chance of one (at least `minNear` near the camera, so spot fires always show), every 2nd or 4th cell further out (larger), and coarse-grid cells far away. Forest cells crown (`crownHeight`). Capped at `flames.max`, nearest first.
  - **Smoke** (`Smoke.ts`): soft lit puffs that loop in the shader. Columns rise per area (several over a large fire), lean with the wind, shear out at the top and glow from below near the flames. Low wisps rise over the flames near the camera, and steam where fire was put out. Puff counts keep a column continuous (`smoke.overlap`).
  - **Embers** (`Embers.ts`): sparks from flames within `embers.range`.
  - **Haze:** the scene's haze, plus more near big fires (`haze.*`), tints the sky toward the smoke colour, thickens the fog and dims the sun's glow.
- **Cost:** with no fire, the shaders skip all fire work (`uFireOn`) and nothing is picked or uploaded. With fire, there are three extra draws. Sites are re-picked twice a second or after moving `refreshDistance`.

## Vehicles

The fire engine (`src/vehicles/`, model in `src/world/props/fireEngine.ts`) is a wildland engine in the world's low-poly, flat-coloured style: a crew cab behind a long hood with a brush guard and a light bar, a compartment body with roll-up doors, the pump panel at the back, a booster hose reel, a ladder and two hard suction hoses on top. It is an original design with no markings. Every size and colour is in `config.vehicles.fireEngine`.

- **Placing it.** There is one engine, and it is not on the map until you put it there. In the debug panel's **Engine** section (`?debug=1`, then H), pick a spot from the dropdown or press **Place here** (or G) to drop it where you look, facing away from you. Placing it again moves it, and "No engine" takes it away. `?engine=<spot>` parks it at start (screenshot views use this). In code: `game.vehicles.placeAtSpot(id)`, `placeAt(x, z, yaw)`, `remove()`.
- **Spots** are markers of kind `vehicleSpot`, made in `scripts/build-world.ts`: `engine_station` (town, on a pad beside the fire station), `engine_landing` (fire camp turnaround) and `engine_lake` (the lake's west shore, its back to the water for drafting). Like other markers, they can be moved and turned in the editor. A spot faces the way its arrow points, the editor draws the engine on it, and trees and dressing keep `vehicles.spotClearance` away from it.
- **In the world** (`Vehicles.ts`): each vehicle is its own mesh (body plus four wheels) and a kinematic Rapier body (three boxes), not part of the merged static props, so it can move at any time. `setPose(x, z, yaw)` sets it on the ground and roads under its wheels (pitch and roll from `groundPose.ts`) and turns the wheels by the distance moved. `setSteer(angle)` turns the front wheels.
- **State** (pure and tested):
  - `VehicleState.ts`: the driver (`enter`/`exit`, used by driving); hose lines on the discharges and the reel (`connectLine`); the water supply (`connectHydrant` on any intake, `startDraft` on the suction intake); the tank (`pump`, refilled by a hydrant or a draft); `canMove` (false while anything is coupled); and `snapshot`/`restore` for saves. Each action returns `{ ok }` or a reason (`not-allowed`, `port-busy`, `wrong-port`...). The engine allows everything while it is on the map (`setCapabilities` is there for later play to limit it). Each change emits a `vehicle:*` event.
  - Ports and named points (`fireEngineLayout.ts`): `discharge-left`/`-right` and `intake-rear` (suction) on the pump panel, `intake-side` (hydrant), `reel`, `driverDoor`, `driverEye`. Use `vehicle.anchor(name)` for world positions and `anchorDirection` for which way a coupling faces.
  - Water (`waterSources.ts`, `Vehicles.waterSource`): the nearest town hydrant within `vehicles.water.hydrantReach`. For a suction intake it also finds the nearest water deep enough to draft from within the suction hose's length and lift.
- The debug overlay (F3) shows where the engine is, its tank, its water supply, the pump, priming and charged lines, and the hose (pattern, pressure, where the water lands).

## Driving

E at the driver's door (it glows; the prompt reads **Drive**, or **Stow everything and drive** when the hose is out, the water is on or the suction is in the lake) gets in. Anything coupled is stowed first: a real engine does not drive off with lines out. The camera goes to third person behind the truck.

- **Controls.** W drives, S brakes and then backs up, A / D steer. The mouse moves the camera round the truck; after `camera.recenterDelay` s without the mouse while moving it swings back behind. E (**Exit**) gets out once it is below `exitSpeed`, beside the driver's door, facing the way the truck points; the parking brake goes on, so a parked truck does not move. The controls show at the bottom centre while driving, each key in its own square.
- **Handling** (`src/vehicles/driving.ts`, pure, tests in `tests/driving.test.ts`): a bicycle model. Throttle eases off toward `maxSpeed` (16 m/s, about 58 km/h); pressing against the way it rolls brakes first, then reverses up to `maxReverse`; with no pedal it coasts down. The front wheels turn at `steerRate`, less at speed (`steerAtSpeed`), and it turns about the rear axle on its real wheelbase. The body sits on the ground and roads under its wheels each step (`groundPose.ts`), drawn between steps (`Vehicle.interpolate`), with the wheels turning and steering.
- **Hills.** It drives onto ground up to `maxSlope` (about 36°; most of the maps' hills are under that). Climbing, its top speed falls toward `hillSpeed` of top speed at the steepest grade, so it crawls up in low gear; off the pedals it feels `roll` of gravity along the slope, so it runs on downhill and rolls back on a steep climb, but stays put on gentle ground.
- **What stops it** (`DriveSystem.ts`): before each move the truck's box (lifted `clearance` m, so kerbs do not count) is tested against what the player bumps into: trees, rocks, buildings, props and the lake's deep water (`PhysicsWorld.overlapsBox`). It also stops at the play area's edge and on ground steeper than `maxSlope`. The debug overlay (F3) shows the speed and what stopped it. Blocked, it stops, or bounces back a little at speed (`bounce`). Parked against something, it can still drive out.
- While you drive, the player's capsule rides along without colliding, so collider streaming, the fire and the minimap follow the truck. Taking the engine away or moving it from the debug panel puts you back on foot.
- Every number is in `config.vehicles.driving` (with `camera` for the third-person view).

## Hoses and drafting

The hose (`src/hose/`) follows how a wildland engine crew works a booster line, simplified so each step is one press of E at a part of the truck. The part you are aimed at glows faintly the moment you aim at it, breathing slowly (`hose.highlight`; `fade` > 0 fades it in and out) and the prompt says in plain words what E will do. Every number is in `config.hose` and `config.vehicles.fireEngine` (`tankCapacity`, `refillRate`, `primeTime`).

Both are at the back of the truck:

| Part | E does |
| --- | --- |
| **The hose** (hangs down the back on the right, its nozzle on the tailboard) | **Deploy hose** (the water to it comes on) / **Stow hose** (and it is shut off) |
| **Suction intake** (low middle; only shows near water deep enough to draft from) | **Fill tank from lake** / **Stop filling from lake** |

- **Deploying the hose.** You get the nozzle; the 1" booster line (`hose.length`, 61 m) comes off the reel on the roof, over the back and tailboard, and lies where you walk, following the drawn ground and roads (`hose.lay`). Walk back over it and the slack is taken up; at full length it pulls taut, then stops you.
- **Spraying.** At the bottom centre, under the interact prompt: while you hold the hose, its controls (Spray on the left mouse button, R to switch the pattern). The hose runs back from the nozzle under your arm (`hose.hand.carry`, `carryBack`), out of sight ahead. Above them, the water tank (a drop, then litres) while the hose is out, or while filling from the lake; or, when you try to spray with no water coming, why, in yellow ("The water tank is empty"), for `hose.hintLinger` seconds. `hose.hint: false` hides it all. Hold left mouse to spray; R or right mouse switches a **straight stream** (narrow; about 21 m at its best angle) and **wide fog** (about 7 m). These match a real 1" booster line with a combination nozzle. Pressure builds over `hose.chargeTime` after the hose is taken out. The stream is a ballistic arc with drag (`stream.ts`). The nozzle points where you look, lifted `hose.aim.lift` (about 7°, as a nozzle is held a little high to carry the water), one-to-one with the view so the aim is easy to fine-tune (`nozzleElevation`): looking level it lands about 13 m out, 11° down about 7 m, 11° up about 17 m. It stays between `aim.minElevation` and `aim.maxElevation` (about 34°, so looking at the sky does not send the water straight up). The nozzle in hand turns to where the water will go, all the time you hold it, and follows the view over `aim.smooth` s. Each step's water is a parcel that flies its own path, so sweeping the nozzle bends the stream after it; its droplets leave with it and show where the core breaks up. Trees, rocks, buildings and the truck stop it (`PhysicsWorld.castSolid`), and it lands on the lake's surface; where it lands, `fire.extinguish` knocks the fire down over `nozzle.*.radius` at `rate`. Flow comes out of the 1900 L tank.
- **Filling from the lake (drafting).** Park with the back of the truck to deep water (the `engine_lake` spot). One press at the suction intake lays the 6 m hard suction to a strainer in the water and primes the pump; after `primeTime` the pump draws from the lake and refills the tank at `refillRate`, also while you spray. It works only where the water is within `vehicles.water.suctionLength`, no more than `maxLift` (3 m) below the pump and at least `minDepth` deep. A hydrant in town (within `hydrantReach`) feeds the tank without priming.

- **The water** (`hose.water`), drawn after the smoke and fogged like it, so it reads through a smoke column. A faceted, low-poly **core** (`StreamCore.ts`), drawn through the parcels in flight, holds together as a rope of water, thickening, then breaks up (`core.breakup` of the flight) into **droplets** (`WaterSpray.ts`, small lit spheres) and soft **mist** that drifts, rises a little and lies on the ground. Fog is a short, wide, faint cone of mist and droplets. Where the water lands, a splash of mist goes up. All of it is lit like the smoke: lit and shade colours, a sun glint, and a warm scatter when you look toward the sun. Droplets and mist near the camera fade out (`nearFade`, `mistNearFade`), so the spray never fills the screen.

Moving or removing the engine uncouples everything and the hose goes back on the reel. Pieces: `hoseLay.ts` (the laid path, slack, leash; pure), `smoothPath.ts` (smoothing the laid path; pure), `stream.ts` (trajectory and pressure ramp; pure), `HoseSystem.ts` (interactions, flow, drawing), `src/vehicles/PartHighlight.ts` (the glow on the part aimed at, also the driver's door), `src/ui/HoseHint.ts` (the on-screen controls hint, also for driving), `TubeMesh.ts`, `StreamCore.ts` (the faceted core), `WaterSpray.ts` (droplets and mist as points, and the shared water shading), `nozzleModel.ts`. Tests in `tests/hose.test.ts`.

## World editor

Open **`http://localhost:5173/editor`** with `npm run dev` (the page is `editor.html`; `vercel.json` turns on clean URLs so the deployed site serves it at `/editor` too). It renders the same world as the game (shared `src/core/Stage.ts`), so what you see is what you get.

The controls follow Unity's Scene view. The camera looks at a pivot point: it orbits, pans and zooms around it.

| Action | Input |
| --- | --- |
| Look / fly | hold right mouse; WASD, Q/E (down/up), Shift for fast; wheel while holding steps the fly speed through fixed values (×0.1 to ×8, `config.editor.flySpeeds`) |
| Orbit | Alt + left-drag (around the pivot) |
| Pan | middle-drag, or left-drag with the hand tool (Q) |
| Zoom | mouse wheel, or Alt + right-drag; limited to 2–450 m from the pivot (`config.editor.zoomMin` / `zoomMax`) |
| Frame the selection | F, or double-click it in the Hierarchy |
| Tools | Q hand, W move, E rotate, R scale; X switches the gizmo between global and local axes |
| Snap | hold Ctrl/⌘ while dragging the gizmo (0.5 m, 15°, 0.1 scale; `config.editor.snap`) |
| Select | click an object in the view or in the Hierarchy; click empty ground to clear |
| Add | **+ Add** in the toolbar, **+** on the Hierarchy, or Shift+A: a grid of every model with thumbnails, by category, searchable. Pick one, then click the ground (Shift-click keeps placing; Esc or right-click cancels) |
| Duplicate, delete | ⌘/Ctrl D, Delete |
| Undo / redo | ⌘/Ctrl Z, ⌘/Ctrl Shift Z |
| Save | ⌘/Ctrl S or **Save**. Saving is never automatic: the toolbar shows "Unsaved changes" and the tab title gets a •. |
| Stats | F3 (shown in the top-left of the view). The minimap is always on and outlines the dressing areas and triggers; click or drag on it to centre the view there (the ring marks the point the camera looks at). |

- **Layout:** the Hierarchy is on the left (every entity in the level, grouped and searchable), the Inspector on the right, and the minimap in the bottom-right.
- **What you can edit:**
  - props: every kit model, plus the procedural lookout tower, rock and boulder;
  - markers: spawn, actor spawn, camera point;
  - triggers: box or sphere, with tags;
  - dressing areas: centre, radius, seed (Reroll), clear-trees.

  The Inspector edits the numbers. Area layers are edited in the map's JSON, and four starting mixes (wildflowers, shrubs, rock outcrop, oak grove) are in `src/editor/areaPresets.ts`.
- **Heights follow the ground.** Sliding an object keeps its height above the terrain (`position[1]` in the map file). Dragging the gizmo's Y axis changes that height.
- **Instant feedback:** the editor draws hand-placed props itself (`src/editor/EntityViews.ts`; the World is built with `drawHandPlaced: false`), so a drag shows at once. Scatter, clearances and dressing rebuild about 0.6 s after an edit settles (`config.editor.rebuildDelay`; a rebuild takes about 0.5 s).
- **Save** validates the level (`src/world/levelValidate.ts`), formats it (`src/world/levelFormat.ts`: short arrays on one line, coordinates in millimetres) and writes the open map's `src/data/maps/<id>.json` through a dev-server endpoint (`vite.config.ts`). The editor page ignores the hot update of its own save. An open game tab reloads with the new level, and **Play ↗** opens one. A production build has no endpoint, so Save downloads `<id>.json` instead.
- **Code:** the document (`LevelDoc`) and its snapshot undo (`History`) are pure and tested (`tests/editor.test.ts`). `EditorCamera.ts` is the pivot camera on top of `CameraRig` free mode (flying goes through the `editor` input context). `Editor.ts` wires picking, the `TransformControls` gizmo and placement. `EditorUI.ts` is the DOM. `Thumbnails.ts` renders the Add menu's pictures once, a few per frame, the first time the menu opens.
- **Next:** narrative sequences get their own mode on the same base (see PLAN.md 5.6).

### Adding a prop type

1. Write a builder that returns a vertex-coloured `BufferGeometry` (origin at the base centre, Y up, metres). See `src/world/props/buildings.ts`.
2. Register it in `src/world/PropRegistry.ts` with a `clearRadius`. Add `collision` for static colliders. Add `footings` (local x, z points) if it stands on legs or piers: it is then set on the lowest ground under them, and distant copies in other maps keep their true height and get `params.footingDepth` to reach down to the coarse ground drawn there.
3. Place it in a map file, or from the editor's **Add › Structures** list (it appears there automatically).

## Performance (M0, measured)

At 1920×1080 on an Apple M5 Pro (ANGLE Metal), the frame time is about 3 ms, with 125–145 draw calls. About 0.73–0.8M triangles are submitted, including the shadow pass. The plan's budget is under 300 draw calls and under 400k visible triangles, so triangles are still over. Integrated-GPU tuning is part of M4. The cheapest levers are `vegetation.lod12`, `grass.radius` and `world.terrainLodDistance`.

**All-kit vegetation, after the culling pass** (render only, measured by timing `post.render` with a 1-pixel `readPixels` sync, Apple M5 Pro, ANGLE Metal, shadow pass included):

| View | 1280×720: triangles / draw calls / ms | 1440×900 @2x: ms |
| --- | --- | --- |
| Meadow | 1.2M / 188 / 2.6 | 8.3 |
| Tower | 3.4M / 228 / 6.4 | 8.4 |
| Summit | 2.6M / 260 / 6.6 | 8.6 |
| Inside the forest | 1.7M / 216 / 6.0 | 8.4 |

Before the pass the same views submitted 4.3–5.5M triangles and 254–292 draw calls. Most of the saving came from three things:
- placed dressing no longer draws everything everywhere;
- dressing trees now use the tree LODs;
- tree shadows come from cheap stand-ins instead of drawing near trees twice.

These numbers were measured on the old 1000 m map. On the 500 m map, render time at 1440×900 @2x is 5.7–8.0 ms without ground cover. Ground cover (about 3–5k plants) adds about 1 ms and 1.0–1.7M triangles. With the denser grass (10–32k tufts), each of tufts, ground cover and water costs about 1 ms, and all trees about 2 ms. (On battery the GPU runs slower: the whole meadow frame then takes about 13–14 ms, of which about 8 ms is sky and post-processing alone.) A full ground-cover rebuild takes about 35 ms; walking only builds new 16 m tiles.

The GPU is now fill-bound (overlapping leaf cards), not triangle-bound. CPU: a near/mid refresh takes about 0.2 ms. The far-card refresh over all ~60k scattered trees takes about 4 ms and runs every 25 m. The levers are `vegetation.lod01`, `vegetation.shadowDistance`, `kit.far`, `render.renderScale` and `render.msaa`. Because the playable area is small, `world.outerTreeExtent` and `vegetation.cellOuter` (the distant forest) can be cut without changing anything the player walks through.

**Fly-through profile:** `node scripts/profile-fly.ts [--map town] [--speed 108] [--height 30] [--seconds 8]` flies the free camera across a map headless and prints frame times and each world system's per-frame cost. Before tile streaming, debug fast-fly over the town managed about 3 fps: grass tiles cost about 22 ms each, and a whole row was built in one frame. With streaming and the coarse colour grid it holds 60 fps (p99 about 29 ms with all 300+ town models), and grass and ground cover cost about 3 ms per frame while tiles stream in.

## Rules

- All assets are original, procedural or CC0. Nothing is copied or traced from Firewatch.
- Pure logic (`EventBus`, `InputContexts`, `HeightSampler`, `tileStream`, `townManifest`, `noise`, `fields`, `scatter`, `vegLod`, `lakeShape`, `habitat`, `presetMath`, `color`, `physics/shapes`, `player/movement`, `levelValidate`, `levelFormat`, `worldDef`, and the editor's `History`, `LevelDoc`, `groundRay`, `palette`) imports no Three.js and has tests in `tests/`.
- `world.json` and every map are validated at load (the game refuses to start on errors, listing each one) and before every editor save.
- Every art and feel number lives in `src/config.ts`, `src/art/` or `src/data/art-presets.json`.
