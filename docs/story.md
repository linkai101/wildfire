# Story: scenes, missions and the radio

_For agents. How scenes run, how progress is kept, and the scenes built so far._

Scenes are built out of order. Each one runs on its own from its own first waypoint, and the menus' Chapters jump to any of them. Progress only decides where play starts and what the menu marks as done.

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
| `src/story/SceneDirector.ts` | glue: builds the real context, steps the scene, reads the radio keys, leads the player and aims the view, fades for cuts and scene switches, passes on what the player does (`interact`, `finder:reading`), saves progress, runs one scene on into the next |
| `src/lookout/bearings.ts`, `src/lookout/FireFinder.ts`, `src/ui/FinderReadout.ts` | the fire finder: bearings maths (pure), the instrument (its view and keys), the azimuth on screen |
| `src/ui/Subtitles.ts`, `src/ui/TitleCard.ts` | the radio on screen (and what is said in person), and the scene title at its start (its chapter above: `chapterNumbers`, `chapterLabel` in `campaign.ts`) |
| `src/story/pages.ts`, `src/ui/PageScreen.ts` | pages: words on a field of color, the world out of sight (a prologue); the reader (pure) and the screen |
| `src/story/Actors.ts`, `src/world/props/person.ts` | people stood in the world for scenes (Hank), talked to with E; the low-poly placeholder figure |
| `src/editor/` | the scene editor (dev only): `SceneEditor` (the layout, toolbar, camera, saving, play, adding and dragging), `PanelViews` (the sidebars), `SceneOverlay` (what it draws in the world), `sceneEdit` (its model, pure) |

Scene logic goes through `SceneContext` only, so it runs without Three.js: `tests/story.test.ts` plays the Trail's file over the real world's paths with a fake context.

## Which scene plays

On load (not in shot mode or the editor) the main menu opens over the world and no scene plays ([gameplay.md](gameplay.md)). Its Continue plays, in order: `?scene=<id>` (`?scene=free`: no Continue), then the save's current scene, then the first scene not done; with none, it does not show (it reads Begin while nothing has been played). Picking a scene (Continue, or a chapter, or Free roam) in either menu switches in place, with no reload (`SceneDirector.switchTo`): the screen fades out, the scene being played stops (radio, guided walk and view), the game goes back to a clean state (`Game` passes `reset`: out of the engine, the hose stowed, the bounds the barrier), the new scene begins (pages still on screen go at once, in the dark), and the screen fades in. Free roam leaves the player where they are; from the main menu it starts where the menu's view stands, on the lake's old dock, with the engine nearby (`config.menu.freeRoamEngine`, `engine_lake`). The pause menu's Main menu stops the scene at once (`stopNow`) and puts the world back as the game opens (the default time of day, no fire, the player at the start). `config.story.unlockAll` (on while in development) lists every scene; off, the menu lists only those done and the current one.

