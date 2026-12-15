# Dev tools: scripts, debug, routes

_For agents. How to run, capture, debug and inspect the game._

## Scripts

```sh
npm install
npm run dev        # http://localhost:5173
npm run build      # typecheck + production build into dist/
npm run typecheck
npm run test       # Vitest (pure logic only)
npm run shots      # Playwright screenshots into screenshots/ (+ contact.png), at the High graphics level
```

`npm run shots` options:

```sh
npm run shots -- --map town                          # one map's views only
npm run shots -- --preset dusk                       # one preset from every view
npm run shots -- --only lake_shore                   # one view
npm run shots -- --biome californiaFoothills
npm run shots -- --cam "x,heightAboveGround,z,yawRad,pitchDeg;..."   # scouting shots
npm run shots -- --map fire-camp --fire hill-fire    # with a wildfire scene loaded (-> ...__fire-hill-fire.png)
npm run shots -- --map fire-camp --engine engine_lake   # with the fire engine at a spot (-> ...__engine-engine_lake.png)
npm run shots -- --only lookout --quality low        # at another graphics level (-> ...__low.png); default high
```

The harness starts Vite, opens headless Chromium (ANGLE/Metal on macOS), waits for `window.__gameReady`, and saves a PNG for every view of every map (`<map>__<view>__<preset>.png`). The views are camera positions in `scripts/shot-views.json`, written by `scripts/build-world.ts` (`view(...)` in each map's section) and opened with `?cam=`. It also writes a labelled `screenshots/contact.png`. Compare the shots with `reference/` after every visual change.

## Debug keys (only with `?debug=1`)

| Action | Key |
| --- | --- |
| Debug panel | H |
| Stats overlay (fps, draw calls, triangles, position, player state) | F3 |
| Free fly: toggle / up / down / fast | ` (backquote) / Space or E / Q or C / Shift |
| Wildfire: light a spot fire / put fire out (hold), both where you look | I / F |
| Put the fire engine where you look (moves it if it is out) | G |

Without the flag none of these exist, and the keys do nothing. While the debug panel is open, Esc frees the mouse for the panel instead of pausing; click the game to look around again. Free fly goes anywhere. Turning it off drops the player on the ground under the camera, unless that is deep water or outside the bounds (then the player stays where they were).

The minimap (`src/ui/Minimap.ts`, at the bottom left) shows in free roam only: no scene playing (an extra's free roam after its title counts), no menu open, not in shot mode or the scene editor. A key hint sits over it, in the walk hint's key caps: M **Hide map** puts the map away, leaving only M **Show map** in the corner to bring it back (for everyone, not only with `?debug=1`; not saved between visits). The debug panel's Minimap tool also shows it in scenes and the editor (never over a menu). It shows `minimap.viewSpan` (400 m) around the player, north up, with the player's arrow and view wedge in the middle; the barrier is dashed. The walkable world and `minimap.margin` around it are baked once at `minimap.metresPerPixel`, from the same fields as the terrain (ground color, hillshade, 10 m contours, the lake), a few milliseconds per frame and rows nearest the player first, so the first open never hitches; the whole bake takes several seconds. Every tree and rock is a dot. Settings are in `config.minimap`.

## Routes

- `/`: the game.
- Any other page a browser goes to redirects to `/`, whatever the path looks like (`/foo`, `/foo.html`, `/a/b.php`). Missing files the game fetches (models, textures, audio) stay real 404s, so optional-asset checks keep working.
- In dev and preview this is done in `vite.config.ts` (`appType: 'mpa'` plus a small routes plugin: a navigation, or a request for HTML, that nothing served).
- On load the page tidies its own address before the game reads it (`src/core/pageUrl.ts`, with `history.replaceState`, no reload): the path becomes `/` (so `/index.html` does too), the hash goes, and the query keeps only the arguments below with a value the game takes (`queryRules`: a known graphics level, preset, biome, fire scene, vehicle spot or scene; `cam` as 3 to 5 numbers; `debug` on; `edit` on the dev server only, bare or with a scene id). Unknown arguments, unknown values and repeats are dropped (`cleanQuery`, `src/core/query.ts`, pure and tested). A new argument the game reads needs a rule there.
- Dev only: `POST /__scenes/save?id=<id>` writes `src/data/scenes/<id>.json` (the scene editor's save; `vite.config.ts`, `sceneSave`). It checks the id and that the body parses, and the write does not reload the page. Deployed, `vercel.json` (clean URLs, no trailing slash) and `public/404.html` do the same.

## Query strings

- `?quality=low` (`medium`, `high`) starts on a graphics level without saving it (see [performance.md](performance.md#graphics-levels)). `npm run shots` and `scripts/profile-fly.ts` pass `high` unless given `--quality`.
- `?preset=dusk` starts on an art preset (`morning`, `midday`, `goldenHour`, `dusk`, `night`, `smokeOrange`).
- `?biome=californiaFoothills` overrides the level biome.
- `?cam=x,h,z,yaw,pitch` is a deterministic capture from any position. `h` is the height above the ground and pitch is in degrees.
- `?debug=1` turns on the debug tools: the debug panel, the stats overlay, the minimap in scenes and free fly.
- `?fire=hill-fire` loads a wildfire scene from `src/data/fire-scenes.json` at start: `smoke-report`, `cabin-fire`, `training-burn` (the fire station's yard), `hill-fire`, `camp-blaze` or `aftermath` (all but `training-burn` at the fire camp; see [Wildfire](gameplay.md#wildfire)).
- `?engine=engine_station` parks the fire engine at that vehicle spot at start (see [Vehicles](gameplay.md#vehicles)).
- A scene's world (its `setup` and the `set` of the waypoints before where it starts: time of day, fire, engine) is applied as it begins; `?preset=`, `?fire=` and `?engine=` are applied after it, so they win (see [story.md](story.md#the-world-time-of-day-fire-engine)). `?scene=first-smoke` starts First Smoke at the foot of the tower.
- `?edit` (dev only) opens the scene editor, on the first scene; `?edit=trail` on that one (see [story.md](story.md#the-scene-editor)).
- `?scene=trail` makes the main menu's Continue play that scene (`src/data/scenes/`), `?scene=free` leaves Continue out; without it the saved progress decides (see [story.md](story.md#which-scene-plays)); the menus' Chapters switch in place. `?cam=` never plays one, and shows no menu. To start over, clear `wildfire.campaign.v1` from localStorage.

## Debug panel

Open the game with `?debug=1` and press **H** (`src/debug/DebugPanel.ts`). It is a small translucent box in the same style as the stats overlay, with three sections:

- **Tools**: free fly, stats overlay, minimap in scenes and collider lines, each with an ON/OFF tag.
- **Time of day**: a dropdown of art presets (it blends live) and the blend time.
- **Settings**: render scale and field of view. To add more, add entries to the `SETTINGS` list at the top of the file.
- **Engine**: a dropdown of this map's vehicle spots ("No engine" takes it away) and **Place here** (same as G). There is one engine: placing it again moves it.
- **Fire**: a dropdown of fire scenes by id, like the engine spots (`src/data/fire-scenes.json`; "No fire" clears; `?fire=<id>` picks one at start), **Spot fire** (same as I) and **Put out** (puts out the spot fire nearest where you look, at once; hold F to put fire out gradually). Both aim where the view meets the ground (`config.fire.debug`). Fire look values are in `config.fire`.

The game's own text (menus, title cards, pages, subtitles, prompts) uses **KC Leisure Park** (Kern Club; a desktop licence, see `public/fonts/CREDITS.md`), from `public/fonts/`, as `--font`: Thin for regular text, Bold (600 and up) for headings (the wordmark, scene titles, the menus' headers and eyebrows, speaker names) and the chapter names in the list. It is an all-caps face, and this copy draws only letters and some punctuation, so its `@font-face` rules in `index.html` take only those characters (`unicode-range`): digits, `? ( ) - /` and the rest fall through to **Kulim Park** (Google Fonts, SIL Open Font License). Its Bold smears below about 14 px, so small labels use the Thin cut. What is said and read (dialogue lines, the prologue's pages, and the answers to both) is set in Kulim Park, mixed case, as `--font-text`; their labels (speaker names, key hints) keep KC Leisure Park. The developer tools (debug panel, stats overlay, minimap, scene editor) keep Kulim Park, as `--font-tools`.

Other tunables are no longer in the panel. Edit them in `src/config.ts`, `src/art/` or `src/data/art-presets.json`.

`ArtDirector.apply(name, seconds)` blends presets in code (a future sequencer step will call it).
