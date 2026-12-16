# Real-account check from a PC (Phase 2 PoC)

Runs the whole stack on Stefan's Windows PC and exposes it through a temporary HTTPS tunnel, so the Meta login can redirect back. For the proof of concept only: it works while the PC, Docker and the tunnel run. The beta needs a real server (SPECS §16).

One origin serves everything (`server/scripts/poc-gateway.mjs`):

```
https://<random>.trycloudflare.com/        → the PWA (dist/)
https://<random>.trycloudflare.com/api/... → the API (port 3000)
```

Uploads go straight from the browser to the local storage container (`http://localhost:9000`), so test in a browser **on the same PC**.

## Once

1. Install Docker Desktop, Node.js 22 LTS, Git and `cloudflared` (Cloudflare's tunnel client; quick tunnels need no account).
2. Get the code (a fresh folder next to the old one):
   ```powershell
   cd $HOME\Desktop
   git clone https://github.com/karambyte3/instawise.git instawise-poc
   cd instawise-poc
   git checkout claude/project-thread-bbemb0
   npm ci
   ```
3. Create `server\.env` from `server\.env.example` and change:
   - `TOKEN_ENCRYPTION_KEYS=k1:<key>`: create the key with `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`.
   - `DEV_LOGIN_ENABLED=false`, `COOKIE_SECURE=true`.
   - `INSTAGRAM_APP_ID=` and `INSTAGRAM_APP_SECRET=` (App settings > Basic) and `INSTAGRAM_LOGIN_CONFIG_ID=` (Facebook Login for Business > Configurations, see docs/META_API_NOTES.md): type them yourself. Never paste them in chat, never commit `.env`.
4. Start the backend: `cd server; docker compose up -d --build` (PostgreSQL, Redis, storage, migrations, API, worker).
5. Build the app for the gateway: in the repository root, `$env:EXPO_PUBLIC_API_URL="/api"; npm run build:web`.

## Every session (the tunnel address changes each time)

1. `node server\scripts\poc-gateway.mjs` (keep it open).
2. In a second window: `cloudflared tunnel --url http://localhost:8080`. Copy the `https://….trycloudflare.com` address it prints.
3. Meta App Dashboard → Facebook Login for Business → Settings → **Valid OAuth Redirect URIs**: add `https://<address>/api/auth/instagram/callback` and save.
4. In `server\.env` set `APP_ORIGIN=https://<address>` and `INSTAGRAM_REDIRECT_URI=https://<address>/api/auth/instagram/callback` (exactly the same as in Meta), then `docker compose up -d api worker`.
5. Open `https://<address>` in the browser on the PC → **Continue with Instagram** → sign in with the tester account.
6. Check: profile and posts appear (the import runs in the worker; Settings → Refresh from Instagram repeats it). Then go through the checklist in `docs/META_API_NOTES.md`.

Stop with Ctrl+C in both windows and `docker compose down` (data stays in Docker volumes). Remove old tunnel addresses from the Meta redirect list when done.

## Troubleshooting

- `login=invalid_state`: the sign-in took longer than 10 minutes or cookies are blocked; try again.
- `login=error` right away: the redirect URI in `.env` and in Meta differ (watch for a trailing slash), or the app ID/secret/configuration ID are wrong. "Invalid platform app" means the old Instagram Login URL is in use (this app only has Unified login). `docker compose logs api` shows Meta's error message (never the token).
- Images do not upload: open the app on the same PC (storage is on `localhost:9000`).
