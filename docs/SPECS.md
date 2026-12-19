# InstaWise — Product and engineering specification

**Version:** 0.4 | **Date:** 16 December 2026 | **Status:** implementation baseline, with explicit validation gates

Supersedes v0.3. Based on the original SPECS.md, PROJECT_STATUS.md audit and product decisions of 16 December. Product requirements below are authoritative; implementation defaults marked proposed may be adjusted after validation. No application code has been modified.

## 1. Product vision

A mobile-first, multi-user Instagram feed planner for photographers and creators. Preview a faithful three-column 3:4 profile grid, plan photos, carousels and Reels, and publish now or automatically at a chosen time. Nine upcoming posts is a guideline, not a limit or UI marker. This is not a social network.

Primary delivery is an HTTPS PWA, usable by opening a link without installing anything. Home-screen installation is optional. Keep React Native/Expo compatibility where practical for future native apps. Instagram login is mandatory; one professional Creator or Business profile per user initially. No standalone manual profile mode. Manual overrides for unsupported profile fields remain available.

## 2. Release roadmap

### v0.5 — Private Beta
- Owner and three invited friends; use permitted Meta tester roles or approved access.
- PWA, Instagram OAuth, isolated accounts, real profile import and refresh.
- Grid planning, post editor, drag-and-drop, virtual pin/archive, Highlights, calendar, settings and system theme.
- Cloud persistence, media upload, cross-device sync, immediate and scheduled publishing of photos, carousels and Reels.
- Publishing status, retry, reschedule, cancellation and success/failure notifications.
- Usability observation and reliability tests before public launch.

### v1.0 — Public PWA
All beta functionality, production hardening, accessibility and onboarding improvements, privacy policy, terms, deletion flow, approved Meta access, own compliant branding and domain, monitoring, backup/restore and support process.

### Later releases
Native iOS/Android store distribution; multiple Instagram profiles per user; multiple independent grid variants; Media Library; user-facing ZIP backup/export; optional colour analysis. Exact ordering not committed.

### Non-goals
Stories, likes/comments/DMs, full photo editor or filters, automatic changes to real pins/archive/order/Highlights, standalone manual profiles, full offline editing, microservices, native store release in beta or v1.0.

## 3. Profile screen

Replicate the user's current Instagram profile layout using the supplied Figma design system when available. Include avatar, username, display name, bio, category, links, post/follower/following counts, Highlights, Posts/Reels/Tagged tabs, grid badges for pinned posts, carousels and videos, and top-right hamburger menu. Match typography, spacing, icons and thumbnails to the actual reference.

**Grid thumbnails are 3:4 (approx. 1013×1350 px), center crop.** Since January 2025 Instagram crops every post to 3:4 in the profile grid regardless of its original ratio; the full post keeps its original ratio when opened. Thumbnail rules:

-   Single photo: 3:4 crop of the photo (default center).
-   Carousel: 3:4 crop of the **first** slide.
-   Reel: 3:4 crop of the cover.

### Profile field sources

| Field | Source |
|---|---|
| username, name, biography, website, profile picture, followers, following, media count, account type | Instagram API (`username`, `name`, `biography`, `website`, `profile_picture_url`, `followers_count`, `follows_count`, `media_count`, `account_type`) |
| Category, multiple links | Manual (not exposed by the API) |
| Highlights | Manual (Story Highlights are not exposed by the API; Stories are only returned for 24 h) |
| Pinned state | Manual (no pinned field found in IG Media reference) |
| Tagged tab | To verify in PoC. If not available: the tab icon stays (visual fidelity) and opens an empty state "Not available from Instagram" (decided, 5 Dec 2026) |

Unsupported fields are configured manually and clearly marked as manually configured in Settings.

## 4. Grid behaviour

### Ordering model

