# The look

_For agents. How the painterly look is built. Read before any visual work._

## Target

The look aims at the feel of Firewatch (painterly, nearly textureless, golden hour) without using any of its assets. Judge every visual change against these, and against the images in `reference/`:

- **Colour and silhouette carry everything.** Colour comes from shapes, gradients and atmosphere, not image textures.
- **The sky is the biggest block of colour**: warm orange and magenta at the horizon rising to teal and dusty blue.
- **Colour fog** that takes the sky's hue with distance, and **layered ridgelines**, each lighter and less saturated than the one in front.
- **Trees simplify with distance** so far forest reads as graphic silhouettes; close trees stay chunky.
- **Shadows are coloured** (violet and teal), never black. Strong rim light from a low sun.
- **Sparse screen** in play: no health or waypoints, and a minimap only in free roam (bottom left, with its M key hint over it; [dev-tools.md](dev-tools.md)). On-screen text is the interact prompt, the short controls hint while holding the hose or driving (and the walk keys for a moment each time the player is let go), the radio's subtitles and a scene's title card ([story.md](story.md)).
- **Time-of-day presets** in `src/data/art-presets.json`: `morning`, `midday`, `goldenHour` (default), `dusk`, `night`, `smokeOrange`.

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
  - up to `LOCAL_LIGHTS` (4) small local lights, such as the cab's desk lamp when it is on: set by `World` from props' `lights`, a smooth falloff to their reach, no shadows (`uLocalPos`, `uLocalColor`)
  - see-through surfaces (`opacity`), such as window glass: drawn after the opaque world without writing depth
- **`src/art/glsl.ts`**: the sky gradient function, shared by the sky dome and the fog, so distant geometry dissolves into exactly the sky behind it. It adds exp² distance fog, valley height fog and a haze that desaturates and lightens far geometry. A horizon fade (`render.horizonFadeStart`/`horizonFadeEnd`, metres from the camera) dissolves the edge of the terrain and the outer forest fully into the sky, so the end of the world is never visible.
- **`src/art/Sky.ts`**: 4-stop gradient, sun glow and disc, painted cumulus lit from the sun side, and stars.
- **`src/world/Ridgelines.ts`**: 4 backdrop silhouette rings. Each is blended further toward the sky colour behind it, with mist pooling at the base.
- **`src/art/Post.ts`**: bloom, grade (lift/gamma/gain, saturation, contrast, warm highlights and teal shadows), vignette and grain, merged into one pass.
- **`src/art/Lighting.ts`**: one 2048 shadow map that follows the camera, snapped to texels.
