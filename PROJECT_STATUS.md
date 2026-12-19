# InstaWise — Project status

**Updated:** 19 December 2026 (Phase 0 audit; Phase 1 backend; Phase 3 PWA and cloud planner; Phase 2 Instagram login code; Phase 4 publishing worker)
**Specification:** `docs/SPECS.md` v0.4 (replaces v0.3). Plan: `docs/IMPLEMENTATION_PLAN.md`.
**Scope:** §1–§6 are the Phase 0 audit (documentation only). §7, §9, §10 and §11 record the code phases that followed.

Labels: **[Verified]** checked today by reading or running the code; **[Verified earlier]** checked in an earlier session, not re-run today; **[Not verified]** claim or assumption.

The previous version of this file (16 Dec, morning) audited only commit `d2710c3` and the handoff plan. It is replaced by this one; it is still in git history (commit `6735f77`).

---

## 1. Where the code is

| Location | State | Evidence |
|---|---|---|
| GitHub `origin/main` | `3586904` — merge of PR 2 (step 3: SQLite, app-owned media, post editor). 5 commits ahead of `d2710c3` | [Verified] `git log` |
| Stefan's PC `C:\Users\stefa\Desktop\instawise` | Branch `main` at `d2710c3` (4 Dec, step 2), **shallow clone with no remote configured**. PRs 1 and 2 are not pulled | [Verified] `.git/HEAD`, `.git/refs/heads/main`, `.git/shallow`, `.git/config` |
| Local uncommitted changes | **None in source files.** All 26 tracked files except `package-lock.json` are byte-identical to `d2710c3`. `package-lock.json` differs only in npm `"peer": true` flags (48 diff lines, no version changes) | [Verified] file-by-file comparison |
| Local untracked files | `.claude/launch.json` (starts `expo start --web` on port 8081), `.expo/` (Expo dev cache, router types regenerated 16 Dec 13:13 UTC), `step2.bundle` (old git bundle from 4 Dec), `expo-env.d.ts`, `node_modules/` | [Verified] |
| Instagram token integration reported by Stefan | **Not found.** No token, Graph API call, `.env` file or credential anywhere in the local folder, on GitHub or in git history | [Verified] searched `src/`, root files, all commits. Integration may exist elsewhere: **[Not verified]** |
| Exposed credentials | None found, so nothing to rotate | [Verified] |

**Action for Stefan before Phase 1 (does not change code):** bring the PC copy up to date, for example:

```
git remote add origin https://github.com/karambyte3/instawise.git
git fetch --unshallow origin
git checkout -- package-lock.json
git merge --ff-only origin/main
npm install
```

`step2.bundle` can then be deleted. If the token integration lives in another folder, point us to it.

## 2. Baseline checks (on `origin/main`, cloud container, Node 22.23)

| Check | Result |
|---|---|
| `npm ci` | OK (no dependency changes) |
| `npm test` | **26 of 26 pass** (grid, crop, time, draft, DB mappers) |
| `npm run typecheck` | OK, no errors |
| `npx expo export --platform web` | OK (7 MB static output) |
| Run on a phone / mobile browser | Not done in any session [Not verified] |
| Local PC test run | Not possible today (device shell unavailable); PC is on `d2710c3` with 5 tests |

## 3. What exists on `origin/main`

~3,900 lines of TypeScript. Expo SDK 58, React Native 0.88, React 19.3, Expo Router, Zustand, expo-sqlite, expo-image-picker / image-manipulator / file-system / video / video-thumbnails, gesture-handler + reanimated, datetimepicker.