-   Default view: pinned posts first, then planned posts, then remaining imported posts in actual Instagram order.
-   **For scheduled planned posts the scheduled date/time is the single source of truth for order.** Visual order is derived from dates (newest scheduled first), so publishing in chronological order produces the intended layout.
-   Reordering scheduled posts swaps their date/time slots (e.g. swapping two scheduled posts swaps their dates). Editing a date in the calendar moves the post in the grid. Calendar, grid and reminders therefore cannot disagree.
-   **Unscheduled planned posts (decided, OQ-2):** shown above all scheduled posts (treated as "published after the last scheduled post"), in their own manual order, with a visible "no date" marker. Dates are never silently assigned or discarded.
-   Imported order is stored separately from local overrides; "Restore original order" resets overrides without touching planned content.
-   **Imported posts among planned posts (decided, OQ-4):** moving an imported post among planned posts in Reorder mode is allowed as a simulation. Free rearrangement of imported posts produces a **simulated** layout that publishing alone cannot reproduce, so the grid shows a clear indicator when the preview differs from the real profile order.
-   PoC check: confirm that the API media order (by `timestamp`) matches the real profile order, in case Instagram allows manual grid rearrangement. **Fallback (decided):** if it differs, the user corrects the imported order once by hand; that order becomes the stored "original" order, and newly imported posts are added on top.

### Interaction

-   Normal browsing does not enable drag and drop.
-   Long press on any post opens an Instagram-like contextual menu: View post, Reorder grid, Pin/Unpin, Archive; planned posts additionally support Edit, Mark as published and Remove from plan.
-   Reorder grid opens an explicit editing mode with drag and drop for both imported and planned posts. Done commits; Cancel discards changes. **No step-by-step undo/redo in MVP (decided, OQ-5)**; Cancel is the only way back. All rearrangements are virtual and never modify Instagram.
-   Virtual pin/unpin and archive/unarchive apply locally; archived posts disappear from preview and remain accessible in Settings > Archive.
-   **Maximum 3 pinned posts**, matching Instagram. Pinning a 4th prompts the user to unpin one.
-   **Planned posts can be pinned (decided, OQ-3).** A pinned planned post is shown at the top with the other pins; its scheduled date and publishing job stay unchanged. Pinning in Instagram is done manually after publishing.
-   Real pinned state is entered manually (see §3).

### Grid decisions

The original grid decisions remain in force. A virtual archive or pin does not cancel or reschedule a publishing job. Explicitly confirm schedule changes before committing reorder; reject changes to posts already publishing. Moving between dated and undated groups must not silently assign or remove dates.

## 5. Create/edit post

Instagram-inspired screen. Required: media. Optional: caption, hashtags, location, scheduled date/time. Support single photo, carousel of multiple media items, and Reel/video. Choose directly from device gallery. Allow carousel ordering, full post preview, video playback, choosing a video frame or custom cover from device, pinch-to-zoom and pan for photo and cover positioning.

### Two separate crops

-   **Feed crop:** the post's aspect ratio as shown in the feed (4:5, 1:1, 1.91:1 or 3:4). In a carousel all slides use the aspect ratio of the first slide.
-   **Grid crop:** the 3:4 thumbnail position for the profile grid (default: center of the feed crop). The same applies to a Reel cover.
-   PoC check: verify whether Instagram lets the user adjust the grid thumbnail at publish time (known for Reel covers). If it does not for photos/carousels, lock grid crop to center so the preview never promises an impossible result.

Crop/transform settings are stored separately from source files; originals are preserved. Preview must match grid thumbnail and post presentation.

### Media handling

-   **HEIC is converted to high-quality JPEG on import (decided, OQ-7).** Store the high-quality JPEG as the working source; the device original is untouched. Preserve uploaded source assets separately from generated derivatives.
-   Live Photos: use the still image only in MVP.
-   Use browser file selection and handle permission denial, cancellation and unsupported formats.
-   Large videos: show size, show upload progress and enforce storage limits, avoid duplicate copies.
-   **Limits follow Instagram (decided, OQ-10):** the app does not allow anything Instagram would reject (carousel slide count, Reel length, formats). Exact values are verified in the PoC and kept in one config file so they can be updated when Instagram changes them.

## 6. Highlights

Display Highlights with titles, covers and horizontal scrolling consistent with the reference design. Highlights are **entered manually** in MVP, because the API does not expose them. Allow virtual creation, removal, title/cover editing and reorder, without writing to Instagram. Story playback/import and editing story contents are out of scope (see Non-goals).

