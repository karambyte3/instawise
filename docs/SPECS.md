# Instagram Feed Planner — Project specification

**Status:** Planning / Proof of Concept • **v0.3** • 5 December 2026

**Product name:** InstaWise (see §18 for naming convention and brand risk)

> **v0.3 changes (5 Dec 2026):** all open product decisions resolved (OQ-1 to OQ-7, PoC fallbacks); consistency fixes (original order, `media_product_type` request handling, §1 goal wording); timezone acceptance criterion added; Instagram brand-guideline risk for the name recorded; InstaWise kept with rename-safe rules (neutral bundle ID, one config value, no brand in data) (OQ-8); Figma UI Kit and design-system references added (§10).

> **v0.2 changes (4 Dec 2026):** grid set to 3:4; publishing limit corrected to 50/24h; backend-free PoC token path added; API field coverage documented; Personal → Creator conversion made mandatory; `media_url` fallback and media caching added; ordering, pin limit, crop model and post status clarified; Calendar moved out of Settings; reconciliation signal order defined; manual mode, media handling, notification limit, Non-goals, Open questions, Decision log and naming convention added; product name set to InstaWise; §8 formatting fixed.

## 1. Product vision

A personal mobile application for photographers to preview and plan an Instagram profile before publishing. The primary goal is to evaluate the next upcoming posts (typically about 9, i.e. 3 grid rows), visual composition and colour consistency, while reproducing the complete Instagram profile as faithfully as possible. With 3:4 thumbnails a phone screen shows roughly 4 rows (about 12 posts). **The number 9 is only a guideline (decided, OQ-1):** there is no limit on planned posts and no special 9-post marker in the UI; the grid shows everything. Initially for personal use, potentially shared with a brother. This is a planner, not a replacement social network.

The app must be fully usable **without** an Instagram connection (manual profile mode); Instagram import is an enhancement, not a prerequisite.

## 2. Release roadmap

### v1.0 — MVP (agreed)

-   iOS and Android, one codebase; Instagram profile import and refresh.
-   Manual profile mode: profile, Highlights and pinned state can be entered by hand when not connected or when the API does not provide them.
-   Complete profile preview, three-column 3:4 grid, planned photos, carousels and Reels.
-   Media selection from device, cover selection, non-destructive crop and positioning.
-   Context menus, explicit reorder mode, virtual archive and pinning.
-   Profile and Highlights preview and virtual editing.
-   Optional captions, hashtags, location, scheduled date/time; calendar.
-   Local persistence, offline editing, local reminders opening the relevant post.
-   Automatic matching of manually published posts where reliable, plus manual fallback.
-   Settings menu and automatic system light/dark theme.

### v1.1 — follow-up release (agreed deferred scope)

-   Multiple Instagram accounts and profile switching.
-   Multiple independent grid variants per profile; duplicate, switch and compare variants.
-   Media Library: independent collection of ready-to-use photos/videos; select from library or phone when creating posts.
-   Manual export/import backup, including actual media files.
-   Exact ordering and prioritisation within this release remain open.

### Later releases

-   Automatic scheduled publishing via Instagram API, explicitly deferred; not required for v1.0 or committed to v1.1.
-   Possible colour analysis and other advanced planning features (not committed).

### Non-goals for MVP

-   No colour filters or full photo editor.
-   No Stories creation, import or playback.
-   No comments, likes, DMs or any other social interaction.
-   No automatic publishing.
-   No cloud sync between devices; no user accounts of our own.
-   No writes to Instagram of any kind (read-only API use).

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

Unsupported fields are configured manually and clearly marked as local in Settings.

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
-   **Planned posts can be pinned (decided, OQ-3).** A pinned planned post is shown at the top with the other pins; its scheduled date and reminder stay unchanged. Pinning in Instagram is done manually after publishing.
-   Real pinned state is entered manually (see §3).

### Grid decisions

All grid decisions (OQ-2 to OQ-5) were resolved on 5 Dec 2026; see §16 and §17.

## 5. Create/edit post

Instagram-inspired screen. Required: media. Optional: caption, hashtags, location, scheduled date/time. Support single photo, carousel of multiple media items, and Reel/video. Choose directly from device gallery. Allow carousel ordering, full post preview, video playback, choosing a video frame or custom cover from device, pinch-to-zoom and pan for photo and cover positioning.