A scene begins with the player at its first waypoint, facing along the way on (or its look), and the world as the scene has it there ([the world](#the-world-time-of-day-fire-engine)); the save marks it current. When it calls `ctx.complete()` it is marked done, the next scene not done becomes current and the radio stops. Then what follows is what its end says: the end waypoint's **`next`**, `{ scene, transition }` (`followOn`, pure and tested; not in the editor's trial play). With no `next`, play goes on in free roam until a scene is picked. Free roam shows the minimap at the bottom left (M hides it); scenes and the menus never do ([dev-tools.md](dev-tools.md)).

| `next.transition` | The scene it names |
| --- | --- |
| `here` | goes on at once from where the player stands (`SceneStart { here: true }`: not moved, no fade, its title card shows; its `setup.blend`, if any, blends the time of day in). If the player is farther than `config.story.chainReach` m from that scene's first waypoint, it goes as `fade`. The Trail's climb runs on into First Smoke this way. |
| `fade` | a fade out, a clean state, the scene put as it begins (the world, the player at its first waypoint), a fade in, its title card (`switchTo`): a later hour, another place |

`ORDER` only orders the menu and the save's next scene; what follows an end is up to the end.

**The title card** (`src/ui/TitleCard.ts`, `config.story.titleCard`): the scene's chapter small above (“Chapter One”: the missions are numbered in campaign order, other scenes such as the Prologue are not), a short rule, the title; it rises a little and its letters close up as it fades in. While a title card shows, the radio holds quiet (`radio.hold`, for the card's delay, fade in and hold) and comes in as it fades.

**A moment to take it in** (`config.story.grace`): as a title card begins, the player is held still for `still` s (counted from when the card would begin, after anything it waits for): no walking, no looking about (`CameraRig.lookHeld`), no E, and the scene's waypoints wait too (`SceneDirector.still`; nothing is guided meanwhile). A scene started from a later waypoint (the editor) shows no title and is not held.

**The walk hint** (`src/story/freeWatch.ts`, `src/ui/FreeHint.ts`, `config.story.freeHint`): a quiet line at the bottom, the lowest of the control hints ([the hint dock](gameplay.md#on-screen-hints)), the walk keys and the mouse ("Walk", "Look"), each time the player is let go to go about on their own after being held at least `after` s: the start of a scene, a guided walk or a wait (`player.guide` set), pages, or a fade (a switch of scene, free roam). A view held softly on something does not count (they can walk, and look off it). It comes `delay` s after, and goes after `hold` s or once they have walked `walked` s; held again, it goes at once. Paused, driving or at an instrument, it neither shows nor counts.

Marker and path ids must be unique across the whole world (tested), since scenes name them.

## Scene files

A scene is a JSON file in `src/data/scenes/` (every file there is loaded; `ORDER` in `src/story/scenes/index.ts` gives the campaign order), and made in the scene editor ([below](#the-scene-editor)) or by hand. It is checked as it loads (`validateScene`; the tests also check it against the world's paths) and saved through `formatScene`, so diffs stay small (a test checks every file is formatted).

- **`id`, `title`, `kind`** (not edited in the editor for now): `mission` (in the story, numbered as a chapter), `scene` (in the story, not numbered: the Prologue) or `extra` (outside the story: [extras](#extras)).
- **`path`** (optional): a level path the legs follow, and **`pace`**: the guided walking pace, 0.5 to 5 m/s (`config.story.guide.minPace`, `maxPace`; the player's own walk is 2.4, a sprint 4.8).
- **`setup`** (optional): the world as the scene begins ([below](#the-world-time-of-day-fire-engine)).
- **`waypoints`**: the player goes through them in order, starting at the first. The last is the end, and only the last.

**A waypoint** is `{ at: [x, z], up?, type, pages?, talk?, wait?, look?, set?, bounds?, hint?, goal?, near? }`. Its `type` says how the player goes on to the next:

| Type | Going on |
| --- | --- |
| `walk` | the player is walked there at `pace`, and the view aimed down the way ahead |
| `free` | the player walks there themselves; it counts as reached within `story.guide.reach` m (or its `near`), and within `reachHeight` m of its floor; then, if it has a `goal`, once that is met ([below](#goals)) |
| `cut` | a fade (`config.story.cut`) and the player is put there, as soon as the radio is quiet: arriving while a conversation still plays, the player walks on along the way meanwhile (and through the fade); reaching the next on foot first, there is no fade |
| `end` | (the last) once the radio is quiet, the scene is complete |

- **`up`**: the floor's height above the ground there, in metres (the tower's deck and cab are 14 m up). The player is put on it, reaching it counts only up there, and hints and the editor's player view stand on it.
- **`pages`**: pages shown on arriving, before anything else ([pages](#pages)); the player is held until they are read, then the waypoint's conversations start.
- **`talk`**: what is said here, the conversations it starts, each in full: `{ name, after?, edge?, miss?, inPerson?, lines, choices?, many? }` ([the radio](#the-radio)). `inPerson`: said face to face, not over the radio (no radio icon on screen; the keys read “Reply”). `name` is unique in the scene (the radio, the answer's flag and the tests go by it; `sceneTalks` lists them all). With neither `after` nor `edge`, on arriving. `after`: once the player has been there that many seconds. `edge` (a free waypoint with bounds): once they have kept within `edgeWarn` m of the bounds for `edgeTime` s, farther than `edgeClear` m from the next waypoint. `miss` (a waypoint with a sight goal): said each time a reading misses, not on arriving (each time under the id `<name>~<n>`, so it can play again). Each other one plays once; the timed and edge ones only while the radio is quiet and before the next waypoint is reached. `{reading}` in a line is the last reading on target ("325°").
- **`wait`**: what happens arriving here while the radio still talks. Without it (queue), the waypoint's conversations go into the radio's queue, after what is playing, and the walk goes on. With it, the player is held here until the radio is quiet (an answer is taken as long as it takes); then its conversations start and the walk goes on.
- **`stay`** (walk only): the player is held here, the view as here, until the radio is quiet after this waypoint's own conversations (a talk face to face), then walked on. A walk before it stops here. In the editor: “Stays while it talks”.
- **`look`**: `[x, height above the ground, z]`: the view turns to it over the last `lookEase` m before the waypoint (less if the leg before is shorter), so it is right on it at the waypoint (where Play from here and the editor's Player view start), and turns back toward the way on over the last `lookEase` m of the leg after (or the whole of a shorter one), where the next waypoint's look, if any, turns in. Close waypoints each get their own look. A free waypoint the player is put at (the start, or a cut) turns the view to its look and holds it there (softly, as on a walk) for at least `story.view.holdMin` s, until its first conversation is over or on its last line, or the player walks `holdRelease` m away; walked into on foot, its look only aims Play from here and the editor's Player view.
- **`next`** (the end only): the scene that follows and how (`here` or `fade`; [above](#which-scene-plays)).
- **`set`**: change the world on arriving here ([below](#the-world-time-of-day-fire-engine)).
- **`bounds`** (free only): hold the player in this polygon until they reach the next waypoint. Arriving anywhere else, the bounds are the world's barrier again.
- **`hint`** (free only): show the way (a beacon there and motes along the route, or a spot on a raised floor), or what the goal is about, once the waypoint's first conversation has started and the radio is quiet or on its last line ([hints](#hints)).
- **`goal`** (free only) and **`near`** (free only, more than 0 m: how close counts as reached; not with a goal).

### Goals

A free waypoint with a `goal` goes on when it is met, wherever the player is (inside the bounds). Its nudges (talks `after` some seconds, or at the edge) still on the radio are cut short then (`RadioQueue.cut`): Hank calling “In here, rookie” stops as he is talked to, and what he says next starts at once.

| Goal | Met when |
| --- | --- |
| `{ use: trigger }` | the player uses that interaction (E on its prompt), e.g. `tower_climb`, `tower_firefinder`; or an engine part (`engine:drive`, getting in at the driver's door; `engine:reel`, the hose off the reel or back on; `engine:intake`, drafting started or stopped), or a person (`actor:<id>`, “Talk to Hank”) |
| `{ look: [x, h, z] }` | once the asking is over (the radio quiet, or its last line up), the view keeps on the point for `story.goal.lookHold` s: within `lookWithin`° of it across and `lookPitch`° up or down, so a column of smoke counts anywhere along it |
| `{ sight: [x, z], within? }` | a fire finder reading falls within `within`° (else `story.finder.within`) of the bearing from the finder to the point; a reading off it plays the waypoint's `miss` talk |
| `{ wait: s }` | the radio is quiet and the player has been at the waypoint that many seconds |
| `{ drive: [x, z], within? }` | the player is at the wheel and the engine stands within `within` m (else `story.goal.driveWithin`) of the point; its hint is a beacon there |
| `{ out: area }` | that fire area of the scene's fire is out (or gone); its hint is a look at it |

### The world: time of day, fire, engine

The scene's `setup` and a waypoint's `set` are a `WorldState`: `{ preset?, blend?, fire?, engine?, lock?, actors? }`.

- `preset`: the art preset (time of day: `goldenHour`, `dusk`, `night`…), with `blend` s to blend into it (0, or none: at once; a blend needs a preset).
- `fire`: a fire scene from `src/data/fire-scenes.json`, or `null` for no fire.
- `engine`: a vehicle spot to park the fire engine at, or `null` to take it away.
- `lock`: interactions that cannot be used (their trigger ids, an engine part, or a person: `actor:hank`, whose “Talk to Hank” then does not show); `[]` frees them. A lock ends with the scene.
- `actors`: people and where they stand, `{ hank: "hank_bay" }`: an `actorSpawn` marker, or `null` (not about). In a `set`, people left out stay where they are. They are moved at once: move them in a cut, or out of sight. Everyone goes away between scenes (`reset`).

The world at a waypoint is `setup` with every `set` before it laid over it in order (`worldBefore`), so starting or playing from any waypoint puts the world as it would be there, at once. What a scene does not say is left alone (null when it starts, from the scene before). `?preset=`, `?fire=` and `?engine=` win over a scene's setup (for shots and testing). The editor sets them in the waypoint's “Changes the world” section and the scene's “The world”.

**The route.** A leg follows the scene's `path` when both its waypoints are within `story.guide.snap` m of it (and the second is farther along); otherwise it is a straight line. A waypoint a little off the path is eased into: the leg leaves the path and rejoins it over `offPathBlend` m (at most half the leg), a gentle bend rather than a step across. `buildRoute` joins the legs into one polyline, each waypoint at its place along it.

**Playing from a waypoint** (`SceneStart { waypoint }`, the editor's "Play from here"): the player is put at that waypoint, and what the ones before it say does not play.

## The scene editor

Dev only: run `npm run dev` and open `/?edit` (the first scene) or `/?edit=<id>`. It runs in the game, over the real world (`src/editor/`), laid out like a design tool: rounded panels floating a little in from the edges of the view, in the game's warm colors. The main menu does not open and no scene plays until you press Play.

- **The view** is a map looking straight down, north (-Z) up (`config.editorMap`): drag to move it (any button), the wheel zooms toward the pointer, F (or the Fit button) fits the scene's waypoints and looks between the panels. There is no flying and no pointer capture. **Player view** (the eye on a waypoint's row, in its panel or the toolbar, or double-click it in the list) puts the camera where the player stands there, aimed as the scene would (`waypointView`), with a crosshair: drag to look around; [ and ] (or the arrows by its number) step to the waypoint before or after; **Aim here** sets the waypoint's look to the ground in the middle of the screen (or a far point, `aimFar`), the reset button drops it; Map or Esc goes back to the map where it was. Keys are still guarded against sticking for the game (`src/core/Input.ts`): they are heard before anything on the page can stop them; let go of when the page loses or gets focus or is hidden, or Cmd is released; every key and mouse event lets go of any modifier it says is up; and the key pressed last is let go of when its repeats stop with no keyup (`src/core/keyRepeat.ts`, `config.input.repeat`). There is no context menu.
- **The panels' heads.** Left: the scene list (with “+ New scene…”), undo and redo (Ctrl+Z, Ctrl+Shift+Z or Ctrl+Y). Right: whether the scene checks out against the world (click it for the problems), Save (Ctrl+S; it refuses a scene with problems, since a bad file would stop the game loading), Play (from the start).
- **The toolbar** (floating at the bottom). On the map: Waypoint (N), whose menu adds a waypoint by how the player reaches it (walked, free, a cut), then a click on the map where it goes; Fit (F); and with a waypoint selected, its Player view and Play from here. In Player view: Map, the waypoint before and after, Aim here, reset, Play from here. The editor's icons are line drawings in `src/editor/icons.ts` (`icon(name)`); buttons take one with `icon:`, and an empty label makes an icon-only button.
- **Adding a waypoint.** Pick from the Waypoint menu, then click the ground (a ghost pin shows where; Esc cancels). It goes in after the waypoint selected (else last), snapped onto the path within `editorMap.snap` (1.5 m; farther, it stays where it is put, and its legs still follow the path within `story.guide.snap`, 6 m). Dragging a waypoint snaps the same way. The waypoint before it takes the type picked, and the new one goes on as that one did (added last, it is the end).
- **In the view.** The route along the legs the player walks, each colored by its waypoint's type (walk green, free orange; a cut has no line), and a numbered pin for each waypoint (marked with a speech icon when it talks, an hourglass when it waits, a crosshair when it looks). Click a pin to select it; drag it to move it. A click on empty ground (on the map) selects nothing. The selected waypoint shows its look target (drag it) and its bounds (drag a corner, drag a midpoint to add one, Alt-click a corner to remove it). Delete or Backspace removes the selected waypoint.
- **The left sidebar.** Waypoints: in order, as layers (number, type icon, what it says, marks for wait, look (an eye), bounds and hint); on hover, Player view and Play from here in place of the marks; click to select, double-click for Player view, drag to reorder (the last is the end again). There is no separate list of conversations: they live in their waypoints.
- **The right sidebar** edits what is selected. A waypoint: Player view and Play from here at the top, its position (X, Z), how the player goes on (Then: Walk, Free, Cut; the last is the End), what happens if the radio is busy on arrival (Queue: its talk waits its turn and the player walks on; Wait: the player is held there until it is quiet, `wait`), what it says (Says: a card per conversation, with its name (unique; a taken name is refused), its lines (each with the speaker's name typed in), up to three answers (each with the name of who answers) with their replies, and whether the player may ask more than one (“More than one”, `many`), folded out to edit in place; + adds one, the bin deletes it; when: on arrival, after so many seconds, at the edge; the headphones play it here: Space goes on, the up and down arrows pick an answer, Space sends it, Esc stops), a look cue (+ adds one, with X, Z and height; the aim button opens Player view to aim it), its floor (Up, m), what it changes in the world (“Changes the world”: time and blend, fire, engine, locked interactions, each with a Change box), for a free waypoint its bounds, hint and goal (“Goes on when”: reached, used, looked at, sighted, waited), and for the end what follows (“Then”: a scene, or free roam, and how: straight on or after a fade; it stays with the end as waypoints are added, moved or removed); a conversation can be “On a missed reading”. Nothing selected: the scene (title, path, pace, and “The world” it begins with; the pace is spelled out beside it as a share of the player's own walk, since the dot in “1.6” is easy to miss). The panels carry no help text: buttons say what they do in their tooltips. The path to follow is, for now, only `trail_main` (`SCENE_PATHS` in `SceneEditor.ts`).
- **Play.** The scene plays in place as a trial: campaign progress and flags are not saved. Esc (letting go of the pointer) comes back to the editor where the camera was.

Save posts the file to the dev server (`POST /__scenes/save`, see [dev-tools.md](dev-tools.md)), which writes it without reloading the page. A new scene is listed after a reload; put its id in `ORDER`.

The editor's model is pure and tested (`src/editor/sceneEdit.ts`, `tests/sceneEditor.test.ts`): adding a waypoint by how it is reached, removing and reordering them so the scene stays well formed, retyping, names for new conversations, undo history, a new scene, the view at a waypoint.

## The radio

A `Conversation` is some lines, then optionally choices (`{ who, text, reply }`), each with a reply. It can have no lines and open with the choices (the player speaks first). Lines are `{ who, text }`, `who` being the name shown. Text in parentheses is a stage direction, set in italics.

- Each conversation plays once (`enqueue` again does nothing) and waits for the one before it, after `story.radio.gap` seconds of silence.
- Lines have natural spacing: `lineGap` s of silence before each line after the first. A line can wait longer first: its `pause` (s, 0 or more) is added before it (before the first line too), the beat a stage direction would ask for. It is set per line in the scene file (`{"who": "dani", "text": "Hey… I think I see something.", "pause": 2.2}`) and in the editor (the Pause field beside the speaker, above the line's text). Stage directions are not written into a line: the validator rejects a text starting "(a beat)" or "(a long beat)".
- Every line waits for **Space**, which works (and its hint shows) once the line has had its reading time (`readBase` + `readPerChar` per character, at most `readMax`).
- At choices, the answers show as a list by a thin rule, the radio beside it, the one picked on an accent tag (after the reply-selection screens in Firewatch, in our own colors). The up and down arrows move the pick (`radio.step`, round past either end; the first is picked to begin with), and Space sends it (`radio.chooseHighlighted`; not before `choiceDelay`, so a stray key does not answer); “↑ ↓ Choose · Space Send reply” shows at the bottom centre, at the top of the control hints ([the hint dock](gameplay.md#on-screen-hints)). The arrows also walk: while answers show (on the radio or a page), the director mutes them for walking (`Input.mute`), so picking does not move the player. The answer goes out over the radio by itself (`talkBase` + `talkPerChar`), then the reply comes back. Usually the player must pick one. With `many`, the player asks one, then as many more as they like: after each reply the choices come back, less the ones asked, with “(Continue)” last (`done`) to go on; the conversation ends when it is taken or nothing is left to ask. With a lone answer the keys read only “Space Send reply”. There is no time limit: a waypoint that waits holds the player until it is answered.
- The answer is saved as the flag `<scene>.<conversation>` (the index of the choice taken last).
- `radio.lastLine` is true while the last line to be said shows with nothing after it (no lines, choices or conversations), waiting only for Space: a scene's hint shows then, and a look goal counts ("Look northwest" is done as it is read, not after Space).
- `radio.idle` is true when nothing shows or waits: fallback lines check it, so they never interrupt. `radio.activity` (idle, pause, receiving, choosing, sending) lights the radio icon in the subtitles.

## Pages

A waypoint's `pages` are words alone on a field of color, the world hidden behind them (`src/story/pages.ts`, `src/ui/PageScreen.ts`, tuning in `config.story.pages`): the prologue. Each page is `{ text, color?, choices?, name? }`. A blank line in `text` starts a new paragraph, `*words*` are set in italics.

- Each page's words fade in; **Space** goes on once it has had its reading time (`readBase` + `readPerChar` per character, at most `readMax`). The keys (Space Continue; ↑ ↓ Choose, Space Answer) show at the bottom centre, where the control hints are everywhere else (`config.ui.dock.bottom`).
- `color` (`#rrggbb`) changes the field, easing over `colorFade` s, and carries on to the pages after it; with none yet, the screen's own (`pages.color`).
- `choices` (one to three, `{ text, then?, fill? }`): the answers in a list under the words, as at the radio's choices (the up and down arrows pick, Space answers, not before `choiceDelay`). The words are always centered in the screen; the answers hang below them, taking no room, so a page with answers sits where one without does. An answer's `then` pages are read next, on the same color. An answer with `fill` types those words into the page's sentence in place of its trailing “…” (“You were studying…” becomes “You were studying nursing.”, `typePerChar` s a letter; a fill opening on “…” keeps the sentence's own: “You were studying… still undecided.”), the page staying up (no fade) and read again before them. A page with choices has a `name`, unique among the scene's conversations and pages: the answer is kept as the flag `<scene>.<name>`.
- While pages show, the player is held, nothing else is said, the subtitles, hints and pointer hide, and a scene opening on pages shows no title card (the pages are the title). As the last page goes, the screen holds (`outHold` s) and then fades out (`out` s) onto the world as the scene has it; a scene that runs on from pages holds back its title card and the radio until it has cleared.

## People

`config.story.actors` lists the people scenes can stand in the world (only Hank so far): a low-poly placeholder figure in a station uniform (`buildPerson`), with a body the player cannot walk through. A scene's world state puts them at `actorSpawn` markers ([above](#the-world-time-of-day-fire-engine)); within `face` m they turn to face the player. E on one (a sphere `reach` m round the chest) uses `actor:<id>` (its prompt from config), which a `use` goal waits for. They do not walk or animate yet ([roadmap](roadmap.md)).

## The radio icon

Next to the speaker's name in the subtitles (`src/ui/Subtitles.ts`) is a small handheld radio, drawn in inline SVG. Its light shows `radio.activity`, steady (it does not flash): green as a line comes in, amber while an answer waits, red while the player's answer goes out (in their color, with nothing more). There is no radio in the world or in hand. A conversation said in person (`inPerson`) shows no icon.

## Guided walks

`Guide` (`src/story/guide.ts`) leads the player along the route. It keeps track of how far along they are (the nearest point of the route a little either side of the last, so a switchback is never skipped, and never past where the walk must stop, so a route that turns back on itself indoors is not taken as walked; it only goes forward), walks them toward the next waypoint at the scene's pace, slowing to stop where the walk may halt (the next waypoint that waits, or the end; a cut is walked through, fading on the move), and holds them still while a waypoint waits. The view looks down the route ahead (past its end, straight on), turned to the look cues.

It works through the context: `ctx.walk(guide)` sets `PlayerController.guide`, so the player really walks (physics, slopes, head-bob, footsteps) while their own moves are ignored; `ctx.look(point)` sets `CameraRig.viewGuide`, which the view settles on while the mouse can still look a little way off it (a soft limit, `config.story.view`) and drifts back when the mouse rests. A free waypoint hands both back. The tuning is `config.story.guide`.

## Hints

A scene shows the player where to go or look with `ctx.hint(h)` (null: none; a new hint replaces the last; switching scenes clears it). A `SceneHint` has:

- `kind`: `'walk'` (go there), `'look'` (look there) or `'spot'` (this, close by: indoors or on a deck).
- `at`: the place (x, height above the ground, z).
- `route` (walk only): the way there, as x, z points ending at the place; `routeUp`, the floor it is on.

A walk shows a soft column of warm light at the place with a ring on the ground (`HintMarker`), breathing slowly, and motes drifting along the route toward it. It fades in over `fadeIn` s and out as the player arrives (from `near + fade` m to `near` m). With either kind, once the place has been out of view `pointer.delay` s, a chevron near the screen's edge (`HintPointer`, placed by `edgePointer`) points the way to turn; a place behind points to the side it is on. The pointer hides when the place comes into view, in a fade, and in the menus. A spot is a small soft glow with a few motes circling it (`hint.spot`), fading out as the eye comes within `near + fade` m (and the pointer with it), for a door or the fire finder: a beacon would stand through the roof. The tuning is `config.story.hint`.

What a free waypoint shows (`ScriptRun.hintAt`): for a use goal, the trigger (a beacon with motes from the waypoint when it is near the ground, like the foot of the stairs; a spot when it is up on a floor); for a look goal, a look at the point; for a sight goal, a look `story.finder.hintUp` m over the place (its foot is behind the ridge); with no goal, the next waypoint (a spot on a raised floor, else a beacon and motes).

## What a scene can do

Through `SceneContext`: read the player (where, eye, facing, whether they are using an instrument or at the wheel), the engine's place, a fire area (where, whether it burns), the ground, paths, markers and triggers; queue radio conversations; show pages; `setBounds(polygon | null)` (null: the barrier; walls move, and the terrain collider is kept when the new bounds fit inside it); `walk`, `look` and `place` the player (`place(x, z, toward?, up?)` faces them toward a point, on a floor `up` m high); `setWorld` (time of day, fire, engine, locks); `cut(atDark)` (a fade with something done while dark); `hint` (where to go or look); flags; `complete`. What the player does comes to the run through `onEvent` (`use` of a trigger, a fire finder `reading`).

## Adding a scene

1. Place what the world needs (paths, props, markers) in `scripts/build-world.ts` and regenerate. Points and bounds that only the scene uses are in its waypoints.
2. Make the scene in the editor (the scene list's “+ New scene…”, then Save), or write `src/data/scenes/<id>.json` by hand.
3. Test that it fits the world, as the Trail's tests do. Something the file format cannot say is a new waypoint field in `sceneFile.ts` and `sceneScript.ts` (with the validator, the editor's controls in `src/editor/PanelViews.ts`, and tests), not code in a scene.
4. Play it from the editor, or with `?scene=<id>`. Put its id in `ORDER` in `src/story/scenes/index.ts` where it falls in the campaign (a file not there comes after the rest).

## Prologue (`prologue`, scene)

Who Dani is, told on pages before the first morning (`src/data/scenes/prologue.json`), in the second person, a line at a time on one field of dull gold, the color of dry grass: twenty, at a state college five hundred miles from home, the Sunday calls at seven, the Tuesday call about the kitchen fire that killed her mom, the insurance that had lapsed in January when the company quit the town (she never mentioned it), withdrawing in May, and the flyer on the post office corkboard; "Nobody else was hiring." Four pages ask something (what Dani was studying, what mom talked about, the weeks after, and the flyer's "Call the number."); the first three type the answer into their sentence (`fill`), then give it a page of its own; they are kept as flags (`prologue.major`, `prologue.sunday`, `prologue.after`, `prologue.flyer`). It ends on "Today is your first day." Not yet: the low wind under it (sound is off), the last page bleeding out to white, and an answer coming back in the final beat. There are no cuts to the world yet.

It is one waypoint, the end, on the sidewalk outside the station's open bays, its look on Hank; its world is Orientation's (`setup`: morning, the engine in its bay, Hank in the empty bay), so the last page fades onto the morning it begins, and Orientation goes on straight from there (`next: here`).

## Orientation (`orientation`, mission)

The same morning at the fire station (`src/data/scenes/orientation.json`). Hank, the captain, in person all through (no radio). There are no drills: it is two people talking in the empty bay and its doorway, and it ends cut off. The engine stays in its bay. Once Dani talks to Hank, she is led (walked at a slow 1.4 m/s, the view on what matters) to the end.

| # | Where | Goes on when |
| --- | --- | --- |
| 0 | the sidewalk, looking into the bays (free); Hank calls out after 2.5 s (“Dani, right? Come on in.”), again after 25 s (“In here, rookie.”) | Talk to Hank (`actor:hank`): what he is calling out stops, and he is locked (no more “Talk to Hank”) |
| 1 | inside the doorway (walk), the view on Hank | walked on |
| 2 | in front of Hank (walk, `stay`). `welcome`: the captain, he knows who Dani is, was on shift that night, is sorry; three answers. `town` (as many as the player likes): twenty-two cut to six, gone home in October; the whole department; the insurers gone in January; why there is still a season (“Come take a look.”) | both over: walked out |
| 3 | in the open door (walk, `stay`), the view out at the hills to the south-southwest; Hank moved to `hank_door`, a step behind Dani's shoulder, out of sight. `dry` (as many as the player likes): gold in December, no real rain since last May, more than 200 days, seventy degrees. `drills`: “this year I don't have two weeks, so today what I want you to do is—” | both over: a step back |
| 4 | the end, turned to Hank at the door. `cameras`: his phone, the county, every fire camera on the ridges down, no tech for days, the old lookout above the lake; three answers. `pack`: grab your pack, he will drive Dani to the trailhead, they will finish when the cameras are back | the end: the Trail, after a fade |

The town is flat: “that hill” is the far ridges out the door for now.

Tests (`tests/story.test.ts`, "the Prologue and Orientation") check the campaign order and that each runs on into the next; that the prologue reads through with every answer kept and typed in; that Hank's spot is in the empty bay (clear of the engine); that the only goal is to talk to Hank, with no fire and the engine left in its bay; that talking to him cuts his call short, locks him, walks Dani up to him and holds her there while he talks, the view on him; that his door spot is out of sight while Dani looks at the hills, and the call turns her to it; that every line is said in person; and a full playthrough of Orientation, the call coming after he is cut off.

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
| 785 | free: `top` (Dani: "I'm at the top"; Hank: "What are ya waiting for? Climb up!"), looking at the tower; held on the summit (an octagon 30 m round the tower; `offSummit` at its edge), a beacon at the foot of the stairs with motes leading there; `topIdle` after 20 s ("You can admire the tower from inside it") | the final rise under the tower |
| | end, after the climb (E at the stairs: `tower_climb`); goes on to First Smoke straight on (`next`) | the stair head, on the deck |

At the summit the walk and the view are handed back; climbing the tower ends the mission, and First Smoke goes on from the stair head (the music cue waits for audio). It is all in `src/data/scenes/trail.json`.

Tests (`tests/story.test.ts`) play the mission over the real world and check that every waypoint after the lot is on the trail, in order, and every leg follows it; that a cut fades only once the radio is quiet; that the file is valid against the world; that the end is within 30 m of the tower and looks at it; that the lake comes into a clear line of sight on the way from where Hank asks about it, and is looked at there; that the town (a few metres over the ground in its middle) is in a clear line over the ground where Dani sees it, and the look lands in the town's square; and that the lot's bounds hold the start and the way onto the trail but not the drive.

## First Smoke (`first-smoke`, mission)

The evening of the hike, the player free throughout. It follows the Trail straight on (the Trail's end: `next: { scene: "first-smoke", transition: "here" }`): climbing the tower ends the Trail at the stair head, where First Smoke begins, its title over the catwalk. Golden hour, the way down and the fire finder locked (`setup`). It is all in `src/data/scenes/first-smoke.json`.

| # | Where | What happens | Goes on |
| --- | --- | --- | --- |
| 0 | the stair head, on the deck (`up` 14) | `home` (how's it look; three answers), `door` ("Door's round the corner"); a spot just inside the door | within 1.2 m |
| 1 | inside the door | `cab` (Dani: "It's a mess in here."; Hank: the last lookout left in a hurry), `settle` ("Make yourself comfortable") | 25 s, the radio quiet |
| 2 | | cut | |
| 3 | by the kitchen, looking out the south windows | dusk, the fire `smoke-report` (behind the big hill to the northwest); Dani sees it first: `notice` ("Huh." / "Hey… I think I see something."), a look hint over the smoke (the pointer turns the player round); `noticeNudge` after 20 s | looking at the smoke (150 m over the ground there, about 6° up from the cab), while Dani's line is still up |
| 4 | by the fire finder | `callIn`: Dani calls it in ("Hank? Come in." … "You sure that's not a cloud?"; two answers) | the radio quiet |
| 5 | (by the finder) | the finder unlocked; `finder` (what the fire finder is, how to use it); `finderNudge` after 30 s; a spot on the finder | using `tower_firefinder` |
| 6 | (at the finder) | `sights` (put the hair on the smoke, E to read); `miss` on each reading off it; `sightsNudge` after 60 s; a look hint over the smoke | a reading within 4° of the smoke |
| 7 | end | the night comes in over 180 s; `report` ("Smoke, bearing {reading}"), `distance` (three answers), `calledIn` | |

The smoke is fire scene `smoke-report` in `src/data/fire-scenes.json`: a column rising from behind the ridge at about (-360, -820), bearing 325° from the finder. Its wind is light (1.5) so the column stands up on its bearing.

Tests (`tests/story.test.ts`, "First Smoke fits the world") check that it follows the Trail straight on from the stair head; that Dani sees the smoke first, with the way shown, then calls it in; that the bed is in the cab; that the finder stays locked until Hank asks for it; that the deck and cab waypoints are on the tower's floors and the door waypoint inside the door; that the dusk comes in a cut; that the sight goal is the fire's column, at bearing 325, and its tolerance; that the smoke is in a clear line of sight from the cab, out the windows by the door; and a full playthrough, using the finder only once a hint shows.

## Extras

Scenes of kind `extra` are outside the story: free roam in a world they set up. The menus' Chapters list them after the story's scenes, set apart by a rule, with “Extra” in place of a chapter, and the title card says “Extra” over the title. They are not progress: playing or finishing one never touches the save (`begin` and `complete` are skipped), so they are never Continue (except asked for with `?scene=<id>`), are always listed, and are never marked done. `sceneOrder` in `src/story/scenes/index.ts` is the story only (`storyOrder` in `campaign.ts`); `extraScenes` lists the extras, `sceneIds` both. An extra is usually one waypoint, its end, with a `setup`: the scene puts the world as it says, holds the player still while the title shows, then ends, and play goes on as free roam in that world (the title card is left to play out: `SceneDirector.complete` stops the scene with `keepTitle`). The pause menu then reads “Free roam”.

### Fire on the Hill (`fire-on-the-hill`, extra)

The fire camp ablaze, to drive and fight on your own: the smoky orange sky (`smokeOrange`), the fire scene `camp-blaze` (the landing cabin burning, the knoll by the landing and the whole hill above it ablaze, a band of smouldering ground past the crest and burned ground behind that), and the engine at `engine_staging`, on the fire road short of the landing, nose to the fire. The player starts beside it, facing the fire site. The cabin and the knoll can be put out; the hill cannot. It is all in `src/data/scenes/fire-on-the-hill.json`.

Tests (`tests/story.test.ts`, "Fire on the Hill") check that it sets the world and ends at once; that the cabin and the hill burn with burned ground behind; and that the player starts in the Fire Camp, beside the engine and clear of the fire.

## Not built yet

Trigger volumes, a sequencer for scripted moments, a free cinematic camera, people who walk and move, a world clock and audio (see [roadmap.md](roadmap.md)). The prologue's cuts to the world (packing up, the drive in) are left out for now. Waypoints with goals, the world state, the guided walk and the view cover what the Trail and First Smoke need. The smoke does not grow in: a fire scene is loaded whole.
