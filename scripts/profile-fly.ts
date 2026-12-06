/**
 * Fly-through profiler: opens a map headless, flies the free camera along a
 * straight line at debug fast-fly speed and reports frame times plus the time
 * spent in each world system's per-frame update (worst frame and total).
 *
 *   node scripts/profile-fly.ts                       town, 108 m/s, 30 m up
 *   node scripts/profile-fly.ts --map lake-lookout --speed 18 --height 4 --seconds 8
 */
import { readFileSync } from 'node:fs';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const args = process.argv.slice(2);
const arg = (name: string, def: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : def;
};
const root = new URL('..', import.meta.url).pathname;
const map = arg('map', 'town');
const speed = Number(arg('speed', '108'));
const height = Number(arg('height', '30'));
const seconds = Number(arg('seconds', '8'));
const level = JSON.parse(readFileSync(`${root}src/data/maps/${map}.json`, 'utf8'));
const [cx, cz] = level.terrain.center as [number, number];
const half = level.terrain.size / 2 - 20;

const server = await createServer({ root, server: { port: 5198, strictPort: false }, logLevel: 'error' });
await server.listen();
const url = server.resolvedUrls?.local[0] ?? 'http://localhost:5198/';
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
try {
  await page.goto(`${url}?map=${map}&debug=1`);
  await page.waitForFunction(() => (window as unknown as { __gameReady?: boolean }).__gameReady === true, null, { timeout: 120_000 });
  await page.waitForTimeout(1500);
  const report = await page.evaluate(
    async ({ cx, cz, half, speed, height, seconds }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const g = (window as any).__game;
      const w = g.world;
      const timers: Record<string, { total: number; max: number }> = {};
      const wrap = (name: string, obj: Record<string, unknown>, key: string) => {
        const fn = obj[key] as (...a: unknown[]) => unknown;
        timers[name] = { total: 0, max: 0 };
        obj[key] = function (this: unknown, ...a: unknown[]) {
          const t0 = performance.now();
          const r = fn.apply(this, a);
          const dt = performance.now() - t0;
          timers[name].total += dt;
          timers[name].max = Math.max(timers[name].max, dt);
          return r;
        };
      };
      wrap('vegetation', w.vegetation, 'update');
      wrap('dressing', w.dressing, 'update');
      wrap('grass', w.grass, 'update');
      wrap('groundCover', w.groundCover, 'update');
      wrap('render', g.stage.post, 'render');
      wrap('physicsStreaming', g.physics, 'updateStreaming');
      g.menu?.close?.();
      const frames: number[] = [];
      const start = performance.now();
      let last = start;
      const y0 = (x: number, z: number) => w.sampler.height(x, z) + height;
      await new Promise<void>((done) => {
        const loop = () => {
          const now = performance.now();
          frames.push(now - last);
          last = now;
          const t = (now - start) / 1000;
          // Back and forth across the map, west to east and along a diagonal.
          const s = (t * speed) % (4 * half);
          const u = s < 2 * half ? s - half : 3 * half - s;
          const x = cx + u, z = cz + u * 0.35;
          g.rig.setFreePose(x, y0(x, z), z, u > 0 ? -Math.PI / 2 : Math.PI / 2, -0.15);
          if (t < seconds) requestAnimationFrame(loop);
          else done();
        };
        requestAnimationFrame(loop);
      });
      frames.shift();
      const sorted = [...frames].sort((a, b) => a - b);
      const pct = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
      return {
        frames: frames.length,
        mean: frames.reduce((a, b) => a + b, 0) / frames.length,
        p50: pct(0.5),
        p95: pct(0.95),
        p99: pct(0.99),
        max: sorted[sorted.length - 1],
        over33: frames.filter((f) => f > 33).length,
        timers,
      };
    },
    { cx, cz, half, speed, height, seconds },
  );
  const f = (v: number) => v.toFixed(1).padStart(7);
  console.log(`${map}: ${report.frames} frames at ${speed} m/s, ${height} m up`);
  console.log(`frame ms  mean ${f(report.mean)}  p50 ${f(report.p50)}  p95 ${f(report.p95)}  p99 ${f(report.p99)}  max ${f(report.max)}  frames >33 ms: ${report.over33}`);
  for (const [k, t] of Object.entries(report.timers)) console.log(`  ${k.padEnd(18)} total ${f(t.total)} ms   worst frame ${f(t.max)} ms   per frame ${f(t.total / report.frames)}`);
} finally {
  await browser.close();
  await server.close();
}