| Area | Files | Status |
|---|---|---|
| Profile screen (header, Highlights row, tabs, 3:4 grid, badges, planned markers, Tagged empty state) | `src/app/index.tsx`, `src/components/profile/*` | Working with demo data [Verified earlier] |
| Grid ordering and thumbnail rules (§4) | `src/domain/grid.ts` + tests | Working, tested |
| Crop math: feed crop + 3:4 grid crop, pan/zoom | `src/domain/crop.ts`, `src/components/media/CropEditor.tsx`, `CroppedImage.tsx` + tests | Working, tested |
| Timezone-fixed schedule (UTC + IANA zone, wall-time conversion) | `src/domain/time.ts`, `src/components/post/ScheduleField.tsx` + tests | Working, tested; no DST ambiguity validation yet |
| Post drafts and validation against limits | `src/domain/draft.ts` + tests, `src/config/instagramLimits.json` (`verified: false`) | Working; several limit values contradict Meta docs (§6) |
| Post editor (photo, carousel, Reel; ordering; crops; cover; caption, hashtags, location, date) | `src/app/post/edit.tsx` | Working on native; partial on web (see §5) |
| Post view with video playback | `src/app/post/[id].tsx`, `src/components/post/PostView.tsx` | Working |
| Persistence | `src/db/*` (SQLite `feedplanner.db`, migration 1, snapshot load/save), `src/store/plannerStore.ts` | Working; demo profile seeded on first start |
| Media import (copy to app folder, HEIC → JPEG, video poster) | `src/media/mediaLibrary.ts`, `resolveSource.ts` | Native only; web keeps the picker URI |
| Theme and tokens (light/dark from Figma UI Kit) | `src/theme/*` | Working; system font only (Instagram Sans never added) |
| Brand isolation, neutral IDs | `src/config/brand.json`, `app.config.ts` | Matches §18 |

**Not built at all:** long-press context menu, Reorder mode, pin/archive UI, Highlights editing, Calendar, Settings, any Instagram integration, any backend, PWA manifest/service worker, notifications, CI.

## 4. Comparison with SPECS v0.4

### 4.1 Keep (reuse as is)

- Pure domain code and its tests: `grid.ts`, `crop.ts`, `time.ts`, `draft.ts`. These can also run on the backend.
- Profile UI components, `PostView`, `CropEditor`, `CroppedImage`, `ScheduleField`, theme tokens, `ThemeProvider`, `AppText`.
- Routes `/`, `/post/[id]`, `/post/edit` (Expo Router works on web and native).
- `brand.json`, neutral bundle ID / scheme / data names, `instagramLimits.json` as the single limits file.

### 4.2 Adapt

| Item | Current | Needed for v0.4 |
|---|---|---|
| `PostStatus` | draft / scheduled / published_pending_match / published / removed | draft / scheduled / publishing / published / failed (+ removed); match ambiguity becomes a separate flag; `revision` for stale-update protection |
| Domain types | single user, `Profile.accountType` includes `MANUAL`, `MediaAsset.ref` is a local path | owner IDs, no manual profile type, `MediaAsset` gets object key, checksum, role (source/derivative), upload state |
| `plannerStore` | reads/writes SQLite snapshot | calls the authenticated REST API; keeps the same selectors so screens change little |
| `src/db/*` (SQLite) | authoritative local DB | **not kept as a store of record** (§10). Schema and mapper tests guide the Prisma schema; `expo-sqlite`, its plugin and the COOP/COEP headers in `metro.config.js` are removed once the API path works (COOP `same-origin` can also break the OAuth popup/redirect and cross-origin images) |
| `mediaLibrary.ts` | native file copy; web keeps a temporary picker URI that does not survive reload | browser file selection → presigned upload to R2 → server-verified asset; HEIC → JPEG in browser or server; video poster on web |
| Post editor | saves locally | saves via API; shows upload progress; publish now / schedule / cancel / retry; marks preview-only options (3:4 publish, location) |
| Grid markers | date / "No date" | also publishing / failed states |
| `instagramLimits.json` | carousel 20, Reel 180 s, 3:4 allowed, photo grid crop adjustable | carousel 10, Reel 3 s–15 min, images JPEG 4:5–1.91:1, grid crop centered (see §6) |
| Demo data (`src/mock/*`) | seeded into the app | dev/test fixtures only (no manual profile mode for users) |
| Fonts | Instagram Sans pipeline (files never added) | system font; remove the Instagram Sans hooks later |

