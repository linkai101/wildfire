# World editor

_For agents. The `/editor` route._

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
- **Next:** narrative sequences get their own mode on the same base (see [roadmap.md](roadmap.md#editor-sequences-mode)).

### Adding a prop type

1. Write a builder that returns a vertex-coloured `BufferGeometry` (origin at the base centre, Y up, metres). See `src/world/props/buildings.ts`.
2. Register it in `src/world/PropRegistry.ts` with a `clearRadius`. Add `collision` for static colliders. Add `footings` (local x, z points) if it stands on legs or piers: it is then set on the lowest ground under them, and distant copies in other maps keep their true height and get `params.footingDepth` to reach down to the coarse ground drawn there.
3. Place it in a map file, or from the editor's **Add › Structures** list (it appears there automatically).