### Two separate crops

-   **Feed crop:** the post's aspect ratio as shown in the feed (4:5, 1:1, 1.91:1 or 3:4). In a carousel all slides use the aspect ratio of the first slide.
-   **Grid crop:** the 3:4 thumbnail position for the profile grid (default: center of the feed crop). The same applies to a Reel cover.
-   PoC check: verify whether Instagram lets the user adjust the grid thumbnail at publish time (known for Reel covers). If it does not for photos/carousels, lock grid crop to center so the preview never promises an impossible result.

Crop/transform settings are stored separately from source files; originals are preserved. Preview must match grid thumbnail and post presentation.

### Media handling

-   **HEIC is converted to high-quality JPEG on import (decided, OQ-7).** The app stores only the JPEG copy; the device original is untouched.
-   Live Photos: use the still image only in MVP.
-   Handle iOS "limited photo access" (user selected only some photos).
-   Large videos: show size, warn on low device storage, avoid duplicate copies.
-   **Limits follow Instagram (decided, OQ-10):** the app does not allow anything Instagram would reject (carousel slide count, Reel length, formats). Exact values are verified in the PoC and kept in one config file so they can be updated when Instagram changes them.

## 6. Highlights

Display Highlights with titles, covers and horizontal scrolling consistent with the reference design. Highlights are **entered manually** in MVP, because the API does not expose them. Allow virtual creation, removal, title/cover editing and reorder, without writing to Instagram. Story playback/import and editing story contents are out of scope (see Non-goals).

## 7. Calendar and notifications

Calendar is a **main screen** (own route/tab), also linked from the Settings menu. It displays planned posts as thumbnails by date and allows editing schedules directly; changes update grid order (see §4). Dates are optional.

Use local notifications at the scheduled time; tapping opens the specific planned post via deep link so the user can inspect media and copy the caption for manual publishing. Reschedule/cancel reminders when dates change, a post is removed or marked published. Request OS notification permissions and handle denial gracefully. No automatic publishing in MVP.

-   iOS keeps a limited number of pending local notifications per app (about 64). Not an issue for 10–15 posts, but schedule only upcoming reminders and re-sync on app start.
-   Store timestamps in UTC plus the IANA timezone of creation.
-   **Timezone policy (decided, OQ-6):** a scheduled time is fixed to the timezone it was created in. Example: 19:00 Europe/Sofia stays 19:00 Sofia time; when travelling to London the reminder fires at 17:00 local time. The calendar shows the time in the post's own timezone, with local time as a hint when they differ.

## 8. Instagram sync and reconciliation

### Account and API

-   Use the official Instagram API with Instagram Login (graph.instagram.com), read-only for MVP. The Basic Display API was retired.
-   **Conversion from Personal to a professional Creator account is mandatory**: the API only serves professional (Business or Creator) accounts.
-   Create a Meta developer app and configure Instagram business login. Keep the app in development mode; the user and the brother are added as app roles/testers. Validate whether app review is needed for this use.

### Tokens

-   Business login gives a short-lived token (1 h); exchanging it for a long-lived token requires the app secret and must happen server-side.
-   **PoC path without backend:** generate a long-lived token (60 days) for each tester account in the App Dashboard, store it in secure storage, and refresh it from the app via `refresh_access_token` (allowed when the token is at least 24 h old and not expired; refresh does not need the app secret). Refresh automatically on app start when older than ~7 days.
-   A minimal backend is needed only for a real in-app OAuth flow (see §10).

### Media import

-   Fields to request: `id`, `media_type`, `media_product_type`, `media_url`, `thumbnail_url`, `permalink`, `timestamp`, `caption`, `is_shared_to_feed`, `children`. If a field is not supported with Instagram Login, the request may fail as a whole: drop that field and retry, so one unsupported field never blocks the import.
-   Reels report `media_type = VIDEO`; detect Reels via `media_product_type`. PoC check: confirm `media_product_type` is returned with Instagram Login. **Fallback (decided):** if it is not returned, every imported video is treated as a Reel; the user can change the type from the context menu.
-   Reels with `is_shared_to_feed = false` appear only in the Reels tab, not in the grid.
-   **`media_url` is optional** (since July 2026 it may be omitted, e.g. for video with copyrighted audio). Fall back to `thumbnail_url`, then `permalink`.
-   **Download imported images into the local cache immediately**; CDN URLs expire, so never rely on stored links alone.
-   Validate pagination, carousel children, Reel covers/playback and the Tagged tab.