### 4.3 Build (new)

Backend (NestJS, Prisma/PostgreSQL, Redis/BullMQ, R2, Swagger, Docker), Instagram OAuth and token lifecycle, profile/media import, publishing worker, notification history and optional Web Push, PWA manifest/service worker/install guidance, per-user isolation, account deletion, hosting, CI, privacy policy/terms. Also the v0.3 features that were never built and remain in v0.4: context menu, Reorder mode, pin/archive, Highlights editing, Calendar, Settings.

## 5. Known issues in the current code

1. Web: picked media is stored as a temporary browser URI, so planned posts lose their images after reload; video frame previews and storage warnings are native-only.
2. Web SQLite needs COOP/COEP headers; not compatible with the planned hosting without extra config, and not needed in v0.4.
3. `instagramLimits.json` values conflict with the publishing API (§6).
4. No DST validation for nonexistent/ambiguous local times (v0.4 §7 requires it).
5. Free-text location cannot be published (API needs a `location_id`).
6. Hard-coded English UI strings; Expo default icons/splash; temporary vector icons.
7. Never run on a physical phone or a mobile browser.
8. No CI, no lint config, no E2E tests.

## 6. Meta API facts checked 16 Dec 2026 (documentation only, not on a real account)

| Topic | Documentation says | Affects |
|---|---|---|
| Image format | JPEG only, max 8 MB, width 320–1440 px, sRGB, aspect **4:5 to 1.91:1** | 3:4 feed crop cannot be published (OQ-11) |
| Carousel | max **10** items; no Reels inside; no `location_id` on items | config says 20 (OQ-12) |
| Reels | MP4/MOV, H.264/HEVC, 23–60 fps, 3 s–15 min, max 300 MB; cover via `cover_url` (JPEG) or `thumb_offset` | config says 180 s (OQ-14) |
| Location | `location_id` = Facebook Page ID with location data | free text is preview-only (OQ-13) |
| Grid thumbnail crop | no parameter for photos | lock to center (OQ-15) |
| Media hosting | media must be on a publicly reachable URL at publish time; resumable upload only for Facebook Login apps | presigned R2 URLs (OQ-18) |
| Containers | expire after 24 h; max 400 containers / 24 h; poll `status_code` about once a minute, up to 5 min | worker design |
| Publishing limit | page states **100** and **50** posts / 24 h in different sections | query `content_publishing_limit` (OQ-16) |
| Not supported | filters, shopping tags, branded content tags | matches Non-goals |
| Access | Standard Access for accounts you own/manage (app roles); Advanced Access via App Review (privacy policy, screencast per permission, 1024 px icon) for other users | friends' access must be proven (OQ-17) |
| Not verified at all | tester role limits for Instagram Login, business verification need, data-deletion callback, `media_product_type` with Instagram Login, Tagged data, API order vs real profile order, presigned URL acceptance by Meta | Phase 2 |

Sources: Meta developer docs — IG User Media reference, Content Publishing, App Review for Instagram API (read through the web on 16 Dec 2026).

## 7. Phase 1 — backend foundation (16 Dec 2026)

Plan approved by Stefan on 16 Dec; decisions recorded in `docs/SPECS.md` §19.3.

**Built** (`server/`, see `server/README.md`):

