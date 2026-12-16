# InstaWise — Implementation plan for SPECS v0.4

**Date:** 16 December 2026 • **Status:** proposal, waiting for Stefan's approval. No phase starts before approval.
**Inputs:** `docs/SPECS.md` v0.4 (incl. §19 open questions), `PROJECT_STATUS.md` (audit of 16 Dec).

## Principles

- Incremental: the existing Expo app keeps working after every phase; no rewrite of working UI, no dependency upgrades without reason.
- Pure domain code (`src/domain/*`) is the shared core for client and server; its tests keep passing in every phase.
- Each phase ends with: tests green, `PROJECT_STATUS.md` updated (tests run, open issues), one PR per logical step.
- Nothing is published to Instagram, deployed to paid resources or shown to the friends without Stefan's explicit go-ahead.

## Phase overview

| Phase | Goal | Depends on | Size (rough) |
|---|---|---|---|
| 0 | Sync and baseline (done except Stefan's PC sync) | — | done / 15 min for Stefan |
| 1 | Backend foundation in `server/` | 0, OQ-24 | M |
| 2 | Instagram OAuth, import and publishing PoC | 1, Meta app, own domain + HTTPS (OQ-22), test account | M–L |
| 3 | PWA shell and cloud planner (frontend moves from SQLite to API) | 1; 2 for real data | L |
| 4 | Publishing worker | 2, 3 | L |
| 5 | Private beta with three friends | 4, OQ-17 proven, hosting | M |
| 6 | Public launch gates | 5, brand + App Review | L, partly external |

Phases 2 and 3 can overlap: Phase 3 work runs against the dev fixture login (OQ-21) until OAuth is ready.

---

## Phase 0 — Audit and sync

**Done today:** audit of the PC folder and GitHub, baseline on `origin/main` (26/26 tests, typecheck, web export), spec v0.4 in place, open questions listed, no credentials found.

**Remaining (Stefan):** pull `origin/main` on the PC (commands in `PROJECT_STATUS.md` §1); tell us where the reported token integration lives, if anywhere.

**Acceptance:** PC copy at `origin/main`, `npm test` 26/26 on the PC.

## Phase 1 — Backend foundation

Tasks:
1. `server/` NestJS app (TypeScript strict), modules Auth, Users, Instagram, Profiles, Media, Planner, Publishing, Notifications (empty shells where not needed yet).
2. Docker Compose for local dev: PostgreSQL, Redis, API, worker process (same codebase).
3. Prisma schema v1 from the v0.4 domain model (§10), informed by `src/db/schema.ts`: User, InstagramConnection, Profile, MediaAsset, Post (with `revision`), GridVariant, Highlight, PublishAttempt, Notification, PushSubscription, Session, Outbox. First migration.
4. Config validation (env schema, fail fast), Swagger/OpenAPI, health endpoints (API, DB, Redis).
5. Session handling: secure HttpOnly cookie sessions in the DB, rotation, expiry, CSRF protection; dev fixture login behind a flag that is off by default (OQ-21).
6. Ownership guard on every query; tests proving user A cannot read or change user B's data.
7. Token encryption helper (authenticated encryption, key from env) with tests.
8. GitHub Actions CI: app tests + typecheck, server tests + typecheck, Prisma migration check.
9. Root workspace setup so `server/` can import `src/domain/*` (or extract to `packages/domain`, OQ-24), without changing app behaviour.

Risks: workspace setup touching the Expo app's Metro resolution (mitigate: keep the app at the root, test web export in CI); scope creep into features.

Acceptance: `docker compose up` gives healthy API + DB + Redis; Swagger lists endpoints; isolation and encryption tests pass in CI; Expo app tests and web export unchanged.

## Phase 2 — Instagram OAuth, import and publishing PoC

Prerequisites (Stefan): Meta app (Instagram API with Instagram Login), Creator/Business test account, decision on domain (OQ-22), HTTPS endpoint for the redirect (a tunnel is fine for the PoC), written OK for each test publish.

Tasks:
1. Verify against current Meta docs: permission names, Standard vs Advanced Access, tester roles for Instagram Login, redirect rules, data-deletion/deauthorize callbacks. Record in `docs/META_API_NOTES.md`.
2. OAuth: authorize redirect with `state` (+ PKCE if supported), callback, code → short-lived → long-lived token exchange on the server, encrypted storage, scheduled refresh, revocation detection, reconnect.
3. Import: profile fields (§3), media with pagination, children, field-drop retry only for confirmed unsupported fields, `media_url` fallbacks, upsert by remote ID per account, media caching to R2 (permitted, with retention rules).
4. PoC checks and recording: `media_product_type`, API order vs real profile order, Tagged, carousel children, Reel covers, `content_publishing_limit`.
5. Publishing probe (test account, explicit OK each time): one JPEG photo, one carousel, one Reel from presigned R2 URLs; confirm container status polling and that presigned URLs are accepted.
6. Ask one friend to accept a tester role and log in (OQ-17).
7. Update `instagramLimits.json` with verified values and set `verified: true` per value.

Risks: tester access does not cover friends (then App Review moves earlier and becomes the critical path); 3:4, location and grid-crop limitations (OQ-11, 13, 15) confirmed; HEIC conversion on server (OQ-25); Meta app name and brand rules (§18).

Acceptance: a real Creator account logs in, the profile and all media import with pagination; token refresh tested by forcing expiry; three probe posts published and visible on Instagram; findings recorded; no token in client, logs or repo.

## Phase 3 — PWA shell and cloud planner

Tasks:
1. PWA: web manifest, icons (own, no Instagram marks), service worker caching static assets only, install guidance for iOS Safari and Android Chrome, HTTPS.
2. API client + auth flow in the app (login screen → Instagram OAuth); route guard; logout clears client cache.
3. `plannerStore` reads/writes through the API with `revision` checks; IndexedDB as disposable per-user cache; explicit "offline" state, no offline writes.
4. Media: browser file selection, HEIC → JPEG (browser where possible), presigned upload to R2 with progress, server verification; video poster and frame picking on web.
5. Remove client SQLite (`expo-sqlite`, its plugin, COOP/COEP headers in `metro.config.js`, `src/db/*`) after step 3 works; keep the mapper logic where useful on the server.
6. Domain updates: new status enum, owner IDs, asset fields; editor marks preview-only options (3:4 publish, location) per OQ-11/13; grid crop locked for photos per OQ-15; DST validation in `time.ts`.
7. Features never built in v0.3: long-press context menu, Reorder mode with Done/Cancel and schedule-change confirmation, pin/unpin (max 3) and archive/restore, Highlights editing, Calendar route, Settings (account, manual fields, archive, notifications, storage, theme, logout, delete account).
8. Accessibility: labels, keyboard alternatives for reorder and crop; responsive layout beyond the 430 px column.
9. Browser tests (Playwright) for the main flows on mobile Safari/Chrome sizes.

Risks: touch drag-and-drop and pinch/pan on mobile web with gesture-handler/reanimated (spike first, before building Reorder); iOS storage eviction (server is the source of truth, so low impact); large video uploads on mobile networks.

Acceptance (v0.4 §14 subset): HTTPS link works without install; plans, media and crops survive browser restart and appear on a second device; reorder/pin/archive rules and tests pass; two users are isolated; Lighthouse PWA installability passes.

## Phase 4 — Publishing worker

Tasks:
1. Durable schedule: post schedule + revision in PostgreSQL, outbox → BullMQ; worker claims due jobs atomically; stale revision / cancelled = no-op.
2. Publish pipeline: validation, publish-ready JPEG/video derivatives, containers (children, parent), status polling with bounded backoff, publish, persist remote media ID, profile refresh.
3. Publish now (with confirmation), reschedule, cancel (per OQ-19 decision), retry, failure states; per-account serialization and tie-breaking for equal times.
4. Ambiguous responses: reconcile against Meta before any retry; manual-resolution flag.
5. Reconciliation of posts published outside the app (caption → time → type/children → image hash), Mark as published / Remove from plan.
6. Notifications: persisted history in the app; optional Web Push with consent (test installed iOS PWA separately).
7. Recovery: restart of worker/Redis/server recovers from DB; overdue-job alert.

Risks: duplicate publishing (idempotency keys, never blind retry); Meta processing delays; quota; push support on iOS.

Acceptance: scheduled photo, carousel and Reel publish with the phone off; kill tests (worker, Redis) produce no lost or duplicate posts; cancel/reschedule/retry flows tested; notifications reflect real outcomes.

## Phase 5 — Private beta

Tasks: hosting per §16 (Cloudflare Pages + VPS with Docker Compose, R2, backups, alerts; spending limits), own domain, privacy notice for testers, consent for observation, invite three friends once Phase 2 access is proven, observe each planning three posts, log friction/errors/time, fix blockers.

Risks: free VPS capacity or reclamation; Meta access; support load.

Acceptance: all three friends complete the task; no data leak between users; backup restore drill done once.

## Phase 6 — Public launch gates

App Review / Advanced Access, compliant brand and domain (rename via `brand.json`), privacy policy, terms, deletion flow and Meta callbacks, security review, monitoring, restore drill, mobile/browser matrix, cost review. Release v1.0 only after all gates pass.

---

## Decisions needed from Stefan before or during Phase 1

| ID | Question | Recommended |
|---|---|---|
| Plan | Approve this phased plan | Approve and start Phase 1 |
| OQ-19 | What happens to the date when a scheduled post is cancelled? | Confirm, then move to undated group |
| OQ-21 | Dev-only fixture login for development and tests | Yes, off in production |
| OQ-24 | Backend in the same repo (`server/`) | Yes |
| OQ-22 | Own domain needed from Phase 2 (OAuth, cookies); depends on brand choice | Pick a neutral working domain early |
| OQ-11/12/13/15 | Treat 3:4 publishing, >10 carousel items, free-text location and photo grid crop as preview-only until Phase 2 proves otherwise | Yes |

Everything else in `docs/SPECS.md` §19 can be settled with the proposed default and confirmed by Phase 2 results.
