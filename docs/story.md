# Story: scenes, missions and the radio

_For agents. How scenes run, how progress is kept, and the scenes built so far._

Scenes are built out of order. Each one runs on its own from its own first waypoint, and the pause menu jumps to any of them. Progress only decides where play starts and what the menu marks as done.

## Pieces

| File | What it is |
| --- | --- |
| `src/data/scenes/<id>.json` | a scene, as data: what is said, and the waypoints the player goes through |
| `src/story/sceneFile.ts` | the scene file format (`SceneFile`, `Waypoint`), `validateScene`, `formatScene` (pure) |
| `src/story/sceneScript.ts` | `ScriptRun`, which plays a scene file through the context, `sceneRoute`, and `sceneFromFile` (pure) |
| `src/story/guide.ts` | `buildRoute` (the route through the waypoints) and `Guide` (leads the player along it and aims the view) (pure) |
| `src/story/scene.ts` | `SceneDef` (id, title, kind, `create`), `SceneStart` and `SceneContext`, everything a scene may touch |
| `src/story/scenes/index.ts` | every scene file, in campaign order, checked as it loads |
| `src/story/radio.ts` | `RadioQueue`: conversations queued, shown a line at a time, answered (pure) |
| `src/story/hints.ts`, `src/story/HintMarker.ts`, `src/ui/HintPointer.ts` | hints: where a scene wants the player to go or look; the maths (pure), the beacon and motes in the world, the pointer at the screen's edge |
| `src/story/pathProgress.ts` | `PathTrack`: a polyline measured by arc length, projected onto, sliced (pure) |
| `src/story/campaign.ts` | the save (`wildfire.campaign.v1` in localStorage), `pickScene`, `complete`, `unlocked` (pure) |
| `src/story/SceneDirector.ts` | glue: builds the real context, steps the scene, reads the radio keys, leads the player and aims the view, fades for cuts and scene switches, saves progress |
| `src/ui/Subtitles.ts`, `src/ui/TitleCard.ts` | the radio on screen, and the scene title at its start |
| `src/editor/` | the scene editor (dev only): `SceneEditor` (the layout, toolbar, camera, saving, play, adding and dragging), `PanelViews` (the sidebars), `SceneOverlay` (what it draws in the world), `sceneEdit` (its model, pure) |

Scene logic goes through `SceneContext` only, so it runs without Three.js: `tests/story.test.ts` plays the Trail's file over the real world's paths with a fake context.

## Which scene plays

On load (not in shot mode), `Game.startScene` takes, in order: `?scene=<id>` (or `?scene=free`), then the save's current scene, then the first scene not done, else free roam. Picking a scene (or Free roam) in the pause menu switches in place, with no reload (`SceneDirector.switchTo`): the screen fades out, the scene being played stops (radio, guided walk and view), the game goes back to a clean state (`Game` passes `reset`: out of the engine, the hose stowed, the bounds the barrier), the new scene begins, and the screen fades in. Free roam leaves the player where they are. `config.story.unlockAll` (on while in development) lists every scene; off, the menu lists only those done and the current one.

A scene begins with the player at its first waypoint, facing along the way on; the save marks it current. When it calls `ctx.complete()` it is marked done, the next scene not done becomes current, the radio stops and play goes on in free roam.

Marker and path ids must be unique across the whole world (tested), since scenes name them.

## Scene files