## 7. Calendar, scheduling and notifications

Calendar is a main route and accessible from Settings. Dates are optional. Grid and calendar share the same schedule. Store UTC instant plus original IANA timezone; 19:00 Europe/Sofia remains fixed to that timezone when travelling. Show local-time hint when different. Validate ambiguous/nonexistent daylight-saving times.

Publish now requires explicit confirmation. Scheduled publishing runs on the server even when the browser or phone is closed. Show draft, scheduled, publishing, published and failed states; allow reschedule/cancel before execution, retry safely after failure. Cancellation returns to draft; removal is separate. Do not promise cancellation once an external publish request has started.

Persist in-app success/failure notifications with links to the relevant post. Web Push is an optional delivery channel with consent and feature detection; on unsupported browsers or denied permissions, in-app history remains available. Test installed iOS PWA push separately. Notifications never determine whether publishing runs.

## 8. Instagram integration and reconciliation

Use official Instagram API with Instagram Login. One Meta app ID/secret on backend; individual user authorization and tokens. Personal accounts must convert to Creator or Business. Verify current permission names, access levels, redirect configuration and review requirements against official Meta documentation before implementation. Candidate scopes: instagram_business_basic and instagram_business_content_publish; validate before requesting.

Server handles OAuth callback, code exchange, long-lived token exchange and scheduled refresh; store encrypted token and expiry, detect revocation, prompt reconnect. Never expose tokens or app secret to client. Development dashboard token is a temporary PoC mechanism only, not beta login.

Request profile fields from §3 and media fields id, media_type, media_product_type, media_url, thumbnail_url, permalink, timestamp, caption, is_shared_to_feed, children. Paginate and upsert by remote ID scoped to account. Retry without confirmed unsupported optional fields, not on arbitrary errors. VIDEO without media_product_type defaults to Reel with manual override; non-feed Reels appear only in Reels tab. Missing media_url falls back to thumbnail_url then permalink (link, not image). Cache permitted media promptly because CDN URLs expire; respect Meta retention and deletion rules. Preserve manual overrides and plans on partial sync. Verify Tagged, carousel children, real order, cover and crop behavior.

For automatic publishing use returned remote media ID to reconcile and suppress duplicate planned cells. For posts published outside the app, compare normalized caption, time window, media type/children and perceptual image hash in that order; ambiguous matches require confirmation. Keep manual Mark as published / Remove from plan; cancel any pending job before manual completion. Preserve plan data on errors. Token failure blocks publishing and prompts reconnect; no fallback to unauthenticated manual mode.

## 9. Settings and account lifecycle

Hamburger menu: account/reconnect/disconnect, refresh, manually configured profile fields, Archive/restore, Calendar, notification preferences, storage/cache, system theme, logout and account deletion. Clear cache without deleting planned sources. Logout clears session and private client cache, not scheduled jobs; disconnect explicitly pauses/cancels future jobs and removes credentials as permitted. Explain the distinction. Reconnect does not silently resume cancelled jobs.

## 10. Architecture and technology

Approved: React Native + Expo + TypeScript, Expo Router, Zustand; NestJS REST API, PostgreSQL, Prisma, Redis + BullMQ, Cloudflare R2, Swagger/OpenAPI, Docker. Modular monolith, not microservices. Reuse existing UI, domain functions and tests. API and worker may run as separate processes from the same backend codebase. Proposed module boundaries: Auth, Users, Instagram, Profiles, Media, Planner, Publishing, Notifications. Use migrations and typed DTO validation. PostgreSQL is authoritative; Redis is queue infrastructure, not the only record of scheduled jobs. IndexedDB is disposable per-user cache; online-first, no offline writes in first release. Re-fetch on reconnect; prevent stale concurrent updates using versions or equivalent.

PWA: manifest, icons, service worker, HTTPS, install guidance, mobile Safari/Chrome and desktop support. Cache static assets; never share private responses between users. Verify Expo web compatibility for touch reorder, file picker, video and crop. Use accessible controls and keyboard alternatives. Preserve system light/dark theme. Do not introduce SQLite as a second authoritative database.

