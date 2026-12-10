/**
 * Graphics quality levels (the pause menu's Graphics). A level is a set of
 * config values, section by section; applying it writes them into the config,
 * and every system picks them up through the usual syncConfig. Pure: no
 * Three.js, no DOM.
 */

/** The values a level sets. Every level sets all of them. */
export interface QualitySettings {
  render: { renderScale: number; msaa: number; bloom: boolean };
  shadow: { mapSize: number; radius: number };
  vegetation: { lod01: number; lod12: number; shadowDistance: number };
  grass: { radius: number; fadeStart: number };
  groundCover: { radius: number };
}

export interface QualityLevel {
  /** Saved in settings and used by ?quality=. */
  id: string;
  /** Shown in the menu. */
  name: string;
  settings: QualitySettings;
}

type Sections = Record<string, Record<string, unknown>>;

/** Write a level's values into the config (or any object with the same sections). */
export function applyQuality(target: object, s: QualitySettings): void {
  const t = target as Sections;
  for (const [section, values] of Object.entries(s as unknown as Sections)) Object.assign(t[section]!, values);
}

/** True when the config holds exactly this level's values (false once the debug panel moves one). */
export function matchesQuality(target: object, s: QualitySettings): boolean {
  const t = target as Sections;
  return Object.entries(s as unknown as Sections).every(([section, values]) => Object.entries(values).every(([k, v]) => t[section]?.[k] === v));
}

/**
 * The level to start on: the URL's (?quality=), else the saved one, else the
 * default. Older saves stored a render scale; it picks the level with that scale.
 */
export function resolveQuality(levels: QualityLevel[], fallback: string, saved: unknown, param: string | null = null): QualityLevel {
  const byId = (id: unknown) => (typeof id === 'string' ? levels.find((l) => l.id === id.toLowerCase()) : undefined);
  const s = (saved && typeof saved === 'object' ? saved : {}) as { quality?: unknown; renderScale?: unknown };
  const level =
    byId(param) ??
    byId(s.quality) ??
    (typeof s.renderScale === 'number' ? levels.find((l) => l.settings.render.renderScale === s.renderScale) : undefined) ??
    byId(fallback);
  if (!level) throw new Error(`No graphics level "${fallback}"`);
  return level;
}