- NestJS 12 (ESM) modular monolith: Health, Auth, Users, Profiles, Planner, plus empty Instagram, Media, Publishing, Notifications modules. API (`dist/main.js`) and worker (`dist/worker.js`, BullMQ, no publishing yet) from one codebase.
- Prisma 7 schema v1 for the v0.4 domain model (User, Session, InstagramConnection, Profile, MediaAsset, Post with `revision`, GridVariant, Highlight, PublishAttempt, Notification, PushSubscription, OutboxEvent) and first migration. New status enum draft / scheduled / publishing / published / failed / removed; match ambiguity is a separate `matchState`.
- Config validation with zod (fails fast, never prints values; refuses dev login and insecure cookies in production).
- Sessions: random token in an HttpOnly, SameSite=Lax cookie, only its SHA-256 stored; new token on every login; logout revokes; CSRF token required in a header on mutating requests.
- Ownership: every query scoped by the session user; another user's post returns 404. `PATCH /posts/:id` uses optimistic concurrency (`revision`) and refuses posts that are publishing.
- Dev fixture login (OQ-21): `POST /auth/dev-login`, only with `DEV_LOGIN_ENABLED=true`, never in production.
- Token encryption helper: AES-256-GCM, key ID per ciphertext for rotation, associated data binds a token to its connection.
- Swagger UI at `/docs` outside production; health at `/health` and `/health/live`.
- Docker Compose (PostgreSQL 16, Redis 7, migrations, API, worker; ports bound to localhost) and a multi-stage Dockerfile.
- GitHub Actions CI: app (tests, typecheck, web export) and server (migrations, schema/migration drift check, typecheck, build, tests with PostgreSQL and Redis services, Docker build).

**App changes (configuration only):** root `tsconfig.json` excludes `server/`; `metro.config.js` blocks `server/` from the bundler. No app source changed.

**Tests run (cloud container, Node 22.23):**

| Check | Result |
|---|---|
| Server `npm test` (unit + API integration against PostgreSQL 16 and Redis 7) | 19/19 pass |
| Server typecheck and build | OK |
| `prisma migrate diff` schema vs. migrated DB | no difference |
| `docker compose up` | postgres, redis healthy; migrations applied; API healthy (`/health` up); worker ready; dev login works |
| App `npm test` / typecheck / web export | 26/26, OK, OK |

Integration tests cover: 401 without session or with a forged cookie; users see only their own profile and posts; another user's post is 404 for read and write; CSRF missing or from another session is 403; stale revision is 409; unknown fields and `ownerId` injection are 400; logout revokes only that session; dev login refused when disabled.

**Not done / deferred:**

- Workspace package for shared domain code (plan task 9): deferred until the backend first needs `src/domain/*` (Phase 3), to avoid touching Metro resolution now.
- CI has not run on GitHub yet; it runs on this PR.
- Docker build in this cloud container needed a proxy CA workaround (local only, not committed); on a normal machine and in CI the plain Dockerfile is used.
- Session cleanup job, rate limiting, account deletion: Phase 3/5.

## 8. Next steps

- Phase 2: code done and tested against a fake Meta server (§10). The real-account check needs the API running on HTTPS at the registered redirect URI (§10.3).
- Phase 3 leftovers (see §9.4) can be finished alongside Phase 2.
- Phase 4 (publishing worker) is done against a fake Meta server (§11). Real publishing needs Stefan's account and his OK per test post.

## 9. Phase 3 — PWA shell and cloud planner (16 Dec 2026)

### 9.1 What changed

Server (`server/src/planner`, `server/src/media`):
- Planner API: `GET /planner` snapshot in the app's domain shapes; `POST/GET/PUT/PATCH /posts`, `POST /posts/:id/cancel-schedule` (OQ-19: undated group on top), `/remove`, `/mark-published`; `PUT /grid` (pins max 3, archive, manual order, corrected imported order, simulated order); `PUT /grid/reorder` (Reorder "Done": order and date swaps in one transaction, only swaps of existing date slots, publishing posts locked, revisions checked); `PUT /highlights`; `PATCH /profile` (manual category/links, marked manual).
- Scheduled posts must be publishable: 3:4 feed crop and carousels over 10 items can be planned without a date only (OQ-11, OQ-12); dates in the past are rejected.
- Media: presigned upload to private S3-compatible storage (R2 in production, RustFS locally and in CI), completion check of size and file signature, per-user quota, short-lived download URLs, delete only when unreferenced.

