# Foothills town layout

The approved low-fi layout for the foothills town: a lookout tower on a high point, a dirt trail winding down into a lakeside town, a main road leading out of town, a lake, a creek and a lot of trees. This folder is the brief for building it. Nothing here is wired into the game yet.

Read this whole file before touching the town, roads, buildings, creek or bridge. The rules in `CLAUDE.md` still apply (original or CC0 assets only, no story content, pure logic stays free of Three.js and gets tests, every tunable in `src/config.ts` or `src/art/`).

## Files

| File | What it is |
| --- | --- |
| `town-map.png` | The approved map as designed. Low-fi on purpose, no labels. Look at this first. |
| `town-map-annotated.png` | The same map with a 100 m world grid, a scale bar and labels. Use it to read coordinates. |
| `town.layout.json` | The layout in metres: tower, hills, lake outline, creek, trail, main road, streets, bridge, every building (position, footprint, rotation) and the tree zones. Planning data. |
| `town.level.json` | A `level.json` (version 1) draft built from the layout. It passes `validateLevel`. Not the live level. |
| `town.game.layout.json` | Generated. The parts of the game layout `level.json` cannot hold yet (the creek). |
| `../../scripts/build-town-level.ts` | Builds the game's `src/data/level.json` (see "The game level" below). |
| `../../tests/townLayout.test.ts` | Checks the draft and the game level: valid, everything inside the terrain, the trail, road and tower join up, no building in the lake or on a street, only the main road crosses the creek, and the trail is not too steep. |

## What the layout is

- **Tower:** on the tallest hill in the north-east, at world (222, -90), about 36 m above the trailhead. It is 275 m in a straight line from the trailhead.
- **Trail:** a dirt trail with switchbacks, about 465 m long, from the tower down to the **trailhead** at (27, 104). That is the east end of Main Street. Its length matches the current level's trail (about 460 m). The goal is no steeper than about 20%.
- **Town:** strung along Main Street on the lake's north shore, centred near (-222, 89). 28 houses, 2 store-looking buildings with street-facing awnings, a fire station and a ranger station. Ten side streets, including a back lane and a short lake lane.
- **Main road:** one road in and out of town. It enters at the west edge of the terrain at (-500, 72), runs about 530 m east as Main Street and ends at the trailhead. There is no second way out.
- **Lake:** about 300 m by 170 m, centred near (-49, 230), on the south side of Main Street. A short lane, `street_04`, runs from Main Street down to its north shore at (-102, 158). There is no pier or dock.
- **Creek:** comes down from the north-west hills, crosses Main Street at a bridge at (-202, 114), and runs into the lake's north-west shore.
- **Trees:** forest on the hills and around the edges (about 1,000 trees on the low-fi map, which is only a density guide), open oak meadow around the town and the trailhead, trees and reeds along the creek and shore. The town centre and the meadow around it stay open.
- **Landmarks:** the fire station is the only labelled building on the approved map. The general store, diner, church and lake cafe from earlier drafts were removed. Do not add them back. The ranger station is unlabelled.

## Coordinates and scale

- Level coordinates: x east, z south, y up. **North is -z.** The map's top edge is north.
- The map is 1150 x 780 px. `x = (px - 682.5) * 0.8`, `z = (py - 237.5) * 0.8`. World (0, 0) is at map pixel (682.5, 237.5). The map covers x -546..374 and z -190..434 m. The west 46 m of the map lies beyond the terrain edge (x = -500) and is ignored; the road is cut off at the edge.
- **Why that origin:** the valley walls in `config.height` start 210 m from the world origin. The origin sits between the tower and the town centre, so both are about 240 m out and the tower hill and the town stay on gentle ground.
- `town.level.json` sets `terrain.size` to **1000** (the current level is 500). See the open questions.
- Map line widths are symbolic. Use real widths: trail 2.2 m, main road 7 m, side streets 4.5 m.
- `rotationY` is in radians. For buildings, local +X runs along the street and local +Z (the front) faces the street. For the tower, local +Z points toward the trail. For markers, the camera looks along (-sin y, -cos y).
- Prop `position[1]` is a height above the ground, as everywhere else in `level.json`.
- A few buildings (the fire station, one shop, the ranger station) were moved up to 12 m along their street from where the map draws them, so none sits on a side street. Their size and facing are unchanged.

## Key positions

