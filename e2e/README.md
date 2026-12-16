# Browser checks (Playwright)

Manual end-to-end checks of the PWA against a local API. Not run in CI yet: they need the
API with dev login, PostgreSQL, Redis and S3 storage (see `server/README.md`).

1. Start the API with `DEV_LOGIN_ENABLED=true` on port 3000.
2. `EXPO_PUBLIC_DEV_LOGIN=true npm run build:web`
3. `node e2e/serve.mjs dist 8081`
4. `mkdir -p e2e/out && node e2e/upload.cjs` (upload and persistence), `node e2e/pwa.cjs` (service worker,
   manifest, offline shell), `node e2e/phase3.cjs` (long-press menu, pin, drag-and-drop reorder with date
   swap, calendar, highlights, archive).

Screenshots go to `e2e/out/` (ignored by git). Playwright comes from the environment; it is not
an app dependency.
