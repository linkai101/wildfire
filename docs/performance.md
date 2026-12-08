# Performance

_For agents. Budget, measurements and levers._

## Budget

60 fps on a recent laptop with integrated graphics at 1080p (render scale adjustable: the pause menu's Graphics sets it to `config.graphicsQuality` steps). Targets: under 300 draw calls, under 400k visible triangles, one shadow map, instanced vegetation, texture-free materials (the road and sign packs keep their textures, packed into one atlas), chunk culling, no per-frame allocations in hot paths (reuse vectors). If a feature threatens the budget, cut quality in config first, then ask.

## Measured

First measurement, on the old single 1000 m map: at 1920×1080 on an Apple M5 Pro (ANGLE Metal), the frame time is about 3 ms, with 125–145 draw calls. About 0.73–0.8M triangles are submitted, including the shadow pass. Triangles are over budget. An integrated-GPU pass is still open (see [roadmap.md](roadmap.md)). The cheapest levers are `vegetation.lod12`, `grass.radius` and `world.terrainLodDistance`.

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