### Design references (supplied 5 Dec 2026)

| Reference | Link | Use |
|---|---|---|
| Instagram UI Kit 4.0 (Figma Community) | https://www.figma.com/community/file/1341818988006002653/instagram-ui-kit-4-0 | Main visual reference: screens and components |
| Working copy of the UI Kit (Figma) | https://www.figma.com/design/D0EdUQfp5olaJVHMQqrE9E/Instagram---UI-Kit-4.0--Community-?node-id=0-1&p=f&t=Z0x1QJTyJjtvxwmE-0 | Inspect values, export icons and measurements |
| Instagram design system (unofficial docs site) | https://nesleykent.github.io/instagram-design-system/ | Colour, typography, dark mode and component notes |

Notes and checks before reuse:

-   The docs site states it is unofficial and not endorsed by Instagram/Meta; it lists no licence and no linked Figma file. Check the licence in its GitHub repository before copying anything.
-   Check the Figma Community file's licence on its page (the page could not be read automatically).
-   The UI Kit may still show a square profile grid; the app uses **3:4** cells regardless (§3).
-   **Font:** use system fonts or an appropriately licensed alternative for shared builds. Do not distribute Instagram Sans without verified permission.
-   Do not bundle Instagram logos or the camera icon; use own icons for brand marks (see brand risk, §18).
-   Extract tokens (colours light/dark, spacing, font sizes, radii) into one tokens file in PoC step 2.



### Domain model (proposed schema)
- User: stable internal ID, account lifecycle, timestamps.
- InstagramConnection: user ID, unique remote account ID, encrypted token, expiry, scopes, connection state.
- Profile: owner ID, remote account ID, metadata, field sources, sync state.
- MediaAsset: owner ID, object key, type, dimensions, duration, size, checksum, source/derivative role, upload state.
- Post: owner/profile ID, origin, status, ordered media, caption, hashtags, location, UTC schedule + IANA timezone, feedCrop, gridCrop, cover, remote ID, revision.
- GridVariant: one per profile initially; original imported order, simulated overrides, manual draft order, virtual pins (max 3), archive.
- Highlight: profile ID, title, cover, order.
- PublishAttempt: post ID, revision, idempotency key, container IDs, remote media ID, timestamps, error and retry state.
- Notification and PushSubscription: owner, event, delivery/read status, endpoint metadata.
- Session and durable scheduling/outbox records as needed. Archive/pin are not post statuses; manual-match ambiguity is a separate reconciliation flag.

### Media storage (implementation defaults)
Private R2 bucket, scoped object keys, authorized short-lived upload/download URLs, server validation of size/type and actual content, upload completion verification. Preserve originals and separate thumbnails, crops and publish-ready derivatives. HEIC working copy is JPEG; do not modify device original. Use compatible browser or server conversion and verify output. Only grant Meta temporary fetch access to required publish-ready assets; URL lifetime must cover ingestion and processing, then expire. No permanently public user bucket. Clean abandoned uploads and unreferenced objects with a documented grace period; never delete assets referenced by active jobs. Define storage quotas and retention before beta, with visible errors rather than silent deletion.

## 11. Future backup

ZIP containing actual planned JPEG/PNG/video files and versioned JSON metadata: posts, dates, captions, hashtags, locations, crop/cover settings, grid order, virtual archive/pins, manual profile fields and app settings. Export to user-selected Files/iCloud/Drive; restore on another device. Do not export tokens/passwords; reconnect Instagram and refresh published content. Validate archive contents and handle missing/corrupt files. Size roughly equals media size. Deferred from MVP.

## 12. Publishing engine