### Reconciliation

-   Preserve imported IDs, actual ordering and local overrides separately.
-   On refresh, detect newly published posts and try to match them against planned items.
-   Matching signals in priority order:
    1.  Normalised caption (the user copies it from the app when publishing).
    2.  Time window around the scheduled time.
    3.  Media type and number of carousel children.
    4.  Perceptual image hash (secondary; Instagram may transform files).
-   Confirmed matches move the post to `published` and remove duplicate display. Ambiguous matches go to `published_pending_match` and require user confirmation; plans are never silently deleted. Manual Mark as published / Remove from plan stays available.

### Offline and failures

-   Offline: show the cached profile and allow editing plans; refresh when connectivity returns. Local data is authoritative for plans; cross-device sync is not committed.
-   Handle expired tokens, revoked access, failed downloads, rate limits and partial refreshes without destroying local plans. On token failure the app falls back to manual mode with the last cached profile.

## 9. Settings

Top-right hamburger menu inspired by Instagram. Include Instagram account connection/disconnection and refresh, manually configured profile fields, Archive with restore, link to Calendar, notification settings, storage/cache management and system theme information. Follow OS light/dark setting automatically; no separate theme switch in MVP. Later add profile switching, Media Library, backup and publishing settings. Cache clearing must not remove planned originals.

## 10. Technical proposal (not final)

-   React Native + TypeScript + Expo; Expo Router for navigation; Zustand for UI state; SQLite for durable metadata; Expo Image Picker, Expo Video, filesystem and notifications APIs. Evaluate compatible gesture/reorder libraries (e.g. Gesture Handler/Reanimated).
-   Use app-owned durable media copies rather than temporary picker URIs; separate imported cache from planned media.
-   **No backend for PoC** (Dashboard token path, §8). A minimal Node.js/TypeScript backend is needed later only for in-app OAuth token exchange. Never embed the Meta app secret in the mobile bundle. Use secure storage for tokens.
-   No scheduled publishing backend or paid cloud storage needed for MVP planning/reminders.
-   Expo Go for early tests where supported; development builds for unsupported native capabilities. Android APK and iOS installation/distribution to be evaluated; do not assume unrestricted iOS sideloading.
-   Design system: reusable components and tokens for colours, spacing, typography, icons, theme and grid layout (3:4 cells), based on the design references below.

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
-   **Font: Instagram Sans (decided, 5 Dec 2026).** The app is strictly personal and will never be published, so Instagram Sans is bundled for maximum visual fidelity. Font files are added locally to the project (`assets/fonts/`) and loaded via the font config; system font (SF Pro / Roboto) is the fallback only if a file fails to load. If the app is ever published or shared publicly, the font licence must be re-checked first.
-   Do not bundle Instagram logos or the camera icon; use own icons for brand marks (see brand risk, §18).
-   Extract tokens (colours light/dark, spacing, font sizes, radii) into one tokens file in PoC step 2.

### Proposed domain model

-   **Profile:** local ID, Instagram account ID (optional; null in manual mode), profile metadata, per-field source (api/manual), sync status.
-   **MediaAsset:** local ID, source URI/path, media type, dimensions, duration, optional remote ID, metadata.
-   **Post:** ID, profile ID, origin (`planned` | `imported`), status, ordered media IDs, caption, hashtags, location, scheduled timestamp (UTC) + timezone, remote post ID, `feedCrop` (aspect + transform per media item), `gridCrop` (3:4 transform), cover (frame time or cover asset ID + its grid crop).
    -   Status values: `draft` (no date) | `scheduled` | `published_pending_match` | `published` | `removed`.
    -   Archive and pin are **not** statuses; they are local overrides in GridVariant.