| Thing | World (x, z) | Notes |
| --- | --- | --- |
| Lookout tower | (222, -90) | `lookoutTower` prop, front toward the trail |
| Trailhead and player spawn | (27, 104) | spawn is 6 m west, facing the tower |
| Fire station | (-246, 134) | south side of Main Street, west of the creek, footprint 35.2 x 20.8 m |
| Ranger station | (-17, 86) | north side, near the trailhead |
| Bridge | (-202, 114) | Main Street over the creek, 14 m long, 8 m wide |
| Lake lane | (-103, 114) to (-102, 158) | `street_04`: leaves Main Street east of the creek and ends at the shore. It never crosses the creek. |
| Road enters the terrain | (-500, 72) | west edge |

## Streets

Paths `street_01`..`street_10`, 4.5 m wide:

| Id | Where |
| --- | --- |
| `street_01` | North street (east) |
| `street_02` | North street (centre-east) |
| `street_03` | South street (west of the creek) |
| `street_04` | Lake lane (south of Main Street, ends at the lake shore) |
| `street_05` | Back lane (east-west, north of Main Street) |
| `street_06` | North street (west) |
| `street_07` | North street (far west) |
| `street_08` | South street (far west) |
| `street_09` | Cul-de-sac off back lane (west) |
| `street_10` | Cul-de-sac off back lane (east) |

## How the layout maps onto the engine today

| Feature | In `town.level.json` | Engine support |
| --- | --- | --- |
| Hills, flat town bench, road cut | `terrain.patches` (flatten, raise) | Supported. Values are a first guess: tune by walking it. A flat bench holds the town, the lake and the lower valley. The tower hill is a 36 m mound. A cut keeps the road level where it leaves through the valley wall. |
| Lake | `terrain.lake.outline` (12 control points) | Supported. It is about 3x the area of the current lake, so check the water mesh, shore dressing cost and the shoreline. |
| Trail | path `trail_main`, trailhead to summit (same direction as today) | Supported. Existing summit and trail dressing is reused. |
| Main road, side streets | paths `road_main`, `street_01`..`street_10` | The geometry works, but every path is drawn as a dirt trail. **Needs a surface per path** (for example `dirt`, `gravel`, `asphalt`) in the schema, validator, terrain colour and footsteps. |
| Forest, meadows | `zones` (`forest_*`, `hill_forest_*`, `meadow_*`) | Supported. Species mixes copy the current zones. |
| Tower | prop `lookoutTower` | Supported. |
| Houses, shops, fire and ranger station | props `house`, `shop`, `fireStation`, `rangerStation` with `params.footprint` | **Not registered yet.** The game logs "Unknown prop type" and the editor shows a placeholder box, so the town is already visible in the editor. Needs procedural builders and simple colliders. |
| Bridge | prop `bridge` | **Not registered yet.** Same as above. |
| Creek | `town.layout.json` only | **Not supported.** Needs a shallow channel in `HeightSampler` and a water ribbon, like the lake. |
| Street trees, road verges | `dressing.paths` `town_street_trees`, `town_verge_grass` | Supported. |
| Spawn and vantage markers | `markers` (`spawn` plus 6 vantages for `npm run shots`) | Supported. |

## Measured on the draft

Run against the project's own `HeightSampler` and `config.height` (see `tests/townLayout.test.ts`):

- **Trail:** 465 m, rises about 36 m. The average grade is about 9%. 95% of the 4 m steps are at or under 26%, and the steepest is about 41%, at three hairpins. 12 of 120 steps are over 20%. To meet the 20% goal, ease those hairpins in `trail_main` or soften the hill.
- **Main road:** the steepest step is about 3% after the road cut.
- **Lake:** water level about 0.9 m below the town ground. The town and the trailhead sit at about 1 m.

## The game level (what is built)

The game does not use the draft's coordinates. `node scripts/build-town-level.ts` writes `src/data/backups/level-town.json` (not live: the live `src/data/level.json` is the original pre-town world; copy the town file over it to play it) from an arrangement authored at the top of that script. It keeps this layout's pieces and their order (road in from the west, Main Street, trailhead at its east end, the creek under the bridge, the tower on the tallest hill in the north-east), with these changes:

- **Spread out** on an **800 m** terrain. The tower is about 460 m from downtown and from the lake. The lake (about 310 x 175 m) lies south-east of town, past a meadow at least 90 m wide. A lane runs down to it.
- **A bigger town, after `reference/town.jpg`.** Downtown is a 170 m stretch of Main Street, a 15.4 m paved strip. Both sides have continuous rows of `storefront` buildings, 2 or 3 storeys, in brick, clapboard with a false front, or with a covered upper balcony. Each storefront brings its own sidewalk and kerb, and `streetLamp`s line the kerbs. Four paved cross streets leave downtown. Gravel residential streets around it are lined with houses, generated along each street with seeded sizes and setbacks. A house is skipped wherever it would overlap a road, the creek, the lake or another building, or sit on ground that drops more than 1.1 m across its footprint. That gives about 27 storefronts and 78 houses. The fire station (on its own levelled pad, west of the creek) and the ranger station (by the trailhead) are kept.
- **Elevation like the pre-town world.** Downtown sits on a levelled bench, and everywhere else keeps its rolling hills. The tower hill is 55 m high and 230 m in radius. Other hills ring the valley, and the road climbs out of it to the west.
- **A longer trail** (2.8 m wide, about 810 m, rising about 59 m). It runs east from the trailhead over a knoll, dips to a saddle, then spirals more than once around the tower hill to the summit, like the old world's trail. Its steepest stretches match the old trail's (95% of 4 m steps at or under 26%, the steepest 38%, from the rolling ground); its median grade is 9%.
- **The lookout view.** A sparse oak meadow (`meadow_lookout_view`) runs down the tower hill toward the town and the lake. `vantage_lookout` stands on the catwalk facing them. Other vantages: `vantage_downtown` (the `town.jpg` view along Main Street), `vantage_knoll`, `vantage_lake_to_town` and the rest.
- **The creek** is planned in the script and saved to `town.game.layout.json`; it is not built yet. The bridge marks where the road will cross it.

Rerunning the script overwrites `src/data/backups/level-town.json`. If you edit the town in the editor, either re-apply your edits after rerunning or stop using the script.

## Try the full-scale draft

1. Back up `src/data/level.json`. The game and the editor both read that one file.
2. `cp reference/map/town.level.json src/data/level.json`
3. `npm run dev`, then open `/editor` to see the layout, and the game to walk it.

## Built so far

- Steps 1 and 2: terrain, lake, paths and per-path surfaces (`dirt`, `gravel`, `paved`: ground colour, edge, wear depth and footsteps).
- Step 3 as simple massing: `house` (1 or 2 storeys, colour by `params.variant`), `shop` (false front and striped awning), `fireStation` (engine bays and hose tower), `rangerStation` (porch). Downtown adds `storefront` (`params.style`: `brick`, `clapboard` or `balcony`; `params.storeys`; it includes its sidewalk) and `streetLamp`. All have colliders. Sizes and colours are in `config.buildings`.
- `bridge`: a deck with railings, level with the road. The creek under it is not built yet (step 4).

## Suggested order of work

1. **Terrain and lake.** Load the draft. Tune the patches so the tower hill, the town bench and the lake read well. Ease the trail hairpins. Check that the town sits level and the lake shore looks right. Check the minimap bounds and `config.height` at `terrain.size` 1000.
2. **Road and street surfaces.** Add a per-path surface, with tests. Main road: paved. Side streets: gravel or dirt. Trail: dirt. Footsteps should follow the surface.
3. **Buildings.** Procedural builders in `src/world/props/buildings.ts`, registered in `PropRegistry.ts` with `clearRadius` and simple box colliders. Read `params.footprint` for size. Houses vary by seed or `params.variant`. Shops get a striped awning on the front. Keep them low-poly and vertex-coloured, in the same style as the tower.
4. **Creek and bridge.** Carve a shallow channel along the creek points, add a water ribbon that flows into the lake, then build the bridge.
5. **Town dressing.** Yards, fences (the plan lists a `fence` prop), street trees, and clearing scatter trees off building footprints.
6. **Shots and checks.** Run `npm run shots` from every vantage. Compare with `reference/`.

## Done when

- From the summit you can see the lake and the town. From the trailhead the road runs west, out of the map.
- The trail can be walked from the tower to Main Street with no gaps, and the road and streets connect.
- The creek can only be crossed on the bridge (or by wading where it is shallow). No other road or street crosses it.
- The town reads as a town from the trail: houses on streets, the fire station on Main Street, a lane down to the lake.
- No new warnings in the console, `npm run typecheck` and `npm run test` pass, and the frame rate stays within the budget in `PLAN.md`.

## Open questions

- **Terrain size.** The layout needs about 920 x 624 m, so the draft uses 1000. The current level is 500. A bigger terrain costs more to render. If that is a problem, reduce the scale (0.5 m per map pixel fits in about 600 m, with a 290 m trail) and say so here.
- **Town density.** The low-fi map has about 30 buildings. That is enough to read as a town. Add more in the editor if it feels thin once it is built.
- **Creek representation.** A path will not do, because paths are trails. It needs a small new feature (see step 4).

## About the layout data

The layout was drawn as a low-fi map and then converted to metres by a script that is not in this repo. After you start editing `src/data/level.json` in the editor, that file is the source of truth. `town.layout.json` is the original plan and the home for things `level.json` cannot hold yet (the creek). If you change the plan, update this folder.