1. Validate ownership, connection, media readiness, supported type/format, caption and account quota. Verify exact API constraints, including carousel count, Reel length, location and cover support; keep limits in configuration. Historical 50/24h figure is not a verified current limit; query official limit endpoint where supported.
2. Save schedule and revision durably in PostgreSQL; enqueue through a recoverable outbox or equivalent. Worker claims due job atomically; stale revisions and cancelled jobs are no-ops.
3. Generate publish-ready media; create Instagram containers (carousel children then parent), persist creation IDs, poll processing state with bounded backoff; publish only after ready.
4. Persist remote media ID and result, refresh profile, emit notification. Never mark published merely because a container was created.
5. Retry transient failures with bounded exponential backoff and rate-limit handling. Permanent validation/auth failures require user action. On ambiguous publish response, reconcile against Meta before retrying; never blindly republish. If outcome cannot be verified, flag for manual resolution.
6. Recover after worker/Redis/server restart from database; alert on overdue jobs. Serialize conflicting publishing operations per account and define tie-breaking for identical timestamps. Show delays/failures rather than claiming exact delivery guarantees.

Location and crop options must reflect actual API capability; unsupported options must be clearly marked preview-only or disabled, not silently dropped. No API writes other than explicitly authorized publishing and required connection lifecycle operations.

## 13. Implementation sequence

Phase 0 — Audit actual local working tree, branch, commit, uncommitted changes, current token integration, dependencies and tests. Preserve changes; do not reset to stale audit commit. Record actual status and update CLAUDE.md if needed. Rotate any exposed credentials. Run baseline tests and web build.

Phase 1 — Backend foundation: Docker Compose, NestJS modules, Prisma/PostgreSQL, Redis, config validation, Swagger, CI, health checks, session security and ownership tests.

Phase 2 — Instagram OAuth and import PoC: real professional account, tester access, refresh, pagination, fields and fallbacks; document current API limits. Test one photo, carousel and Reel publishing early on an explicitly authorized test account; do not publish real content without confirmation.

Phase 3 — PWA shell and cloud planner: reuse profile UI; manifest/service worker; authenticated API, uploads, editor, crops, reorder, virtual pin/archive, Highlights, calendar and settings.

Phase 4 — Publishing worker: durable schedules, publish-now, retries, cancellation, reconciliation, notification history and optional push. Test restart, race conditions and ambiguous responses.

Phase 5 — Deploy private beta; invite three friends after Meta access is confirmed. Observe each planning three posts without coaching; record friction, time to completion, errors and feedback with consent. Fix blockers and repeat tests.

Phase 6 — Public launch gates: review/permissions, compliant brand, privacy/deletion, production security, monitoring, restore drill, mobile/browser testing and cost review. Release v1.0 only after gates pass.

## 14. Acceptance checklist

- HTTPS link works without installation; optional home-screen installation; mobile and desktop layouts, accessible touch/keyboard controls.
- Instagram login required; separate users cannot access each other's records, media, jobs or cache. Token expiry/reconnect and logout tested.
- Three-column 3:4 grid; carousel first slide, Reel cover; imported/planned distinction; system theme; unsupported fields manually configurable.
- Media, crops, covers and plans survive browser restart and synchronize across devices. No full offline editing; connection loss is explicit.
- Reorder only in explicit mode; Done/Cancel; date swaps update calendar and jobs atomically; no silent date changes. Simulated imported order flagged; max three pins; archive/restore.
- Calendar and publishing use original timezone, including travel and DST. Phone-off publishing verified.
- Immediate and scheduled photo/carousel/Reel publishing tested with permitted accounts; failed, cancelled, rescheduled and ambiguous jobs handled without duplicates.
- Imported media fallback, pagination and manual reconciliation tested; Highlights remain virtual.
- Notifications show real success/failure; denied push permission does not block publishing.
- Server restart and queue loss recovery, backups and restoration, quota handling, upload failure, security isolation and account deletion tested.
- No secrets in client, repository, logs or exports; no unlicensed assets in shared builds.

## 15. Security, privacy and operations

Proposed implementation defaults: HTTPS everywhere; secure HttpOnly session cookies, SameSite and CSRF protection appropriate to OAuth flow; OAuth state validation and PKCE where supported; strict redirect allowlist; session rotation and expiry. Enforce ownership server-side on every query, mutation and signed URL. Encrypt Instagram tokens at rest using authenticated encryption and keys outside database; rotate keys and redact logs. Least privilege, rate limiting, input validation, dependency scanning and secret management. PostgreSQL/Redis not publicly exposed. Restrict admin access; avoid sensitive data in telemetry.