-   **GridVariant:** ID, profile ID, ordered overrides for imported posts, manual order of unscheduled posts, virtual pins (max 3) and archive overrides. Original imported order is derived from imported timestamps, unless the user corrected it once by hand (§4); in that case the corrected order is stored as the original. MVP has one default variant; later multiple.
-   **Highlight:** ID, profile ID, title, cover, order, optional remote ID.
-   **Reminder:** post ID, scheduled time, OS notification ID.
-   Keep credentials outside the normal database and exports. Use migrations and stable IDs. Model is a proposal, not a fixed schema.

## 11. Future backup

ZIP containing actual planned JPEG/PNG/video files and versioned JSON metadata: posts, dates, captions, hashtags, locations, crop/cover settings, grid order, virtual archive/pins, manual profile fields and app settings. Export to user-selected Files/iCloud/Drive; restore on another device. Do not export tokens/passwords; reconnect Instagram and refresh published content. Validate archive contents and handle missing/corrupt files. Size roughly equals media size. Deferred from MVP.

## 12. Future automatic publishing

User wants to prepare 10–15 posts in one session and publish consistently over the following week, but explicitly chose reminders for now. Later: server-side scheduler, persistent jobs, media hosting, token refresh, retries, idempotency, status and error reporting. Proposed Node.js, Supabase and Cloudflare R2 are options only. Server-side jobs should work with the phone off. Meta documentation currently states a limit of **50 API-published posts per account per rolling 24 hours** (previous note of 100 was wrong); re-verify fees, quotas, supported publishing types and permissions before development. Hosting/storage costs depend on actual providers and usage.

## 13. Proof of concept and implementation sequence (proposed)

Steps 1 and 2 can run in parallel thanks to manual mode.

1.  Convert to Creator account, create the Meta app, get a Dashboard token, and import on the real account. Document supported/unsupported fields and media, and run the PoC checks: `media_product_type` with Instagram Login, API order vs real profile order, Tagged tab, grid crop adjustability, `media_url` omissions.
2.  Create the Expo project and tokens derived from the Instagram UI Kit 4.0 (§10); build static profile/3:4 grid with mock data and manual profile mode.
3.  Add SQLite, durable media storage, post editor (feed + grid crop) and previews.
4.  Integrate profile import, media caching, offline cache and refresh.
5.  Implement contextual menus, reorder, pin/archive and reconciliation.
6.  Implement Highlights, calendar, reminders and settings.
7.  Test iOS/Android, offline/restart behaviour, permission denial, limited photo access, token expiry, large media and sync failures.

## 14. MVP acceptance checklist

-   Profile visually matches the supplied reference, including system theme and **3:4 center-cropped grid thumbnails** (carousel = first slide, Reel = cover).
-   App works fully in manual mode without an Instagram connection.
-   Imported and planned posts are clearly distinguishable without compromising preview.
-   Photos/carousels/Reels survive restart and offline editing; covers, feed crops and grid crops persist.
-   Long press opens contextual menu; drag and drop only after selecting Reorder; Done/Cancel work.
-   Imported order is preserved separately; virtual pins (max 3), archive and reorder never change Instagram; simulated layouts are flagged.
-   Scheduled reorder and calendar remain consistent (date = order); reminders open the correct post and update on edits.
-   Reminders fire at the scheduled time in the post's own timezone, also after a device timezone change.
-   New real posts reconcile without duplicates when matching succeeds; ambiguous matches ask; manual fallback available.
-   Imported media is cached locally and survives expired CDN URLs and missing `media_url`.
-   Highlights can be visually planned without import.
-   No secrets embedded in client or exported; no automatic publishing in MVP.

## 15. Instructions for future AI/development sessions

Treat this file as the current product baseline. Preserve agreed decisions (see Decision log, §17) and distinguish proposed implementation details from requirements. Do not expand MVP with deferred features or Non-goals without user approval. Ask targeted questions for open items in §16; validate API capabilities with official documentation and a real account before promising support. Prioritise visual fidelity, offline reliability, safe local simulations and reusable architecture. Update this file, the Open questions and the Decision log as decisions change. Figma and design-system references were supplied on 5 Dec 2026 (§10); their licences are not yet verified. No code, API credentials or working prototype has yet been supplied or verified.

## 16. Open questions

Owner of all open questions: Stefan.

