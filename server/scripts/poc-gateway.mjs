// Local proof-of-concept gateway (Phase 2 real-account check from a PC, see docs/POC_LOCAL.md).
// Serves the exported PWA (../dist) and forwards /api/* to the API on API_PORT, so the app, the
// API and the OAuth redirect share one HTTPS origin behind a temporary tunnel. Not for production.
//
//   node server/scripts/poc-gateway.mjs            # PORT=8080, API_PORT=3000, DIST=./dist
import { createReadStream, existsSync, statSync } from 'node:fs';
import { request, createServer } from 'node:http';
import { extname, join, normalize, resolve } from 'node:path';

const PORT = Number(process.env.PORT ?? 8080);
const API_PORT = Number(process.env.API_PORT ?? 3000);
const DIST = resolve(process.env.DIST ?? 'dist');
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
  '.svg': 'image/svg+xml',
  '.css': 'text/css',
};

if (!existsSync(join(DIST, 'index.html'))) {
  console.error(`No web build in ${DIST}. Run: npm run build:web`);
  process.exit(1);
}

createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://local');
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
    const headers = { ...req.headers, 'x-forwarded-proto': 'https', 'x-forwarded-host': req.headers.host ?? '' };
    const upstream = request(
      { host: '127.0.0.1', port: API_PORT, method: req.method, path: url.pathname.slice(4) + url.search || '/', headers },
      (up) => {
        res.writeHead(up.statusCode ?? 502, up.headers);
        up.pipe(res);
      },
    );
    upstream.on('error', () => {
      res.writeHead(502, { 'content-type': 'text/plain' });
      res.end('API not reachable');
    });
    req.pipe(upstream);
    return;
  }
  // Static files; unknown paths get index.html (single-page app routes).
  const safe = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, '');
  let file = join(DIST, safe);
  if (!file.startsWith(DIST) || !existsSync(file) || statSync(file).isDirectory()) file = join(DIST, 'index.html');
  const type = TYPES[extname(file)] ?? 'application/octet-stream';
  const cache = file.includes(`${join('_expo', 'static')}`) ? 'public, max-age=31536000, immutable' : 'no-cache';
  res.writeHead(200, { 'content-type': type, 'cache-control': cache });
  createReadStream(file).pipe(res);
}).listen(PORT, () => console.log(`Gateway on http://localhost:${PORT} (app from ${DIST}, /api → port ${API_PORT})`));