Document GDPR-relevant data handling, retention, subprocessors, access/deletion requests, Meta deauthorization and data deletion callback/instructions as required. Delete account data, objects, credentials and jobs with documented backup expiry; prevent future publishing immediately. Verify obligations before public release. Never collect Instagram passwords.

## 16. Hosting and deployment

Beta preference: near-zero cost. Cloudflare Pages for static PWA, Cloudflare DNS/TLS, Oracle Cloud Always Free VPS if capacity and terms permit, R2 for media, GitHub Actions for CI. Docker Compose on one VPS for API, worker, PostgreSQL and Redis. Use persistent volumes, restricted firewall, reverse proxy, HTTPS API, health checks, uptime/error alerts and encrypted offsite backups. Verify ARM image compatibility. Free capacity, quotas and idle reclamation are risks; free tier is not a reliability guarantee. Set usage alerts and spending limits where available. If unavailable or unreliable, use paid Hetzner or equivalent VPS; prior rough estimate 6–19 EUR/month for paid setup is not a quote. Verify actual region, prices, domain and storage usage before purchase. Public launch requires reliable hosting and tested recovery, not necessarily a particular vendor.

## 17. Validation gates and decision log

Agreed 16 Dec: PWA first; mandatory Instagram OAuth; one profile per user initially; online-first cloud source of truth; automatic publishing in private beta; three friends; approved stack in §10; modular monolith; native stores and advanced planning deferred; low-cost hosting preference. Earlier grid, crop, timezone, Highlights and reconciliation decisions remain unless explicitly superseded here.

Outstanding validation (not blockers to starting foundation): current local code audit; Meta tester access and review/business verification requirements; supported API fields and limits, publishing formats, crop/cover/location capabilities; browser compatibility; free VPS availability; storage quotas/retention and backup targets; public name/domain and asset licences. Security mechanisms, outbox, upload strategy and operational details in this document are proposed engineering defaults, not separately approved product decisions.

## 18. Naming and handoff instructions

InstaWise is a working name only. Before public sharing/review, verify Meta brand rules and select compliant independent branding. Keep neutral bundle ID com.kalenderov.feedplanner, scheme feedplanner:// for future native builds, and one brand config value; avoid brand-dependent data keys. Existing repository instawise and @instawise/* may remain until rename. Do not ship Instagram logos or unlicensed fonts. Use HTTPS links for PWA.

Development agent: treat this as the replacement for docs/SPECS.md v0.3; preserve existing work, inspect actual local repository first, report discrepancies and propose incremental changes. Do not rewrite working UI or upgrade dependencies without reason. Do not treat the 4 Dec commit d2710c3 as current: PROJECT_STATUS.md explicitly excludes the local working tree. User reports a newer token integration, not independently verified. Update project status after each phase, record tests and unresolved issues. Do not expose credentials, deploy paid resources or publish test content without appropriate authorization. Ask only for decisions that materially affect scope or block progress.

## 19. Audit findings and open questions (added 16 Dec 2026)

Added after the Phase 0 code audit. Sections 1–18 above are the v0.4 text as supplied and are unchanged. Details: `PROJECT_STATUS.md` (current state) and `docs/IMPLEMENTATION_PLAN.md` (phases). Items below are open until Stefan decides; record each answer in the relevant section, in this table and in the decision log below. **Decided 16 Dec 2026:** OQ-11, OQ-12, OQ-13, OQ-15, OQ-19, OQ-21, OQ-24, OQ-26 (see §19.3). The others keep their proposed default until Phase 2 results or a decision.

### 19.1 Conflicts with the Instagram publishing API (Meta docs read 16 Dec 2026, not yet tested on a real account)