| ID | Question | Current default |
|---|---|---|
| OQ-1 | ~~Is "next 9 posts" a product rule?~~ Resolved: guideline only, no limit, no UI marker | Closed (5 Dec 2026) |
| OQ-2 | ~~Where do unscheduled planned posts sit?~~ Resolved: above scheduled posts, manual order, "no date" marker | Closed (5 Dec 2026) |
| OQ-3 | ~~Can a planned post be pinned?~~ Resolved: yes; shown with pins, date and reminder unchanged | Closed (5 Dec 2026) |
| OQ-4 | ~~Imported post dragged among planned posts?~~ Resolved: allowed as simulation, layout flagged | Closed (5 Dec 2026) |
| OQ-5 | ~~Undo/redo in reorder mode?~~ Resolved: Cancel only in MVP | Closed (5 Dec 2026) |
| OQ-6 | ~~Timezone/travel policy?~~ Resolved: time fixed to the timezone it was scheduled in | Closed (5 Dec 2026) |
| OQ-7 | ~~HEIC handling?~~ Resolved: convert to high-quality JPEG on import | Closed (5 Dec 2026) |
| OQ-8 | ~~Final app name?~~ Resolved: start with InstaWise despite brand risk; rename later if needed, with neutral IDs (§18) | Closed (5 Dec 2026) |
| OQ-9 | PoC checks: `media_product_type` with Instagram Login, API order vs real order, Tagged tab, grid crop adjustability | Verify in PoC step 1. All fallbacks decided (§3, §4, §5, §8); only the facts remain to test |
| OQ-10 | Exact formats, carousel limits and video constraints | Verify in PoC; policy decided: follow Instagram limits (§5) |

## 17. Decision log

