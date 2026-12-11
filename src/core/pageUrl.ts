/**
 * The page's address, tidied before the game reads it: the game lives at the
 * site's root, so any other path (such as /index.html) becomes the root, and
 * the query keeps only the arguments the game takes (docs/dev-tools.md, Query
 * strings), each with a value it knows. Done with history.replaceState, so
 * nothing reloads.
 */
import presetFile from '../data/art-presets.json';
import worldData from '../data/world.json';
import { biomes } from '../art/palette';
import { config } from '../config';
import { fireScenes } from '../fire/fireScenes';
import { FREE_ROAM } from '../story/campaign';
import { sceneOrder } from '../story/scenes';
import { cleanQuery, numbers, oneOf, type QueryRules } from './query';

/** What the game reads from the query, and the values it takes (`dev`: the dev server's too, such as ?edit). */
export function queryRules(dev: boolean): QueryRules {
  const spots = (worldData as { markers: { id: string; kind: string }[] }).markers.filter((m) => m.kind === 'vehicleSpot').map((m) => m.id);
  const rules: QueryRules = {
    quality: (v) => config.graphicsQuality.some((l) => l.id === v.toLowerCase()),
    preset: oneOf(Object.keys(presetFile.presets)),
    biome: oneOf(Object.keys(biomes)),
    // x, height over the ground, z, and optionally yaw and pitch.
    cam: numbers(3, 5),
    // Off ("0", "false") is the same as leaving it out.
    debug: oneOf(['', '1', 'true']),
    fire: oneOf(fireScenes.map((s) => s.id)),
    engine: oneOf(spots),
    scene: oneOf([...sceneOrder, FREE_ROAM]),
  };
  if (dev) rules.edit = (v) => v === '' || sceneOrder.includes(v);
  return rules;
}

/** Put the page at the root with a clean query (and no hash), if it is not there already. */
export function tidyPageUrl(): void {
  const root = import.meta.env.BASE_URL;
  const search = cleanQuery(location.search, queryRules(import.meta.env.DEV));
  if (location.pathname === root && location.search === search && !location.hash) return;
  history.replaceState(history.state, '', `${root}${search}`);
}
