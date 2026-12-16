# InstaWise — Project status

**Audit date:** 16 December 2026
**Purpose:** synchronise context between the development agent and the planning agent before the product specification is updated for the new requirements in `Instawise_Handoff_Plan.md` (16 Dec 2026).
**Scope of this audit:** documentation and analysis only. No application code, dependencies or architecture were changed.

## 0. Audit baseline and how to read this document

| Item | Value |
|---|---|
| Code audited | Commit `d2710c3` "Add Expo app with static profile screen and 3:4 grid" (4 Dec 2026), on top of `e7723af` "Add project spec and CLAUDE.md" |
| Specification | `docs/SPECS.md` v0.3 (5 Dec 2026), the agreed product baseline |
| New requirements | `Instawise_Handoff_Plan.md` (16 Dec 2026), not yet part of the spec |
| Not inspected | The working copy on Stefan's PC (`C:\Users\stefa\Desktop\instawise`). Any local, uncommitted or unpushed changes made after 4 Dec are not reflected here |

**Important repository finding.** Until this audit, GitHub `main` contained only `CLAUDE.md` and `docs/SPECS.md`. The application code (commit `d2710c3`) existed only as a git bundle handed to Stefan on 4 Dec, because pushing from the cloud environment was blocked at that time. This document is committed on top of `d2710c3`, so the branch that carries it also brings that code to GitHub for the first time.

Labels used throughout:

- **[Verified]** — read in the code and, where stated, checked by running it during this audit.
- **[Verified earlier]** — checked in a previous session (4 or 14 Dec) but not re-run today.
- **[Not verified]** — assumption or unchecked claim.
- **[Planned]** — specified in `docs/SPECS.md` but not implemented.
- **[New]** — requirement from the 16 Dec handoff plan, not yet in the spec.

What was actually run today: `npm test` (5 of 5 tests pass, Node 22.23). Type check, lint, web build and native builds were **not** re-run, because that requires installing dependencies, which this task excluded.

---

## 1. Project overview

**Purpose (per spec v0.3).** A personal mobile app for photographers to preview and plan an Instagram profile before publishing: a faithful copy of the profile with planned posts mixed into a 3-column 3:4 grid, so the next ~9–15 posts can be judged for composition and colour. It is a planner, not a social network. Initially for Stefan, possibly his brother.

**Scope agreed for v1.0 MVP (spec §2).** iOS + Android from one codebase; Instagram import read-only; manual profile mode; planned photos/carousels/Reels with non-destructive crops; context menus, reorder mode, virtual pin/archive; Highlights editing; captions, hashtags, location, dates; calendar; local persistence and offline editing; local reminders; reconciliation of manually published posts; settings; automatic light/dark theme.

**Explicit Non-goals for MVP (spec §2).** No automatic publishing; no writes to Instagram; no cloud sync and no own user accounts; no Stories; no filters/editor; no social interaction.

**Where the project actually is.** Spec step 2 of 7 (§13) is done: a static profile screen with mock data. Step 1 (Meta app, Creator account, token, PoC checks) has no recorded outcome. Steps 3–7 have not started.

**Direction change (handoff plan, 16 Dec).** The product is moving from a personal native app to a **public, multi-user PWA** with Instagram OAuth, a backend and automatic publishing. Several of these items are listed as Non-goals or deferred in spec v0.3 (see §7 and §13).

---

## 2. Technology stack

All versions from `package.json` / `package-lock.json` at `d2710c3` **[Verified]**.