| Date | Decision | Reason |
|---|---|---|
| 2026-12-04* | One codebase for iOS and Android (React Native + Expo, proposed stack) | Personal project, one developer, both platforms needed |
| 2026-12-04* | Reminders instead of automatic publishing in MVP | Avoids server scheduler, media hosting and publishing permissions; user publishes manually |
| 2026-12-04* | Instagram API is read-only in MVP; all grid edits are virtual | Planner must never change the real profile |
| 2026-12-04* | Local data is authoritative for plans; no cloud sync in MVP | Offline reliability, no hosting costs |
| 2026-12-04* | Multiple accounts, grid variants, Media Library and backup moved to v1.1 | Keep MVP small |
| 2026-12-04* | No filters or photo editor; crops are non-destructive | Planner, not an editor; originals preserved |
| 2026-12-04 | Grid thumbnails are 3:4 center crop | Instagram switched from 1:1 to 3:4 in January 2025 |
| 2026-12-04 | Personal → Creator conversion is mandatory | API serves only professional accounts |
| 2026-12-04 | PoC uses App Dashboard long-lived tokens, no backend | Dashboard tokens last 60 days and can be refreshed without the app secret; backend only needed for in-app OAuth |
| 2026-12-04 | Highlights, category, links and pinned state are manual in MVP | Not exposed by the API; no separate validation needed |
| 2026-12-04 | Manual profile mode is part of MVP | UI work not blocked by API validation; app works when token fails |
| 2026-12-04 | Scheduled date is the single source of truth for planned post order | Removes conflict between grid reorder and calendar |
| 2026-12-04 | Max 3 pinned posts in simulation | Matches Instagram, keeps preview realistic |
| 2026-12-04 | Separate feed crop and grid crop in data model | Feed ratio and 3:4 grid thumbnail are different crops |
| 2026-12-04 | Post status enum: draft / scheduled / published_pending_match / published / removed; archive and pin are overrides | Clear lifecycle for reminders and reconciliation |
| 2026-12-04 | Calendar is a main screen, not a Settings page | Core planning tool |
| 2026-12-04 | Reconciliation order: caption → time → type/children → image hash | Caption is copied from the app, so it is the strongest signal |
| 2026-12-04 | `media_url` is optional; imported media cached locally at once | Field can be omitted since July 2026; CDN URLs expire |
| 2026-12-04 | Publishing limit for future auto-publishing noted as 50 posts / 24 h | Corrected from 100 per current Meta docs |
| 2026-12-04 | Product name is InstaWise; repo, organization and package namespace follow it (§18) | One consistent name from the start avoids later renames |
| 2026-12-05 | Unscheduled planned posts sit above scheduled ones, in manual order, with a "no date" marker (OQ-2) | They will be published after the last dated post, so the preview stays accurate |
| 2026-12-05 | Planned posts can be pinned; date and reminder stay unchanged (OQ-3) | Lets the user plan pins ahead; pinning in Instagram stays a manual step |
| 2026-12-05 | Imported posts may be moved among planned posts as a flagged simulation (OQ-4) | Keeps creative freedom while making clear the layout is not reproducible |
| 2026-12-05 | No undo/redo in MVP; Cancel only (OQ-5) | Simplest option; Cancel already covers mistakes in Reorder mode |
| 2026-12-05 | Scheduled time is fixed to the timezone it was created in (OQ-6) | Posting time should match the audience (Bulgaria), not the traveller's location |
| 2026-12-05 | HEIC converted to JPEG on import (OQ-7) | Works everywhere, ready for Instagram upload and future backup; less complexity |
| 2026-12-05 | If the API has no Tagged data, the tab stays with an empty state | Keeps the profile visually identical to Instagram |
| 2026-12-05 | "Next 9 posts" is a guideline only; no limit, no UI marker (OQ-1) | User wants to plan 10–15 posts per session; the grid shows everything anyway |
| 2026-12-05 | If `media_product_type` is missing, all imported videos are treated as Reels, with manual override | New Instagram videos are Reels; manual fix covers exceptions |
| 2026-12-05 | If API order differs from the real profile, the user corrects it once and it becomes the original order | Keeps the preview faithful without relying on unknown API behaviour |
| 2026-12-05 | App enforces Instagram limits for carousels, Reels and formats; values kept in config (OQ-10) | Prevents planning posts that cannot be published; easy to update |
| 2026-12-05 | Keep InstaWise for now despite Instagram brand-guideline risk (OQ-8) | Personal use in development mode; rename is cheap if needed later |
| 2026-12-05 | Neutral bundle ID `com.kalenderov.feedplanner`, brand name in one config value, no brand in data names | Makes a future rename a 1–2 hour job without data loss |
| 2026-12-05 | Instagram UI Kit 4.0 (Figma) + unofficial Instagram design-system site are the design references; 3:4 grid overrides them where needed | Reference finally supplied; grid must stay correct |
| 2026-12-05 | Use Instagram Sans as the app font | Strictly personal project, never published; visual fidelity matters most. Re-check licence before any public release |

\* Decided before v0.2; exact original date not recorded.

## 18. Naming convention

Use this convention when starting the project from scratch:

| Item | Value |
|---|---|
| GitHub repository | `instawise` |
| Product name | `InstaWise` |
| Organization | `instawise` |
| Package namespace | `@instawise/*` |
| Bundle ID / application ID | `com.kalenderov.feedplanner` (neutral, permanent) |
| Database file / deep-link scheme | `feedplanner.db` / `feedplanner://` (neutral) |

**Brand risk (found 5 Dec 2026):** Instagram's brand guidelines say not to combine "Insta" or "gram" with your own brand; apps that use the Instagram API may only describe themselves as "for Instagram". This matters if the app is ever published, shared publicly or submitted for Meta app review; it may also affect the app name in the Meta developer dashboard. For private development-mode use the practical risk is low.

**Decision (5 Dec 2026):** start with InstaWise; rename later if needed. To keep a later rename cheap (about 1–2 hours):

-   **Neutral bundle ID / application ID:** `com.kalenderov.feedplanner` (not tied to the brand). Changing it later would make the OS treat the app as a new one and lose local data, so it must never need to change.
-   **Brand name in one place only:** a single config value (e.g. `app.config.ts` / one constants file) used for the display name, titles and UI text.
-   **No brand name in data:** never use the brand in database file names, table names, storage keys, notification channel IDs or deep-link schemes. Use neutral names (e.g. `feedplanner.db`, scheme `feedplanner://`).
-   Easy to change later: display name, GitHub repo (GitHub redirects the old URL), Meta app name. Mechanical work: renaming `@instawise/*` packages and their imports.
