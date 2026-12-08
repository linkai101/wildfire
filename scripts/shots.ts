/**
 * Screenshot harness: starts the Vite dev server, opens each view in
 * scripts/shot-views.json (written by scripts/build-world.ts: a camera per
 * view, x, height above ground, z, yaw in radians, pitch in degrees) in
 * headless Chromium at a fixed time/preset, waits for window.__gameReady, and
 * writes PNGs to screenshots/ named <map>__<view>__<preset>.png. Compare them
 * with reference/ by eye.
 *
 *   npm run shots                       golden hour from every view + every preset from the start map's first view
 *   npm run shots -- --map town         only the town's views
 *   npm run shots -- --preset dusk      one preset from every view
 *   npm run shots -- --biome californiaFoothills
 *   npm run shots -- --only lookout     one view (with --map, or searched in every map)
 *   npm run shots -- --cam "x,h,z,yaw,pitch"     from anywhere (with --map; ';' separates several)
 *   npm run shots -- --editor           the world editor (/editor) from its default view (with --map)
 *   npm run shots -- --fire ridge-run   with a wildfire scene (src/data/fire-scenes.json) loaded
 *   npm run shots -- --engine engine_lake  with the fire engine parked at a vehicle spot;
 *                                       a view with its own `engine` (shot-views.json) always has it
 */
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const args = process.argv.slice(2);
const arg = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};

const root = new URL('..', import.meta.url).pathname;
const world = JSON.parse(readFileSync(`${root}src/data/world.json`, 'utf8')) as { start: string };
const mapIds = readdirSync(`${root}src/data/maps`).filter((f) => f.endsWith('.json')).map((f) => f.replace(/\.json$/, ''));
const mapArg = arg('map');
if (mapArg && !mapIds.includes(mapArg)) throw new Error(`No map "${mapArg}" (maps: ${mapIds.join(', ')})`);
type View = { map: string; id: string; cam: number[]; engine?: string };
const allViews = JSON.parse(readFileSync(`${root}scripts/shot-views.json`, 'utf8')) as View[];
const presets = Object.keys(JSON.parse(readFileSync(`${root}src/data/art-presets.json`, 'utf8')).presets);
const only = arg('only');
const biome = arg('biome');
const fire = arg('fire');
const engineArg = arg('engine');
const presetArg = arg('preset');
const width = Number(arg('width') ?? 1280);
const height = Number(arg('height') ?? 720);

type Shot = { map: string; name: string; preset: string; cam?: string; editor?: boolean; engine?: string };
const shots: Shot[] = [];
const editorShot = args.includes('--editor');
const maps = mapArg ? [mapArg] : [world.start, ...mapIds.filter((m) => m !== world.start)];
const views = maps.flatMap((map) => allViews.filter((v) => v.map === map && (!only || v.id === only)).map((v) => ({ map, name: v.id, cam: v.cam.join(','), engine: v.engine })));
const camArg = arg('cam');
if (editorShot) {
  shots.push({ map: maps[0], name: 'editor', preset: 'default', editor: true });
} else if (camArg) {
  // e.g. --cam "0,400,600,0,-35" (repeatable with ';')
  camArg.split(';').forEach((c, i) => shots.push({ map: maps[0], name: `cam${i}`, preset: presetArg ?? 'goldenHour', cam: c }));
} else if (presetArg) {
  for (const v of views) shots.push({ ...v, preset: presetArg });
} else {
  for (const v of views) shots.push({ ...v, preset: 'goldenHour' });
  if (!only && !mapArg && views[0]) for (const p of presets) if (p !== 'goldenHour') shots.push({ ...views[0], preset: p });
}
if (!shots.length) throw new Error(`No shots (${only ? `no view "${only}"` : 'no views'})`);

mkdirSync(`${root}screenshots`, { recursive: true });
const server = await createServer({ root, server: { port: 5199, strictPort: false }, logLevel: 'error' });
await server.listen();
const url = server.resolvedUrls?.local[0] ?? 'http://localhost:5199/';

const browser = await chromium.launch({
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width, height } });
const errors: string[] = [];
page.on('console', (m) => {
  if (m.type() === 'error' || m.type() === 'warning') errors.push(`[${m.type()}] ${m.text()}`);
  if (m.text().startsWith('World built')) console.log('  ', m.text());
});
page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`));

const written: string[] = [];
try {
  for (const s of shots) {
    const t0 = Date.now();
    if (s.editor) {
      // Fresh camera: the editor remembers its last view in localStorage.
      await page.goto(`${url}editor?map=${s.map}`);
      await page.evaluate(() => localStorage.clear());
      await page.goto(`${url}editor?map=${s.map}`);
      await page.waitForFunction(() => window.__editorReady === true, null, { timeout: 120_000 });
      await page.waitForTimeout(2500); // the minimap bakes over a few hundred frames
    } else {
      const q = new URLSearchParams({ map: s.map, cam: s.cam!, preset: s.preset });
      if (biome) q.set('biome', biome);
      if (fire) q.set('fire', fire);
      const engine = s.engine ?? engineArg;
      if (engine) q.set('engine', engine);
      await page.goto(`${url}?${q}`);
      await page.waitForFunction(() => window.__gameReady === true, null, { timeout: 120_000 });
      await page.waitForTimeout(400);
    }
    const file = s.editor ? `${root}screenshots/${s.map}__editor.png` : `${root}screenshots/${s.map}__${s.name}__${s.preset}${biome ? `__${biome}` : ''}${fire ? `__fire-${fire}` : ''}${engineArg && !s.engine ? `__engine-${engineArg}` : ''}.png`;
    await page.screenshot({ path: file });
    console.log(`${file.replace(root, '')}  (${Date.now() - t0} ms)`);
    written.push(file);
  }
  // Contact sheet: every shot in one image, labelled, for quick review.
  if (written.length > 1) {
    const cells = written
      .map((f) => {
        const b64 = readFileSync(f).toString('base64');
        const label = f.split('/').pop()!.replace('.png', '');
        return `<figure><img src="data:image/png;base64,${b64}"><figcaption>${label}</figcaption></figure>`;
      })
      .join('');
    const sheet = await browser.newPage({ viewport: { width: 1600, height: 400 } });
    await sheet.setContent(`<style>body{margin:0;background:#222;display:grid;grid-template-columns:repeat(3,1fr);gap:4px;padding:4px}
      figure{margin:0;position:relative}img{width:100%;display:block}
      figcaption{position:absolute;left:4px;top:4px;font:13px sans-serif;color:#fff;background:#0008;padding:2px 5px}</style>${cells}`);
    await sheet.screenshot({ path: `${root}screenshots/contact.png`, fullPage: true });
    console.log('screenshots/contact.png');
  }
} finally {
  await browser.close();
  await server.close();
}
if (errors.length) {
  console.log(`\n${errors.length} console errors/warnings:`);
  for (const e of [...new Set(errors)].slice(0, 20)) console.log(' ', e.slice(0, 400));
}

declare global {
  interface Window {
    __gameReady?: boolean;
    __editorReady?: boolean;
  }
}
