import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

const root = fileURLToPath(new URL('.', import.meta.url));

type Req = { url?: string; method?: string; headers: Record<string, string | string[] | undefined> };
type Res = { statusCode: number; setHeader(k: string, v: string): void; end(): void };

/**
 * Routes (dev and preview; vercel.json + public/404.html do the same deployed):
 *  - `/`        the game (index.html)
 *  - any other page that does not exist redirects to `/`. Missing files
 *    (`.gltf`, `.png`...) stay real 404s, so optional-asset probes still work.
 * appType 'mpa' turns off Vite's SPA fallback, which served the game for
 * every unknown path.
 */
function routes(): Plugin {
  /** Runs after Vite found nothing to serve. */
  const notFound = (req: Req, res: Res, next: () => void) => {
    const path = (req.url ?? '').split('?')[0];
    const accept = String(req.headers.accept ?? '');
    const isPage = (req.method === 'GET' || req.method === 'HEAD') && accept.includes('text/html') && !/\.[a-z0-9]+$/i.test(path);
    if (isPage && path !== '/') {
      res.statusCode = 302;
      res.setHeader('Location', '/');
      return res.end();
    }
    next();
  };
  return {
    name: 'wildfire-routes',
    configureServer(server) {
      return () => void server.middlewares.use(notFound);
    },
    configurePreviewServer(server) {
      return () => void server.middlewares.use(notFound);
    },
  };
}

export default defineConfig({
  appType: 'mpa',
  server: { port: 5173 },
  plugins: [routes()],
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 4000,
    rolldownOptions: { input: { main: `${root}index.html` } },
  },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
});