| ID | Spec says | Meta documentation says | Proposed default |
|---|---|---|---|
| OQ-11 | Feed crop aspects 4:5, 1:1, 1.91:1 **and 3:4** (§5) | Published images must be within **4:5 to 1.91:1**; 3:4 (0.75) is outside that range | **Decided:** 3:4 is preview only until Phase 2 proves otherwise; block publishing a 3:4 feed crop with a clear message (or auto-switch to 4:5 with confirmation) |
| OQ-12 | Carousel limit follows Instagram (§5); `instagramLimits.json` has 20 | API carousels: **max 10** children; Reels cannot be carousel items | **Decided:** more than 10 items is preview only; publishable carousels max 10 |
| OQ-13 | Location is free text (§5) | API takes `location_id` (a Facebook Page ID with location data); not supported on carousel items | **Decided:** location is preview only until proven to work with Instagram Login |
| OQ-14 | Reel length follows Instagram; config has 180 s | API Reels: 3 s – 15 min, MP4/MOV, max 300 MB, 23–60 fps | Use API values once tested in Phase 2 |
| OQ-15 | Grid crop adjustable for photos (§5); config `photoGridCropAdjustable: true` | No API parameter for a photo's 3:4 grid thumbnail; Reels have `cover_url` / `thumb_offset` | **Decided:** photo/carousel grid crop is preview only; published result is center (existing §5 fallback) until Phase 2 proves otherwise |
| OQ-16 | Publishing limit "historical 50/24h" (§12) | Same page says **100** (rate-limit section) and **50** (carousel section) | Read `content_publishing_limit` at runtime; never hard-code |
| OQ-17 | Three friends via "permitted Meta tester roles" (§2) | Standard Access works for accounts with a role on the app; serving accounts you do not own appears to need Advanced Access via App Review (privacy policy URL, screencast per permission) | Verify in Phase 2 that the friends can log in as app testers in development mode before inviting them |
| OQ-18 | Video publishing (§12) | Resumable upload is documented only for Facebook Login apps; Instagram Login publishes from a public `video_url` | Presigned R2 URL with enough lifetime; test early in Phase 2 |

### 19.2 Internal gaps in v0.4

| ID | Gap | Proposed default |
|---|---|---|
| OQ-19 | "Cancellation returns to draft" (§7), but `draft` meant "no date" and dates must never be silently removed (§4) | **Decided:** cancel asks for confirmation, then the post becomes a draft and moves to the undated group |
| OQ-20 | Can a dated post be published manually (reminder-style), or does every date mean auto-publish? v0.3 local reminders are gone | Every date means auto-publish; Mark as published stays for posts published outside the app |
| OQ-21 | Mandatory Instagram login and no manual profile mode (§1), but development and automated tests need data without a real account | **Decided:** dev-only fixture login behind a server flag that is off in production; existing mock data becomes test fixtures |
| OQ-22 | Separate PWA host (Cloudflare Pages) and API host (VPS) with HttpOnly cookies (§15, §16) | Both on subdomains of one own domain from Phase 2 (OAuth redirect and same-site cookies need it); domain choice depends on the brand decision (§18) |
| OQ-23 | "MVP" is still used in §4–§6 although releases are now v0.5 beta / v1.0 | Read "MVP" as "v0.5 private beta" |
| OQ-24 | Repository layout for the backend (§10 says modular monolith, not where it lives) | **Decided:** same repository; Expo app stays at the root, backend in `server/`; shared pure domain code extracted to a workspace package when the backend first needs it |
| OQ-26 | §8 says "Instagram API with Instagram Login"; since late October 2026 Meta gives new apps only Unified login (Facebook Login for Business with a configuration ID) | **Decided:** sign in through Unified login; Graph API at graph.facebook.com with the Instagram account ID; permissions `instagram_basic`, `instagram_content_publish` from the login configuration |
| OQ-25 | Server-side HEIC conversion: common image libraries ship without HEIC decoding | Convert in the browser where supported (Safari); verify a server converter in Phase 2 before relying on it |

### 19.4 Phase 4 publishing defaults (implemented 19 Dec 2026, engineering defaults per §17)

These fill gaps in §7 and §12 without changing product scope. Stefan can overturn any of them.