| Area | Package | Version | Status in code |
|---|---|---|---|
| Framework | `expo` | ~58.1.1 (SDK 58) | Used |
| Runtime | `react-native` | 0.88.1 | Used |
| UI library | `react` / `react-dom` | 19.3.0 | Used |
| Web renderer | `react-native-web` | ~0.21.4 | Used for `expo start --web` |
| Navigation | `expo-router` | ~58.0.34 | Used (one route), typed routes on |
| State | `zustand` | ^5.1.0 | Used (static store, no actions) |
| Database | `expo-sqlite` | ~58.0.18 | **Installed, not used** (planned for step 3) |
| Images | `expo-image` | ~58.0.19 | Used for grid, avatar, highlights |
| Fonts | `expo-font` | ~58.0.12 | Used; font map currently empty |
| Icons | `@expo/vector-icons` | ^15.1.1 | Used (temporary, Ionicons + MaterialCommunityIcons) |
| Gestures | `react-native-gesture-handler` | ~3.3.0 | **Installed, not used** |
| Animation | `react-native-reanimated` / `react-native-worklets` | 4.7.1 / 0.13.0 | **Installed, not used** |
| Layout | `react-native-safe-area-context` / `react-native-screens` | ~5.11.1 / ~4.30.1 | Used |
| Other Expo | `expo-constants`, `expo-linking`, `expo-splash-screen`, `expo-status-bar`, `expo-system-ui` | ~58.0.x | Used by router/splash/theme |
| Language | `typescript` | ~6.0.3, `strict: true` | Used |
| Tests | Node built-in `node:test` with `--experimental-strip-types` | Node ≥ 22.6 | 5 unit tests |