App:
- Login screen (Instagram button disabled until Phase 2; dev sign-in behind `EXPO_PUBLIC_DEV_LOGIN`), session/CSRF client, explicit "no connection" states (no offline writes). Client SQLite and `expo-sqlite` removed; PostgreSQL is the only store of record.
- Uploads from the browser with progress; non-JPEG/PNG images converted to JPEG before upload; video posters uploaded with the video.
- Domain: new statuses (publishing/failed markers in the grid), `checkWallTime` for nonexistent/ambiguous DST times, `publishIssues` (blocking vs preview-only), `planReorder` (date swaps, undated posts stay on top, simulated order when imported posts move), `togglePin`, `setArchived`, `restoreOriginalOrder`. `instagramLimits.json` now has publish limits next to preview limits.
- Editor: "· preview" on 3:4, preview-only notes for location and photo grid crop, DST hint.
- PWA: `public/index.html` template, manifest generated from `brand.json` (`npm run build:web`), own placeholder icons (3×3 grid of 3:4 cells, no Instagram marks), service worker for same-origin static files only (API and media never cached), install guidance in Settings.
- Long-press menu (View, Reorder, Pin/Unpin, Archive; planned: Edit, Cancel schedule, Mark as published, Remove from plan), also reachable via "More options" on the post screen.
- Reorder mode: press-and-hold drag and drop, plus Move earlier/later buttons and accessibility actions; Done confirms date swaps; Cancel discards. Simulation banner with "Restore original order".
- Calendar route, Highlights editor, Settings > Archive, fuller Settings (refresh, manual profile fields, plan links, storage cache, theme note, install, logout).

### 9.2 Tests run

- App: `npm test` 35/35 (domain + PWA manifest checks), `npm run typecheck` OK, `npm run build:web` OK.
- Server: `npm test` 30/30 against local PostgreSQL 16, Redis and RustFS; `npm run typecheck` OK.
- Browser (Chromium, 390×844, scripts in `e2e/`): dev login, upload and reload persistence; service worker active, manifest valid, offline reload shows "Could not reach the server"; long-press menu, pin, drag-and-drop reorder with date-swap confirmation (dates swapped and grid updated), calendar, new highlight, archive and restore.

### 9.3 Decisions taken while implementing (within the spec, easy to change)

- A post with a date must be publishable (OQ-20 default "every date means auto-publish"); preview-only content stays undated.
- Undated posts dropped among dated ones return to the undated group with a notice; dates are never assigned or removed by reordering.
- Pins: a new pin goes first; archiving removes the virtual pin.
- Icons are a neutral placeholder until branding (§18).

### 9.4 Not done yet / open issues

- Instagram OAuth (Phase 2); reconnect/disconnect and account deletion are shown as unavailable.
- IndexedDB per-user cache: not added; data is in memory and re-fetched (online-first). Add if load time needs it.
- Video upload and cover frames on web are implemented but not yet tested in a browser with a real video.
- Not tested on real iOS Safari / Android Chrome devices, installed PWA, or Lighthouse; layout is still the 430 px column.
- Browser scripts are not in CI (they need the full backend).
- Shared domain package between app and server (plan task 9) still deferred; the server keeps its own small copies of limits (carousel 10, 3:4).
- Server-side HEIC conversion (OQ-25) not added; browsers that cannot decode HEIC show an unsupported-format error.


Details per phase: `docs/IMPLEMENTATION_PLAN.md`.

## 10. Phase 2 — Instagram sign-in and import (code, 16 Dec 2026)

Meta facts and the real-account checklist: `docs/META_API_NOTES.md`.

### 10.1 What changed