A scene is a JSON file in `src/data/scenes/` (every file there is loaded; `ORDER` in `src/story/scenes/index.ts` gives the campaign order), and made in the scene editor ([below](#the-scene-editor)) or by hand. It is checked as it loads (`validateScene`; the tests also check it against the world's paths) and saved through `formatScene`, so diffs stay small (a test checks every file is formatted).

- **`id`, `title`, `kind`** (`mission` or `scene`; not edited in the editor for now).
- **`path`** (optional): a level path the legs follow, and **`pace`**: the guided walking pace, 0.5 to 5 m/s (`config.story.guide.minPace`, `maxPace`; the player's own walk is 2.4, a sprint 4.8).
- **`waypoints`**: the player goes through them in order, starting at the first. The last is the end, and only the last.

**A waypoint** is `{ at: [x, z], type, talk?, wait?, look?, bounds?, hint? }`. Its `type` says how the player goes on to the next:

| Type | Going on |
| --- | --- |
| `walk` | the player is walked there at `pace`, and the view aimed down the way ahead |
| `free` | the player walks there themselves; it counts as reached within `story.guide.reach` m |
| `cut` | a fade (`config.story.cut`) and the player is put there, as soon as the radio is quiet: arriving while a conversation still plays, the player walks on along the way meanwhile (and through the fade); reaching the next on foot first, there is no fade |
| `end` | (the last) once the radio is quiet, the scene is complete |

- **`talk`**: what is said here, the conversations it starts, each in full: `{ name, after?, edge?, lines, choices?, many? }` ([the radio](#the-radio)). `name` is unique in the scene (the radio, the answer's flag and the tests go by it; `sceneTalks` lists them all). With neither `after` nor `edge`, on arriving. `after`: once the player has been there that many seconds. `edge` (a free waypoint with bounds): once they have kept within `edgeWarn` m of the bounds for `edgeTime` s, farther than `edgeClear` m from the next waypoint. Each plays once; the timed and edge ones only while the radio is quiet and before the next waypoint is reached.
- **`wait`**: what happens arriving here while the radio still talks. Without it (queue), the waypoint's conversations go into the radio's queue, after what is playing, and the walk goes on. With it, the player is held here until the radio is quiet (an answer is taken as long as it takes); then its conversations start and the walk goes on.
- **`look`**: `[x, height above the ground, z]`: the view turns to it over the last `lookEase` m before the waypoint (less if the leg before is shorter), so it is right on it at the waypoint (where Play from here and the editor's Player view start), and turns back toward the way on over the last `lookEase` m of the leg after (or the whole of a shorter one), where the next waypoint's look, if any, turns in. Close waypoints each get their own look.
- **`bounds`** (free only): hold the player in this polygon until they reach the next waypoint. Arriving anywhere else, the bounds are the world's barrier again.
- **`hint`** (free only): show the way to the next waypoint (a beacon there and motes along the route) once the radio is quiet after the waypoint's first conversation.

**The route.** A leg follows the scene's `path` when both its waypoints are within `story.guide.snap` m of it (and the second is farther along); otherwise it is a straight line. A waypoint a little off the path is eased into: the leg leaves the path and rejoins it over `offPathBlend` m (at most half the leg), a gentle bend rather than a step across. `buildRoute` joins the legs into one polyline, each waypoint at its place along it.

**Playing from a waypoint** (`SceneStart { waypoint }`, the editor's "Play from here"): the player is put at that waypoint, and what the ones before it say does not play.

## The scene editor

Dev only: run `npm run dev` and open `/?edit` (the first scene) or `/?edit=<id>`. It runs in the game, over the real world (`src/editor/`), laid out like a design tool: rounded panels floating a little in from the edges of the view, in the game's warm colors. The title menu does not open and no scene plays until you press Play.

- **The view** is a map looking straight down, north (-Z) up (`config.editorMap`): drag to move it (any button), the wheel zooms toward the pointer, F (or the Fit button) fits the scene's waypoints and looks between the panels. There is no flying and no pointer capture. **Player view** (the eye on a waypoint's row, in its panel or the toolbar, or double-click it in the list) puts the camera where the player stands there, aimed as the scene would (`waypointView`), with a crosshair: drag to look around; [ and ] (or the arrows by its number) step to the waypoint before or after; **Aim here** sets the waypoint's look to the ground in the middle of the screen (or a far point, `aimFar`), the reset button drops it; Map or Esc goes back to the map where it was. Keys are still guarded against sticking for the game (`src/core/Input.ts`): they are heard before anything on the page can stop them; let go of when the page loses or gets focus or is hidden, or Cmd is released; every key and mouse event lets go of any modifier it says is up; and the key pressed last is let go of when its repeats stop with no keyup (`src/core/keyRepeat.ts`, `config.input.repeat`). There is no context menu.
- **The panels' heads.** Left: the scene list (with “+ New scene…”), undo and redo (Ctrl+Z, Ctrl+Shift+Z or Ctrl+Y). Right: whether the scene checks out against the world (click it for the problems), Save (Ctrl+S; it refuses a scene with problems, since a bad file would stop the game loading), Play (from the start).
- **The toolbar** (floating at the bottom). On the map: Waypoint (N), whose menu adds a waypoint by how the player reaches it (walked, free, a cut), then a click on the map where it goes; Fit (F); and with a waypoint selected, its Player view and Play from here. In Player view: Map, the waypoint before and after, Aim here, reset, Play from here. The editor's icons are line drawings in `src/editor/icons.ts` (`icon(name)`); buttons take one with `icon:`, and an empty label makes an icon-only button.
- **Adding a waypoint.** Pick from the Waypoint menu, then click the ground (a ghost pin shows where; Esc cancels). It goes in after the waypoint selected (else last), snapped onto the path within `editorMap.snap` (1.5 m; farther, it stays where it is put, and its legs still follow the path within `story.guide.snap`, 6 m). Dragging a waypoint snaps the same way. The waypoint before it takes the type picked, and the new one goes on as that one did (added last, it is the end).
- **In the view.** The route along the legs the player walks, each colored by its waypoint's type (walk green, free orange; a cut has no line), and a numbered pin for each waypoint (marked with a speech icon when it talks, an hourglass when it waits, a crosshair when it looks). Click a pin to select it; drag it to move it. A click on empty ground (on the map) selects nothing. The selected waypoint shows its look target (drag it) and its bounds (drag a corner, drag a midpoint to add one, Alt-click a corner to remove it). Delete or Backspace removes the selected waypoint.
- **The left sidebar.** Waypoints: in order, as layers (number, type icon, what it says, marks for wait, look (an eye), bounds and hint); on hover, Player view and Play from here in place of the marks; click to select, double-click for Player view, drag to reorder (the last is the end again). There is no separate list of conversations: they live in their waypoints.
- **The right sidebar** edits what is selected. A waypoint: Player view and Play from here at the top, its position (X, Z), how the player goes on (Then: Walk, Free, Cut; the last is the End), what happens if the radio is busy on arrival (Queue: its talk waits its turn and the player walks on; Wait: the player is held there until it is quiet, `wait`), what it says (Says: a card per conversation, with its name (unique; a taken name is refused), its lines (each with the speaker's name typed in), up to three answers (each with the name of who answers) with their replies, and whether the player may ask more than one (“More than one”, `many`), folded out to edit in place; + adds one, the bin deletes it; when: on arrival, after so many seconds, at the edge; the headphones play it here: Space goes on, 1 to 4 pick an answer, Space sends it, Esc stops), a look cue (+ adds one, with X, Z and height; the aim button opens Player view to aim it), and for a free waypoint its bounds and hint. Nothing selected: the scene (title, path, pace; the pace is spelled out beside it as a share of the player's own walk, since the dot in “1.6” is easy to miss). The panels carry no help text: buttons say what they do in their tooltips. The path to follow is, for now, only `trail_main` (`SCENE_PATHS` in `SceneEditor.ts`).
- **Play.** The scene plays in place as a trial: campaign progress and flags are not saved. Esc (letting go of the pointer) comes back to the editor where the camera was.

Save posts the file to the dev server (`POST /__scenes/save`, see [dev-tools.md](dev-tools.md)), which writes it without reloading the page. A new scene is listed after a reload; put its id in `ORDER`.

The editor's model is pure and tested (`src/editor/sceneEdit.ts`, `tests/sceneEditor.test.ts`): adding a waypoint by how it is reached, removing and reordering them so the scene stays well formed, retyping, names for new conversations, undo history, a new scene, the view at a waypoint.

## The radio

A `Conversation` is some lines, then optionally choices (`{ who, text, reply }`), each with a reply. It can have no lines and open with the choices (the player speaks first). Lines are `{ who, text }`, `who` being the name shown. Text in parentheses is a stage direction, set in italics.

- Each conversation plays once (`enqueue` again does nothing) and waits for the one before it, after `story.radio.gap` seconds of silence.
- Lines have natural spacing: `lineGap` s of silence before each line after the first, more after a leading "(a beat)" or "(a long beat)" (`beat`, `longBeat`), which the pause stands in for and which is not shown.
- Every line waits for **Space**, which works (and its hint shows) once the line has had its reading time (`readBase` + `readPerChar` per character, at most `readMax`).
- At choices, the answers show as a list by a thin rule, the radio beside it, the one picked on an accent tag (after the reply-selection screens in Firewatch, in our own colors). A number key picks an answer (`radio.highlight`; the first is picked to begin with), and Space sends it (`radio.chooseHighlighted`; not before `choiceDelay`, so a stray key does not answer); “1–4 Choose · Space Send reply” shows in the bottom-left corner. The answer goes out over the radio by itself (`talkBase` + `talkPerChar`), then the reply comes back. Usually the player must pick one. With `many`, the player asks one, then as many more as they like: after each reply the choices come back, less the ones asked, with “(Continue)” last (`done`) to go on; the conversation ends when it is taken or nothing is left to ask. A lone answer shows no number, and the corner then reads only “Space Send reply”. There is no time limit: a waypoint that waits holds the player until it is answered.
- The answer is saved as the flag `<scene>.<conversation>` (the index of the choice taken last).
- `radio.idle` is true when nothing shows or waits: fallback lines check it, so they never interrupt. `radio.activity` (idle, pause, receiving, choosing, sending) lights the radio icon in the subtitles.

## The radio icon

Next to the speaker's name in the subtitles (`src/ui/Subtitles.ts`) is a small handheld radio, drawn in inline SVG. Its light shows `radio.activity`, steady (it does not flash): green as a line comes in, amber while an answer waits, red while the player's answer goes out (in their color, with nothing more). There is no radio in the world or in hand.

## Guided walks

`Guide` (`src/story/guide.ts`) leads the player along the route. It keeps track of how far along they are (the nearest point of the route a little either side of the last, so a switchback is never skipped; it only goes forward), walks them toward the next waypoint at the scene's pace, slowing to stop where the walk may halt (the next waypoint that waits, or the end; a cut is walked through, fading on the move), and holds them still while a waypoint waits. The view looks down the route ahead (past its end, straight on), turned to the look cues.

It works through the context: `ctx.walk(guide)` sets `PlayerController.guide`, so the player really walks (physics, slopes, head-bob, footsteps) while their own moves are ignored; `ctx.look(point)` sets `CameraRig.viewGuide`, which the view settles on while the mouse can still look a little way off it (a soft limit, `config.story.view`) and drifts back when the mouse rests. A free waypoint hands both back. The tuning is `config.story.guide`.

## Hints

A scene shows the player where to go or look with `ctx.hint(h)` (null: none; a new hint replaces the last; switching scenes clears it). A `SceneHint` has:

- `kind`: `'walk'` (go there) or `'look'` (look there).
- `at`: the place (x, height above the ground, z).
- `route` (walk only): the way there, as x, z points ending at the place.

A walk shows a soft column of warm light at the place with a ring on the ground (`HintMarker`), breathing slowly, and motes drifting along the route toward it. It fades in over `fadeIn` s and out as the player arrives (from `near + fade` m to `near` m). With either kind, once the place has been out of view `pointer.delay` s, a chevron near the screen's edge (`HintPointer`, placed by `edgePointer`) points the way to turn; a place behind points to the side it is on. The pointer hides when the place comes into view, in a fade, and in the pause menu. The tuning is `config.story.hint`.

## What a scene can do

Through `SceneContext`: read the player, the ground, paths and markers; queue radio conversations; `setBounds(polygon | null)` (null: the barrier; walls move, and the terrain collider is kept when the new bounds fit inside it); `walk`, `look` and `place` the player (`place(x, z, toward?)` faces them toward a point); `cut(atDark)` (a fade with something done while dark); `hint` (where to go or look); flags; `complete`.

## Adding a scene

1. Place what the world needs (paths, props, markers) in `scripts/build-world.ts` and regenerate. Points and bounds that only the scene uses are in its waypoints.
2. Make the scene in the editor (the scene list's “+ New scene…”, then Save), or write `src/data/scenes/<id>.json` by hand.
3. Test that it fits the world, as the Trail's tests do. Something the file format cannot say is a new waypoint field in `sceneFile.ts` and `sceneScript.ts` (with the validator, the editor's controls in `src/editor/PanelViews.ts`, and tests), not code in a scene.
4. Play it from the editor, or with `?scene=<id>`. Put its id in `ORDER` in `src/story/scenes/index.ts` where it falls in the campaign (a file not there comes after the rest).

## The Trail (`trail`, mission)

**The lot.** Dani starts in the trailhead lot (waypoint 1, free), held inside it (its bounds: inside the curbs, not up the drive, with a short tongue onto the trail at its far end). Hank's intro comes in after 2.5 s ("It's boots from here"). Hank's lot lines, each once, only while the radio is quiet: still in the lot after 15 s ("We don't have all day"), and close to the lot's edge for 4 s, away from the trail ("Trail's the other way"). Once the intro is done, a hint shows the way: motes drift from the middle of the lot onto the trail, to a beacon at waypoint 2, 6 m along it; if the player is facing away, the edge pointer turns them round. Reaching it (within 3 m), the bounds go back to the barrier, the hint goes, and the hike begins.

**The hike.** Dani is walked along `trail_main` at the scene's pace (2.4 m/s, the player's own walk), from waypoint to waypoint. The conversations start at waypoints, in order, a back-and-forth exchange all at one waypoint (queued one after another). A waypoint that waits holds the walk there only while the radio still talks; the two cuts (the script's transitions) fade as soon as it is quiet, the walk going on meanwhile:

| Metres | What | Where |
| --- | --- | --- |
| 18 | the opening exchange: `cameras` ("I sure am glad you started today"; one answer), `pack` ("How's the pack?"; one answer), `packMore` (ask about the fan or what else, then more or Continue), `goodTime` | out of the lot |
| 92 | cut, once the exchange is over (walking on until it is) | |
| (165) | the trail bench, by the lake | `TRAIL_BENCH` in build-world |
| 690 | (after the cut) | near the top, just before the lake opens up below |
| 697 | `lake` ("Do you see the lake yet?"; ask one of three, then more or Continue), looking at the lake; waits at 709 | where the lake comes into view |
| 717 | `town` (Dani: "I can see the town from up here"; waits first), looking at the town | |
| 750 | `job` ("Why'd you take this job?"; one of three) | the last switchbacks |
| 760 | cut, once the radio is quiet, the view on the tower | |
| 785 | end: `top` (Dani: "I'm at the top"), looking at the tower | the final rise under the tower |

At the end the walk stops, and once the radio is quiet the mission is complete: the view and the walk are handed back and the radio put away (the music cue waits for audio). It is all in `src/data/scenes/trail.json`.

Tests (`tests/story.test.ts`) play the mission over the real world and check that every waypoint after the lot is on the trail, in order, and every leg follows it; that a cut fades only once the radio is quiet; that the file is valid against the world; that the end is within 30 m of the tower and looks at it; that the lake comes into a clear line of sight on the way from where Hank asks about it, and is looked at there; that the town (a few metres over the ground in its middle) is in a clear line over the ground where Dani sees it, and the look lands in the town's square; and that the lot's bounds hold the start and the way onto the trail but not the drive.

## Not built yet

Trigger volumes, a sequencer for scripted moments, a free cinematic camera, actors, a world clock and audio (see [roadmap.md](roadmap.md)). Waypoints, the guided walk and the view cover what the Trail needs. A scene cannot move the fire engine yet.