| ID | Topic | Default implemented |
|---|---|---|
| PD-1 | Outbox (§12.2) | PostgreSQL is the queue of record: a worker sweep every few seconds picks due scheduled posts and unfinished attempts. Redis/BullMQ only wakes the worker early; losing Redis delays work, it never loses it |
| PD-2 | Serialization (§12.6) | One active publish per Instagram account, claimed atomically in a transaction. Equal scheduled times: created first, then by ID |
| PD-3 | Cancel (§7) | Allowed while scheduled or failed. Once the worker has claimed the post (state `publishing`) cancel is refused, because an external request may have started |
| PD-4 | Publish now (§7) | After confirmation the scheduled time becomes "now" in the post's timezone, so grid order and calendar stay consistent |
| PD-5 | Retry (§7) | Retry keeps the date; a date already in the past means "as soon as possible". Transient errors retry automatically up to 5 times with exponential backoff; quota errors wait for the quota window |
| PD-6 | Ambiguous response (§12.5) | The time of the publish call is saved before it is sent. If the answer is lost, the worker checks the container status and the account's recent media before retrying. Still unknown after several checks: `needs manual resolution` with a notification, never a blind republish |
| PD-7 | Reconciliation (§8) | A planned post published by the app replaces its imported duplicate. A post published outside the app is matched on import by caption, type/child count, a 36 h window and an image hash for posts without caption. Unclear matches ask the user; a post with a pending match is not auto-published until resolved |
| PD-8 | Disconnect (§9) | Disconnect or Meta deauthorization turns scheduled posts into `failed` with an explanation; dates are kept and nothing resumes on reconnect until the user presses Retry |
| PD-9 | Media | Publish-ready JPEG derivatives (feed crop applied, max 1440 px) are generated server-side and stored as derivatives; Meta gets a short-lived signed URL (6 h) |
| PD-10 | Notifications (§7) | In-app history for success, failure, needs attention, overdue (10 min late), reconnect needed and match confirmation. Web Push only with VAPID keys configured and the user's consent; push payloads carry no captions or tokens |
| PD-11 | Carousel limit | Meta docs read 19 Dec now say up to 20 children; the app keeps 10 (OQ-12) until verified on a real account |

### 19.3 Decision log additions

| Date | Decision | Reason |
|---|---|---|
| 2026-12-16 | v0.4 replaces v0.3: PWA first, mandatory Instagram OAuth, multi-user, NestJS/PostgreSQL/Prisma/Redis/BullMQ/R2 backend, automatic publishing in private beta | Stefan's product decision of 16 Dec 2026 |
| 2026-12-16 | Existing Expo app, domain logic, UI and tests are kept and adapted, not rewritten | Spec §10, §18 and Stefan's instruction |
| 2026-12-16 | Client SQLite (step 3) is not kept as a store of record; its schema informs the Prisma schema | Spec §10: PostgreSQL is authoritative; no second authoritative database |
| 2026-12-16 | Instagram Sans is no longer planned; system font stays (font files were never added) | Spec §10: no unlicensed fonts in shared builds |
| 2026-12-16 | Implementation plan (`docs/IMPLEMENTATION_PLAN.md`) approved; Phase 1 starts | Stefan |
| 2026-12-16 | Cancelling a scheduled post: confirm, then draft in the undated group (OQ-19) | Stefan; no silent date changes elsewhere |
| 2026-12-16 | Dev-only fixture login with demo data, off in production (OQ-21) | Stefan; development and tests need data without a real account |
| 2026-12-16 | Backend lives in the same repository under `server/` (OQ-24) | Stefan |
| 2026-12-16 | Instagram sign-in uses Meta's Unified login instead of Instagram Login (OQ-26); §8 reads "Unified login" where it says "Instagram Login" | Stefan; the Meta app offers only Unified login and Instagram Login answered "Invalid platform app" |
| 2026-12-16 | 3:4 feed crop, carousels over 10 items, location and photo grid crop are preview only until verified on a real account (OQ-11, 12, 13, 15) | Stefan; matches current Meta docs, avoids promising unpublishable results |
| 2026-12-19 | Phase 4 publishing worker built with the engineering defaults PD-1..PD-11 (§19.4) | Spec §12 and §17: implementation defaults, open to Stefan's review |