- Server `src/instagram/`: `InstagramApi` (authorize URL, code → short-lived → long-lived token, refresh, `/me`, `/me/media` with cursor pagination, carousel children, CDN download; optional fields dropped and retried only on Meta's "unknown field" error), `ConnectionService` (login: professional accounts only, same Instagram account → same user, token encrypted with the connection ID as associated data, expiry stored; refresh of tokens ≥ 24 h old expiring within 20 days; error 190 → `needs_reconnect`; disconnect; deauthorize), `ImportService` (profile fields keeping manual ones, avatar, media upsert by remote ID, images cached to private storage with size read from the file header, Reels with cover and `is_shared_to_feed`, `thumbnail_url` fallback), `OAuthController` (`/auth/instagram/start`, `/callback` with one-time `state` cookie, `/deauthorize` with signed_request check), `InstagramController` (`GET /instagram/connection`, `POST /instagram/sync`, `POST /instagram/disconnect`).
- Worker: `instagram` queue for imports (queued after each login and on "Refresh from Instagram") and a token refresh every 12 h.
- Config: `INSTAGRAM_APP_ID`, `INSTAGRAM_APP_SECRET`, `INSTAGRAM_REDIRECT_URI` (all or none), `INSTAGRAM_GRAPH_VERSION` (v26.0), `INSTAGRAM_IMPORT_LIMIT`. Migration `instagram_token_issued_at`.
- App: "Continue with Instagram" works (full-page redirect to the API); messages for cancel, personal account, expired link; reconnect banner when access expired or was removed; Settings shows connection state, last import, Refresh from Instagram, Reconnect, Disconnect (with the logout/disconnect difference explained).

### 10.1a Switch to Unified login (16 Dec 2026, OQ-26)

The first real login on Stefan's PC failed with "Invalid platform app": the Meta app has only "API setup with Unified login", because Meta stopped giving new apps Instagram Login in late October 2026. Stefan chose to switch. Changes: login through the Facebook login dialog with `config_id` (`INSTAGRAM_LOGIN_CONFIG_ID`, all four Instagram variables or none), code exchange and Graph calls at `graph.facebook.com/v26.0` with `appsecret_proof`, Instagram account from `/me/assigned_instagram_accounts` (system-user token) or `/me/accounts` (user token), profile and media by Instagram account ID, no `account_type` (login without an account → `?login=no_instagram_account`), short-lived user tokens exchanged for 60-day ones, system-user tokens never expire, the 12-hour job now marks expired tokens `needs_reconnect` (no refresh in this flow), new column `metaUserId` for the deauthorize callback (migration `meta_user_id`), empty env values count as unset. Server tests 38/38 with the fake Meta server updated to these shapes.

### 10.2 Tests run

- Server `npm test` 36/36: new `instagram.test.ts` runs the whole flow against a fake Meta server with the documented shapes (start/callback, state mismatch, cancel, personal account, bad code, same user on re-login, encrypted token, 2-page import with carousel/Reel/fallback, idempotent re-sync, manual fields kept, refresh, revocation → needs_reconnect, deauthorize signature, disconnect, not-configured redirect).
- App `npm test` 35/35, typecheck OK.

### 10.3 Needed for the real-account check

- Decided 16 Dec (Stefan): first check from his PC through a temporary tunnel, steps in `docs/POC_LOCAL.md` (gateway `server/scripts/poc-gateway.mjs` serves the PWA and `/api` on one origin). Stefan enters the app ID/secret in `server/.env` himself.
- Then: log in with the tester account, run the checklist in `docs/META_API_NOTES.md`, and only with Stefan's explicit OK per post, the publishing probes (Phase 2 task 5).
- Not done yet: data deletion callback (Phase 6), imported videos are not copied (only their cover), deleted Instagram posts are not yet removed from the grid on re-sync, imports stop at `INSTAGRAM_IMPORT_LIMIT`.

## 11. Phase 4 — Publishing worker (19 Dec 2026)

Built on Phase 1–3 (branch of PR 3). Tested against a fake Meta Graph API that follows the documented request and response shapes; **nothing has been published to a real Instagram account yet**.

### 11.1 How it works

- **PostgreSQL is the record** (SPECS §10, §12). A scheduled post is a row with `status = scheduled` and `scheduledAt`. The worker's sweep (`PUBLISH_SWEEP_MS`, 5 s) reads due posts and stalled attempts from PostgreSQL and turns them into BullMQ jobs. Jobs are only wake-up signals with deterministic IDs; a stale or duplicate job does nothing. This replaces a separate outbox table (the "or equivalent" in §12 step 2); `outbox_events` stays unused.
- **Claim** (`PublisherService.claim`): in one transaction, with the profile row locked, the oldest due post of the account (ties: created first, then ID) becomes `publishing` and gets a `PublishAttempt` with idempotency key `<postId>:<revision>`. Only one attempt per account runs at a time. Cancelled, rescheduled, already published or match-pending posts are no-ops.
- **Attempt steps**, each saved before and after it happens, under a lease (`PUBLISH_LEASE_MS`) with fencing so only one worker writes: validate (connection, media, format, caption, `content_publishing_limit`) → publish-ready media (`MediaPreparer`: photos cropped to the planned feed crop with sharp and stored as JPEG derivatives; videos sent as uploaded; presigned URLs for Meta valid `PUBLISH_MEDIA_URL_TTL_SEC`) → containers (carousel children one by one, then the parent once all children are `FINISHED`) → wait for `FINISHED` with bounded backoff → `media_publish`.
- **No double publishing:** `publishRequestedAt` is saved just before `media_publish`. A lost response, a 5xx or a worker crash after that point never repeats the call: the worker asks Meta for the container status. `PUBLISHED` → finds the media by caption and time and finishes; `FINISHED` → not published, safe to publish; still unknown after several checks → `needs_manual_resolution` (post `failed`, user told to check Instagram). A later Retry checks again before publishing anything.
- **Failures:** transient errors retry with exponential backoff (`PUBLISH_RETRY_BASE_MS`, `PUBLISH_MAX_ATTEMPTS`); quota waits; permanent errors and auth errors make the post `failed` with a readable reason (`publishError`); auth errors also mark the connection `needs_reconnect`. A token that can no longer be decrypted also means reconnect.
- **Success:** post `published` with the Instagram media ID; an imported duplicate with that ID is removed; profile re-import queued; notification.
- **Recovery:** after a worker crash the lease expires and the sweep resumes the attempt; after a Redis flush or restart the sweep re-creates the jobs; posts still unpublished `PUBLISH_OVERDUE_MS` after their time raise one "delayed" notification and an error log.
- **Posts published outside the app** (SPECS §8, `MatchService` after each import): new imported posts are compared with open planned posts by normalised caption, time window (36 h), type and child count, then image hash (dHash) for posts without caption. Only one caption match with the same type and time is merged automatically; anything less sets `matchState = pending` (the post is never published automatically while pending) and asks the user. Confirm merges, Reject keeps both and never suggests that pair again.
- **Disconnect** (SPECS §9): scheduled posts become `failed` with "publishing is paused", keeping their dates; reconnecting does not resume them.
- **Notifications** (SPECS §7): stored first (`notifications` table, `GET /notifications`, mark read), then optional Web Push (VAPID keys `VAPID_*`; without them push is off). Push payloads hold only a title, a short message and the in-app path, never captions. Gone subscriptions are deleted.

### 11.2 API added

`POST /posts/:id/publish-now` (date becomes now, needs the browser timezone for undated drafts), `POST /posts/:id/retry`, `GET /posts/:id/attempts`, `POST /posts/:id/match/confirm`, `POST /posts/:id/match/reject`, `GET /notifications`, `POST /notifications/read`, `GET /notifications/push`, `POST|DELETE /notifications/push/subscriptions`. Posts now carry `publishError` and `matchCandidateId`. Migration `publishing_worker`.

### 11.3 App

- Post screen: status box (draft / scheduled with Publish now / publishing, refreshing by itself every 10 s / failed with reason and Retry / match to confirm with Same post and Different post / published).
- Long-press menu: Publish now (with confirmation) and Retry publishing; actions are hidden while the post is publishing or when Instagram is not connected.
- Grid: a planned post published by the app sits among the Instagram posts by time, without a planned marker, and is not touched by date swaps; equal scheduled times follow the server's publishing order; "Confirm match" marker.
- Notifications screen (Settings → Notifications) and a push on/off button with feature detection (iPhone: only after adding to the Home Screen). The service worker shows push notifications and opens the post on tap.
- Demo (dev login) scheduled posts now use dates relative to today, so the worker does not treat them as overdue.

### 11.4 Tests run (19 Dec 2026, cloud container)

- Server `npm test`: 67/67, including `publishing.test.ts` (18 cases: photo with crop and hashtags, carousel order and caption placement, Reel with processing wait and cover, lost publish response, 5xx without publish, unverifiable outcome → manual → retry without republishing, transient and permanent errors, expired token, quota, cancel/reschedule/edit-while-publishing, one attempt per account and tie-break, concurrent claims, publish now, ownership, disconnect, external match merge/pending/confirm/reject, push subscriptions), `publishing-recovery.test.ts` (5 cases with real worker processes: Redis flushed while a Reel processes, worker SIGKILLed during `media_publish`, worker SIGKILLed during processing, two workers racing, Redis stopped and restarted; each ends with exactly one publish) and `publish-rules.test.ts`.
- App `npm test` 38/38, typecheck OK, web export OK. Browser check of the post status box, grid markers and notifications screen with Playwright against the fake Meta server.

### 11.5 Not done yet / open

- **Real-account publishing** (SPECS §13 Phase 2 task 5): one photo, one carousel, one Reel on Stefan's account, each only with his explicit OK. Needs the API on HTTPS (tunnel as in `docs/POC_LOCAL.md`) and presigned storage URLs reachable by Meta (RustFS behind the tunnel, or R2).
- Facts to confirm on the real account: `content_publishing_limit` shape, how quickly published media appear in `/media` (used to verify unclear results), whether `thumb_offset` / `cover_url` behave as documented, carousel limit (docs now say 20 children, the app keeps 10 per OQ-12).
- Web Push on an installed iOS PWA must be tested on a real iPhone (SPECS §7).
- Videos are not transcoded; Instagram's own checks decide (the error is shown).
- Deleting a post on Instagram is not yet reflected on re-sync (Phase 2 leftover).

## 12. Instagram grid order and easier reordering (19 Dec 2026)

### 12.1 Findings
- Re-checked on Stefan's account (Graph API v27.0, Graph API Explorer, read only): `GET /{ig-user-id}/media` returns posts strictly newest first by `timestamp`. The profile grid rearrangement Instagram added in June 2026 is not exposed; unknown fields such as `position` or `is_pinned` are ignored. The app cannot pick up the rearranged order automatically, so the SPECS §4 fallback ("Match Instagram order", once by hand) stays.

### 12.2 What changed
- Reorder grid (both "Reorder grid" and "Match Instagram order"), web: with a mouse or pen a post can be dragged straight away (no long press); touch keeps press and hold so the page still scrolls. Holding a dragged post near the top or bottom edge scrolls the page, so a post can be moved from the last row to the first. Positions are measured against the grid on screen, so scrolling during a drag keeps the drop target right. A click after a drag no longer toggles the selection.

### 12.3 Tests run
- `npm run typecheck`, `npm test` (38/38).
- Browser (Chromium, local API with dev login, 21 imported posts): mouse drag without hold, drag from the last post to the first with auto-scroll (1280×700), click selects, Done saves and the order survives a reload; touch press-and-hold drag on a 390×844 touch viewport; `e2e/phase3.cjs` (plan reorder with date swap) still passes.
