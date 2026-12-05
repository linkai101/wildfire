/**
 * Screenshot harness: starts the Vite dev server, opens each vantage marker
 * in headless Chromium at a fixed time/preset, waits for window.__gameReady,
 * and writes PNGs to screenshots/. Compare them with reference/ by eye.
 *
 *   npm run shots                       golden hour from every vantage + every preset from the first vantage
 *   npm run shots -- --preset dusk      one preset from every vantage
 *   npm run shots -- --biome californiaFoothills
 *   npm run shots -- --only vantage_lake
 *   npm run shots -- --editor           the world editor (/editor) from its default view
 */
import { mkdirSync, readFileSync } from 'node:fs';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const args = process.argv.slice(2);
const arg = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};

const root = new URL('..', import.meta.url).pathname;
const level = JSON.parse(readFileSync(`${root}src/data/level.json`, 'utf8'));
const presets = Object.keys(JSON.parse(readFileSync(`${root}src/data/art-presets.json`, 'utf8')).presets);
const vantages: string[] = level.markers.filter((m: { kind: string }) => m.kind === 'vantage').map((m: { id: string }) => m.id);
const only = arg('only');
const biome = arg('biome');
const presetArg = arg('preset');
const width = Number(arg('width') ?? 1280);
const height = Number(arg('height') ?? 720);

type Shot = { marker: string; preset: string; cam?: string; editor?: boolean };
const shots: Shot[] = [];
const editorShot = args.includes('--editor');
const views = only ? [only] : vantages;
const camArg = arg('cam');
if (editorShot) {
  shots.push({ marker: 'editor', preset: 'default', editor: true });
} else if (camArg) {
  // e.g. --cam "0,400,600,0,-35" (repeatable with ';')
  camArg.split(';').forEach((c, i) => shots.push({ marker: `cam${i}`, preset: presetArg ?? 'goldenHour', cam: c }));
} else if (presetArg) {
  for (const v of views) shots.push({ marker: v, preset: presetArg });
} else {
  for (const v of views) shots.push({ marker: v, preset: 'goldenHour' });
  if (!only) for (const p of presets) if (p !== 'goldenHour') shots.push({ marker: views[0], preset: p });
}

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
      await page.goto(`${url}editor`);
      await page.evaluate(() => localStorage.removeItem('wildfire.editor.camera.v2'));
      await page.goto(`${url}editor`);
      await page.waitForFunction(() => window.__editorReady === true, null, { timeout: 120_000 });
      await page.waitForTimeout(2500); // the minimap bakes over a few hundred frames
    } else {
      const q = new URLSearchParams(s.cam ? { cam: s.cam, preset: s.preset } : { shot: s.marker, preset: s.preset });
      if (biome) q.set('biome', biome);
      await page.goto(`${url}?${q}`);
      await page.waitForFunction(() => window.__gameReady === true, null, { timeout: 120_000 });
      await page.waitForTimeout(400);
    }
    const file = s.editor ? `${root}screenshots/editor.png` : `${root}screenshots/${s.marker}__${s.preset}${biome ? `__${biome}` : ''}.png`;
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