Not present: expo-image-picker, expo-video, expo-file-system, expo-notifications, expo-secure-store, expo-media-library, any HTTP client, any backend, CI configuration, ESLint config file (`npm run lint` would run Expo's lint setup on first use), Prettier, E2E tests.

Scripts: `start`, `android`, `ios`, `web`, `typecheck` (`tsc --noEmit`), `test`, `lint`.

---

## 3. Current architecture

### Folder structure [Verified]

```
app.config.ts            Expo config (neutral IDs, brand name from brand.json)
src/
  app/                   Expo Router routes
    _layout.tsx          Root: fonts, splash, SafeAreaProvider, ThemeProvider, Stack
    index.tsx            The only screen: Profile
  components/profile/    ProfileTopBar, ProfileHeader, Highlights, ProfileTabs, PostGrid, EmptyTab
  config/brand.json      Single place for the display name "InstaWise" (spec §18)
  domain/                Pure TypeScript, no React Native imports
    types.ts             Domain model (Profile, MediaAsset, Post, GridVariant, Highlight)
    grid.ts              Grid ordering rules (spec §4) and thumbnail selection
    grid.test.ts         Unit tests
  mock/                  Mock profile, highlights, posts and bundled placeholder images
  store/plannerStore.ts  Zustand store, initialised from mock data
  theme/                 tokens.ts, ThemeProvider.tsx, AppText.tsx, fonts.ts
assets/
  images/                App icon, splash, favicon (Expo defaults)
  mock/                  19 generated placeholder JPEGs (~250 KB)
  fonts/README.md        Instructions; Instagram Sans files are git-ignored
docs/SPECS.md            Product specification v0.3
```

### Data flow [Verified]

```
mock/profile.ts + mock/assets.ts
        │ (static initial state)
        ▼
store/plannerStore.ts  (Zustand; read-only, no actions)
        │ selectors in ProfileScreen
        ▼
domain/grid.ts  orderProfileGrid() / orderReelsTab()   (memoised)
        │
        ▼
components/profile/*  (presentational; props only)
```

- **State management:** one Zustand store holding `profile`, `highlights`, `posts`, `assets` (by ID) and one `gridVariant`. There are no actions or setters; nothing in the UI mutates state. Local UI state (`tab`) uses `useState`.
- **Storage:** none. Everything is in memory and rebuilt from mock data on start. `expo-sqlite` is registered as a config plugin but never imported. Database name `feedplanner.db` is specified (§18) but not created.
- **Media:** only bundled `require()` assets. `MediaAsset.source` is typed as `number | string` so later local file URIs can be used.
- **API integrations:** none. No network calls exist in the code.
- **Theme:** `ThemeProvider` follows `useColorScheme()`; tokens hold light and dark palettes. No manual switch (spec §9).
- **Domain model vs spec §10.** Implemented subset: `Profile`, `MediaAsset`, `Post`, `GridVariant`, `Highlight`. Missing: `Reminder`; `Post` lacks `hashtags`, `location`, `feedCrop`, cover frame time; `GridVariant` lacks ordered overrides for imported posts (Reorder simulation, OQ-4) and a "simulated layout" flag. `GridCrop` has `focusX/focusY/scale`, but `scale` is not used when rendering.

---

## 4. Implemented features [Verified in code]

1. **Expo project scaffold** with neutral identifiers: bundle ID / package `com.kalenderov.feedplanner`, slug and URL scheme `feedplanner`, brand name only in `src/config/brand.json` (spec §18). Package name `@instawise/app`.
2. **Profile screen in manual mode** (`src/app/index.tsx`) with mock data for `stefan.photo`:
   - Top bar: "+" (new post) and hamburger menu icons, username with chevron.
   - Header: avatar, display name, posts/followers/following counts (compact formatting such as 12.5K / 1.2M), category, biography, first link plus "and N more", "Edit profile" and "Share profile" buttons.
   - Highlights row: horizontal scroll, circular covers, titles, "New" item.
   - Tabs: Posts / Reels / Tagged, with active underline and accessibility roles.
3. **Three-column 3:4 grid** (`PostGrid.tsx`): cell height = width ÷ 0.75, 2 px gaps, `contentFit="cover"` center crop. If a post has `gridCrop`, its focus point is applied via `contentPosition`.
4. **Thumbnail rules** (`thumbnailAssetId`): carousel = first slide, Reel = cover asset if set, else first media item.
5. **Grid ordering rules** (`orderProfileGrid`, spec §4): pinned (max 3, in pin order) → unscheduled planned (manual order) → scheduled planned (newest date first) → imported (hand-corrected original order if set, else newest `timestamp` first). Hidden: archived posts, removed and published planned posts, imported Reels with `isSharedToFeed = false`.
6. **Reels tab** (`orderReelsTab`): all Reels including non-feed ones; planned before imported; newest first.
7. **Grid badges:** pin (rotated), carousel, Reel. A pinned post shows only the pin badge.
8. **Planned-post marker:** label at bottom-left of each planned cell with clock icon and date/time formatted in the post's own IANA timezone (`en-GB`, e.g. "12 Dec, 19:00"), or calendar icon + "No date" for drafts (spec §4, OQ-2; §7, OQ-6).
9. **Tagged tab empty state:** "Photos of you" / "Not available from Instagram" (decision of 5 Dec).
10. **Automatic light/dark theme** with tokens extracted from the Figma Instagram UI Kit 4.0 (colours, spacing, radii, type scale).
11. **Font pipeline for Instagram Sans** with system-font fallback. The font files are git-ignored (public repo, licence) and the `require` lines in `src/theme/fonts.ts` are commented out, so **the app currently always renders the system font**.
12. **Splash screen** held until fonts are resolved; light/dark splash colours.
13. **Web preview** constrained to a 430 px phone-width column.
14. **Unit tests** for the ordering and thumbnail rules: 5 tests, **all passing (run 16 Dec 2026)**.

Earlier verification (not re-run today): on 4 Dec, TypeScript, web export and an Android bundle were reported to build without errors, and light/dark screenshots were produced (`step2/profile-light.png`, `step2/profile-dark.png` in project files) **[Verified earlier]**. On 14 Dec the dev server ran on Stefan's PC and the profile loaded in a desktop browser without errors; iOS/Android bundles compiled, but the app was not opened on a physical phone **[Verified earlier]**.

---

## 5. Partially implemented features

| Feature (spec ref) | What exists | What is missing |
|---|---|---|
| Manual profile mode (§2, §3) | Data model with `fieldSources` (api/manual) and `instagramAccountId: null`; mock profile rendered | Any form to enter or edit profile fields; persistence; "local" marking in Settings |
| Grid ordering (§4) | Pure ordering function + tests | Reorder mode, drag and drop, overrides for imported posts, "simulated layout" indicator, "Restore original order", one-time manual correction UI |
| Pinning / archive (§4) | `pinnedPostIds`, `archivedPostIds` honoured when rendering; max 3 enforced by slicing | UI to pin/unpin/archive; prompt when pinning a 4th; Settings › Archive |
| Grid crop (§5) | `GridCrop` type; focus point applied to thumbnail | Editor (pinch/pan), `scale` support, feed crop entirely |
| Highlights (§6) | Display with covers and titles; "New" tile | Create/edit/remove/reorder; tile is not interactive |
| Reels tab (§3, §8) | Ordering + display | Video playback, cover selection |
| Domain model (§10) | 5 of 6 entities, partial fields | `Reminder`, hashtags, location, feed crop, cover frame time, imported-order overrides |
| Fonts (§10) | Loader + fallback | Font files and uncommented `require` lines (local only by design) |
| Icons (§10) | Temporary vector icons | Own icons drawn after the UI Kit (no Instagram logos) |
| SQLite (§10) | Package + config plugin | Schema, migrations, repository layer, hydration of the store |

---

## 6. Pending features [Planned, not started]

From spec v0.3 (steps 1, 3–7 of §13):

- **Step 1 – Instagram PoC:** Creator account conversion, Meta app in development mode, Dashboard long-lived token, real import, all PoC checks (OQ-9/OQ-10). No results recorded anywhere in the repo.
- **Step 3:** SQLite persistence and migrations; durable app-owned media copies; post editor (single/carousel/Reel), feed crop + grid crop, cover selection; HEIC → JPEG; Live Photo still; limited photo access; large-video handling; Instagram limits in one config file.
- **Step 4:** Profile/media import via `graph.instagram.com`, field-drop retry, `media_url` fallbacks, pagination, immediate media caching, offline cache, token storage in secure storage and refresh.
- **Step 5:** Long-press context menu; Reorder mode with Done/Cancel; pin/unpin with 4th-pin prompt; archive/restore; reconciliation (caption → time → type/children → image hash), `published_pending_match`, Mark as published / Remove from plan.
- **Step 6:** Highlights editing; Calendar as main screen; local notifications with deep link (`feedplanner://`), timezone policy, iOS 64-notification limit handling; Settings (account, manual fields, archive, calendar link, notifications, storage/cache, theme info).
- **Step 7:** Device testing, offline/restart, permission denial, token expiry, large media, sync failures.
- Post detail view ("View post"), caption copy for manual publishing, any second route.

---

## 7. Requirement changes and deviations

### 7.1 Decisions made during development (consistent with the spec)

| Date | Decision | Where |
|---|---|---|
| 4 Dec | Instagram Sans files are not committed (repo is public); system font fallback until added locally | `.gitignore`, `assets/fonts/README.md`, `src/theme/fonts.ts` |
| 4 Dec | Instagram Sans has no Semibold; Medium is used for the kit's Semibold styles | `src/theme/fonts.ts` |
| 4 Dec | Temporary `@expo/vector-icons` instead of own icons | components |
| 4 Dec | "Professional dashboard" block from the UI Kit omitted (not in spec) | — |
| 4 Dec | Planned posts get a visible date / "No date" label on the grid cell (realises OQ-2 marker and "imported vs planned clearly distinguishable", §14) | `PostGrid.tsx` |
| 4 Dec | Reels tab lists planned Reels before imported ones | `grid.ts` |
| 4 Dec | Tests use Node's built-in runner instead of Jest | `package.json` |

### 7.2 Small gaps between code and spec (not decisions, just not done yet)

- The calendar-style "local time hint" when the post timezone differs from the device timezone (§7) is not shown on grid labels.
- UI strings are hard-coded English ("posts", "No date", "Edit profile"); no i18n. The spec does not require localisation.
- `mediaCount` in the header is a manual number and is not tied to the actual post count.

### 7.3 New requirements (handoff plan, 16 Dec) that change the spec [New]

| New requirement | Spec v0.3 position | Nature of change |
|---|---|---|
| PWA via HTTPS link as main access path | iOS + Android native via Expo; web only as a preview; Expo Go / dev builds (§10) | Change of primary platform |
| Instagram OAuth for real users | PoC uses Dashboard tokens for testers only; in-app OAuth deferred until a minimal backend exists (§8, §10) | Brings deferred work forward |
| Multiple independent users, data isolation, logout | "No user accounts of our own", "no cloud sync" (Non-goals, §2); single user | Conflicts with Non-goals |
| Secure backend storing tokens | "No backend for PoC" (§10) | New component |
| Publish now / scheduled automatic publishing | Non-goal for MVP; "Later releases", not committed to v1.1 (§2, §12) | Conflicts with Non-goals |
| Status set draft / scheduled / publishing / published / failed | `draft / scheduled / published_pending_match / published / removed` (§10) | Enum change; reconciliation role changes |
| Notifications for confirmation or failure instead of manual-publish reminders | Local reminders that open the post for manual publishing (§7) | Purpose and mechanism change |
| Server-side durable media storage | Local-only media, no paid cloud storage (§10) | New infrastructure and cost |
| Public release to three friends, later public | Personal use, Meta app in development mode with testers (§8) | Requires App Review / access level, privacy policy, data deletion |
| Check name and branding before public release | InstaWise kept with known brand risk for private use (§18, OQ-8) | Risk becomes blocking for public release |

---

## 8. UI/UX implementation

**Screens [Verified]:** one route, `/` (Profile). No Calendar, Settings, post editor, post detail or onboarding screens.

**Navigation:** Expo Router `Stack` with headers hidden. No tabs and no deep-link handlers beyond Expo Router defaults. Typed routes enabled.

**Components:** `ProfileTopBar`, `ProfileHeader` (+ `Stat`), `Highlights`, `ProfileTabs`, `PostGrid` (+ `TypeBadge`), `EmptyTab`, and the themed `AppText`.

**Interactions that work:** switching Posts / Reels / Tagged tabs; vertical scroll; horizontal Highlights scroll; OS theme switching.

**Interactions that look tappable but do nothing:** "+" new post, hamburger menu, username chevron, "Edit profile", "Share profile", Highlights "New", every grid cell (no press or long-press handler).

**Design system:** tokens in `src/theme/tokens.ts` (colours light/dark, spacing 0–32, radii, border widths, type scale Title1 21 → Caption1 10, grid 3 columns / 2 px gap / 3:4). Typography renders with line-height 1.25 × size (the kit specifies 100 %).

**Accessibility:** tabs have role, label and selected state; top-bar buttons have labels; grid cells have no accessibility labels.

**Visual reference:** Instagram UI Kit 4.0 (Figma) and an unofficial design-system site. Licences of both are **not verified** (spec §10).

---

## 9. Instagram integration

**Current implementation: none [Verified].** No authentication, token handling, secure storage, HTTP client or API calls exist in the code. No Meta app ID, secrets or tokens are present in the repository (searched; none found).

**Spec v0.3 plan [Planned]:**

- API: Instagram API with Instagram Login (`graph.instagram.com`), read-only.
- Accounts: professional (Creator or Business) only; Personal accounts must be converted.
- Tokens (PoC): long-lived 60-day token generated in the App Dashboard per tester, kept in secure storage, refreshed via `refresh_access_token` (token ≥ 24 h old, not expired; no app secret needed).
- Profile fields: `username`, `name`, `biography`, `website`, `profile_picture_url`, `followers_count`, `follows_count`, `media_count`, `account_type`.
- Media fields: `id`, `media_type`, `media_product_type`, `media_url`, `thumbnail_url`, `permalink`, `timestamp`, `caption`, `is_shared_to_feed`, `children`.
- Not available from the API: Highlights, category, multiple links, pinned state; Tagged tab to be verified.

**Open PoC facts (OQ-9, OQ-10):** whether `media_product_type` is returned with Instagram Login; whether API order equals profile order; Tagged data; whether grid crop can be adjusted at publish time; exact format/carousel/video limits. All fallbacks are decided; no results recorded yet.

**Publishing facts relevant to the new requirements** (Meta Content Publishing docs, read 16 Dec 2026; re-verify before implementation) [Not verified on a real account]:

- Permissions with Instagram Login: `instagram_business_basic` + `instagram_business_content_publish`.
- Flow: create container (`POST /<IG_ID>/media` with `image_url` or `video_url`) → for carousels, a parent container with `media_type=CAROUSEL` and `children` → `POST /<IG_ID>/media_publish` with `creation_id`. Containers expire after 24 h; check `status_code` (Meta suggests polling at most once per minute for up to 5 minutes).
- **Media must be on a publicly accessible URL at publish time** → server-side media hosting is required.
- **Images: JPEG only.** (Spec already converts HEIC to JPEG; PNG would also need conversion.)
- Carousels: up to 10 items (images, videos or mix).
- Rate limit: the page states both 100 and 50 API-published posts per 24 h in different sections; the spec records 50. Query `content_publishing_limit` at runtime instead of hard-coding.
- Resumable upload (`rupload.facebook.com`) is documented for Facebook Login apps only; with Instagram Login, videos are published from a public `video_url`.
- Access level / App Review for users who are not app roles must be confirmed. Public use by non-tester accounts will almost certainly need Advanced Access via App Review, which in turn needs a privacy policy URL, data-deletion handling and possibly business verification **[Not verified]**.

---

## 10. Platform support

| Platform | Status | Evidence |
|---|---|---|
| Android | Bundle compiled on 4 Dec and 14 Dec; not run on a device or emulator | [Verified earlier] |
| iOS | Bundle compiled on 14 Dec; not run on a device; no iOS build/distribution path chosen | [Verified earlier] |
| Web (desktop browser) | Profile renders at `localhost:8081` (14 Dec); `web.output: 'single'` (single-page app) | [Verified earlier] |
| Web (mobile browser) | Not tested | [Not verified] |
| PWA | **Not implemented**: no web manifest, no service worker, no install instructions, no offline caching, no HTTPS deployment, no hosting | [Verified] |

Web-specific notes:

- `react-native-web` renders the current screen; `expo-image` and vector icons work on web (seen 14 Dec).
- The fixed 430 px column suits phones but there is no responsive layout for tablets/desktop beyond centring.
- `expo-sqlite` on web uses a WebAssembly SQLite build and requires `Cross-Origin-Embedder-Policy: credentialless` and `Cross-Origin-Opener-Policy: same-origin` headers (dev server middleware and production hosting), plus `wasm` in Metro `assetExts`; some APIs are unsupported on web (Expo docs, read 16 Dec). These headers can interfere with loading cross-origin images (for example Instagram CDN URLs) and must be tested.

---

## 11. Technical debt and known issues

1. **Code was not on GitHub** before this branch (see §0). Stefan's PC may hold a different state.
2. **Installed but unused dependencies:** `expo-sqlite`, `react-native-gesture-handler`, `react-native-reanimated`, `react-native-worklets`. Harmless now; they add bundle size on web.
3. **Store has no actions** and is seeded from mock data. Replacing mock data with a persistence layer is the first structural task.
4. **No persistence and no media pipeline** — the core of the MVP is still ahead.
5. **`GridCrop.scale` ignored** when rendering; focus is applied as `contentPosition` percentages, which only approximates a real pan/zoom crop.
6. **Ordering uses `scheduledAt` regardless of `status`**; a planned post in `published_pending_match` stays visible in its scheduled slot (probably intended until matched, but not specified or tested).
7. **Invalid dates** in `byTimeDesc` (`Date.parse` → `NaN`) would produce unstable sort order; no validation.
8. **Hard-coded UI strings** in English inside components; no i18n layer. Brand name correctly isolated.
9. **No-op buttons** look interactive (see §8).
10. **Fonts:** app always uses the system font until Stefan adds the files locally; for a public web deployment Instagram Sans cannot be bundled without a licence (spec says re-check before any public release).
11. **Line height** 1.25 × size vs kit's 100 %; minor visual deviation.
12. **Testing:** only domain unit tests; no component, integration or E2E tests; no CI. `npm run lint` has no committed ESLint config.
13. **Tests rely on Node's `--experimental-strip-types`** (Node ≥ 22.6). Works on Node 22.23 today.
14. **Expo default assets** (icon, splash, favicon) are still placeholders.
15. **Design-reference licences** (Figma UI Kit, unofficial docs site) not verified.

No security issues found: no secrets, tokens or credentials in the repository; `.gitignore` excludes keys, `.env*.local` and native folders.

---

## 12. Current development status and recommended next steps

**Status:** spec step 2 of 7 complete. About 10–15 % of the v1.0 MVP is implemented, and that part is the visual shell plus the ordering logic. No user-facing editing, persistence or Instagram connection exists. Because so little is built, the cost of changing direction now is low.

**Recommended next steps:**

1. **Sync the repository.** Merge this branch (it contains `d2710c3` + this file) and confirm whether Stefan's local copy has newer changes that should be committed.
2. **Planning agent: update the spec** (handoff steps 2–4). Resolve the conflicts in §7.3 and §13 below explicitly: Non-goals, release split (what is v1.0 now), the new status enum, user model, hosting, costs and timeline. Record them in `docs/SPECS.md` §16/§17 (as required by `CLAUDE.md`) or in the new `PROJECT_SPEC.md` / `ROADMAP.md`, and state which document is the source of truth afterwards.
3. **Run the Meta PoC before building on assumptions:** for a non-tester Creator account, can the app obtain `instagram_business_content_publish`? What does App Review require for this use case? Publish one image, one carousel and one Reel from a public URL in development mode.
4. **Web/PWA spike before step 3:** confirm `expo-sqlite` on web with the COOP/COEP headers (or choose IndexedDB/OPFS directly), store a picked photo durably in the browser, test on iOS Safari both in-browser and installed to the home screen, and test drag and drop with touch on mobile web.
5. **Then continue with step 3** (persistence, media, editor) using a storage abstraction that works on web and native, so the PWA path is not blocked by native-only APIs.

---

## 13. Compatibility with the new requirements

### 13.1 Summary

| Area | Current fit | Size of change |
|---|---|---|
| UI shell and grid logic | Good — React Native Web already renders it; domain logic is pure TS | Small |
| Local data and media | Nothing built yet; spec assumes native filesystem + SQLite | Medium (design decision) |
| Notifications | Spec assumes local scheduled notifications | Large on web (needs push from a server) |
| Auth / multi-user | Spec says no own accounts, no backend | Large (new backend, new data model) |
| Automatic publishing | Non-goal; no infrastructure | Large (scheduler, media hosting, App Review) |
| Brand / legal for public release | Known risk, accepted only for private use | Blocking for public release |

### 13.2 PWA support

What carries over: Expo SDK 58 with `react-native-web`, Expo Router (supports web), `expo-image`, tokens and components, and all of `src/domain/`.

Conflicts and required changes:

- **Spec platform statement** (§2, §10: iOS + Android native) must be rewritten; native stores become a later option.
- **Web manifest, service worker, icons, HTTPS hosting.** Expo's web export does not produce a full PWA by default; a manifest and a service worker (for example Workbox) must be added and the export deployed to a static host that can set COOP/COEP headers if `expo-sqlite` is used **[Not verified for SDK 58]**.
- **Install on iOS:** Safari has no `beforeinstallprompt`, so the app must show "Share → Add to Home Screen" instructions per browser (firt.dev iOS PWA notes, read 16 Dec).
- **Storage:** browser storage can be evicted; iOS has a history of clearing script-writable storage for sites not used for 7 days unless installed to the home screen. Local-only plans and media (spec §8 "local data is authoritative") become risky on web → either request persistent storage and keep media small, or make the **server the source of truth** for plans and media. The new publishing requirement already needs server-side media, so a server-first model is likely simpler.
- **Media handling:** HEIC → JPEG conversion, video frame extraction and large files must work in the browser (canvas / WebCodecs / server-side conversion). iOS "limited photo access" and Live Photo rules become browser file-picker behaviour.
- **Reminders / notifications:** the web has no scheduled local notifications. On iOS, Web Push works only for PWAs installed to the home screen (iOS 16.4+). Notifications must therefore be sent from the backend as Web Push. The iOS 64-pending-notification limit and the OQ-6 timezone handling move to the server scheduler.
- **Drag and drop:** Reorder mode is not built yet; choose a library that supports touch on mobile web as well as native.
- **Deep links:** `feedplanner://` becomes HTTPS URLs on web (Expo Router supports both).
- **Fonts:** Instagram Sans cannot be shipped on a public website without a licence. The spec's decision was explicitly limited to private use.

### 13.3 Instagram OAuth

- Requires a **backend** for the code → short-lived token → long-lived token exchange (app secret must stay server-side, as the spec already states).
- Redirect URI must be HTTPS on a registered domain; on a PWA the flow is a normal browser redirect, which is simpler than native.
- Tokens are stored encrypted server-side, refreshed before 60-day expiry by a scheduled job, and revoked on disconnect.
- **Users who are not app roles** need the app to be Live with the required permissions approved (App Review, privacy policy URL, data-deletion callback or instructions, possibly business verification). Until approved, the three friends can only be added as Instagram testers in development mode **[Not verified]**.
- Friends with Personal accounts must convert to Creator or Business first; onboarding must explain this.
- The domain model gains a `User` and links `Profile` to it; `Profile.instagramAccountId` and per-field sources remain valid. Multi-account support (v1.1) partly moves forward.

### 13.4 Backend integration

Not present today. Needed for OAuth, token storage, scheduling, media hosting, Web Push and (if chosen) plan sync. Decisions for the planning agent:

- **Own user accounts** vs "Instagram login is the account" (simplest: the Instagram user ID identifies the user; spec Non-goal "no user accounts of our own" must be revised either way, because a server now stores per-user data).
- **Source of truth for plans:** server (sync across devices, survives browser eviction) vs local-first with sync. The spec's offline-editing requirement (§8, §14) must be restated.
- **Stack:** spec suggests Node.js/TypeScript; Supabase and Cloudflare R2 were listed as options only (§12). Costs are not estimated.
- **Security and privacy:** user data isolation, logout, account deletion, data retention, GDPR-style deletion on request (users are in the EU).

### 13.5 Automatic publishing

- **Non-goal in spec v0.3**; needs explicit approval to move into a release (CLAUDE.md rule).
- Needs: server-side scheduler with persistent jobs (works with the phone off), public media URLs at publish time, JPEG conversion, carousel ≤ 10 items, Reels via public `video_url`, container status polling, retries with idempotency (store `creation_id`; never publish the same plan twice), and quota checks via `content_publishing_limit`.
- **Status model:** replace or extend `draft / scheduled / published_pending_match / published / removed` with `draft / scheduled / publishing / published / failed` (+ probably `removed`). Reconciliation by caption/time/hash becomes a fallback for manually published posts only; auto-published posts get their media ID directly from the API.
- **Grid rules still hold:** scheduled date remains the single source of truth for order, which fits automatic publishing well.
- **Feature limits:** virtual pin/archive/reorder stay virtual; the API cannot pin. Grid crop selection at publish time (OQ-9) and Reel cover upload must be checked against the publishing API.
- **Spec constraint "No writes to Instagram of any kind"** must be removed for publishing.
- Notifications change purpose to "published" / "failed — action needed".

### 13.6 Public release and branding

- The name **InstaWise** combines "Insta" with an own brand, which Instagram's brand guidelines disallow; this was accepted only for private development-mode use (spec §18). It is likely to matter in Meta App Review and on a public domain. The neutral IDs (`com.kalenderov.feedplanner`, `feedplanner.db`, `feedplanner://`) and the single `brand.json` value keep a rename cheap.
- Instagram-styled UI, icons and Instagram Sans were chosen for a private app; public distribution needs own icons (already planned) and a licensed or replacement font.
- Required documents: privacy policy, terms, data-deletion procedure.

### 13.7 Open questions for the planning agent

1. Is the native app (Expo Go / stores) still a target for v1.0, or is v1.0 PWA-only?
2. Which data lives on the server (plans, media, profile cache) and is offline editing still required?
3. Is automatic publishing part of the first public release, or does the release start with reminders and add publishing later?
4. Do the three friends start as Meta app testers (development mode), or must the app pass App Review first?
5. Final product name and domain before any public link is shared?
6. Budget and hosting preferences for backend, database and media storage?
7. Does the spec stay in `docs/SPECS.md` (updated to v0.4) or move to `PROJECT_SPEC.md` + `ROADMAP.md`? `CLAUDE.md` currently names `docs/SPECS.md` as the source of truth.

---

## Sources used in this audit

- Repository: `docs/SPECS.md`, `CLAUDE.md`, all files under `src/`, `app.config.ts`, `package.json`, `README.md`, `.gitignore`, `assets/fonts/README.md` at commit `d2710c3`.
- Handoff plan: `Instawise_Handoff_Plan.md` (16 Dec 2026).
- Project history: development sessions of 4 Dec (step 2) and 14 Dec (app started on Stefan's PC).
- Meta, Content Publishing: https://developers.facebook.com/docs/instagram-platform/content-publishing/
- Expo SQLite (web setup): https://docs.expo.dev/versions/latest/sdk/sqlite/
- iOS PWA compatibility notes: https://firt.dev/notes/pwa-ios/
