# Performance

_For agents. Budget, measurements and levers._

## Budget

60 fps on a recent laptop with integrated graphics at 1080p (see [Graphics levels](#graphics-levels): the game starts on Low). Targets: under 300 draw calls, under 400k visible triangles, one shadow map, instanced vegetation, texture-free materials (the road and sign packs keep their textures, packed into one atlas), chunk culling, no per-frame allocations in hot paths (reuse vectors). If a feature threatens the budget, cut quality in config first, then ask.

## Graphics levels

The pause menu's Graphics picks a level from `config.graphicsQuality` (`src/core/quality.ts`, pure, tested). A level sets render scale, MSAA, bloom, the shadow map's size and reach, the tree LOD distances and tree-shadow distance, and the grass and ground-cover radii. All of them apply live through `syncConfig`; turning bloom off swaps in a post pass without it.

- **Low** (the default, `config.graphicsDefault`): half render scale, no MSAA, no bloom, a 1024 shadow map over ±80 m, grass to 35 m, ground cover to 24 m, near trees to 35 m and mid trees to 120 m.
- **Medium:** 0.75 scale, 2× MSAA, the 2048 shadow map over ±100 m, the distances in between.
- **High:** the values in the config sections themselves (a test keeps them in step). `npm run shots` and `scripts/profile-fly.ts` render at High unless given `--quality`.

The saved choice is the level's id (`wildfire.settings.v1` in `localStorage`; an older saved render scale maps to the level with that scale). `?quality=` overrides it for the visit without saving. On the M5 Pro fly-through (trail, 18 m/s, 4 m up), Low cuts grass and ground-cover CPU time by about 35%. The GPU saving still has to be measured on integrated graphics.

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

The GPU is now fill-bound (overlapping leaf cards), not triangle-bound. CPU: a near/mid refresh takes about 0.2 ms. The far-card refresh over all ~60k scattered trees takes about 4 ms and runs every 25 m. The levers are `vegetation.lod01`, `vegetation.shadowDistance`, `kit.far`, `render.renderScale` and `render.msaa`. `world.outerTreeReach` and `vegetation.cellOuter` (the distant forest) can be cut without changing anything the player walks through.

**Load time:** building the whole world takes about 1.8 s (it was about 5 s before the near terrain moved to a worker; one area alone took about 2.2 s, of which terrain was 1.4–1.9 s). The 2 m chunks cost about 35 ms each, now off the main thread: requesting and receiving them costs the main thread about 0.01 ms per frame, even in debug fast fly. `window.__gameReady` waits for the chunks around the camera (or `world.readyWaitFrames`). The levers are `world.nearStreamRadius` (fewer near chunks in memory) and `world.nearInFlight`.

**Fly-through profile:** `node scripts/profile-fly.ts [--map town] [--speed 108] [--height 30] [--seconds 8]` flies the free camera across a map headless and prints frame times (and when the worst frame fell) and each world system's per-frame cost, terrain streaming included. The worst frame is often the first one after the pause menu closes, which is warm-up, not streaming. Before tile streaming, debug fast-fly over the town managed about 3 fps: grass tiles cost about 22 ms each, and a whole row was built in one frame. With streaming and the coarse colour grid it holds 60 fps (p99 about 29 ms with all 300+ town models), and grass and ground cover cost about 3 ms per frame while tiles stream in.
