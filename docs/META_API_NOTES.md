# Meta / Instagram API notes

Facts the code relies on, with where they come from. **[Docs]** = read in Meta's documentation on the date given, not yet seen on a real account. **[Verified]** = observed on Stefan's test account (to fill in during the Phase 2 real-account check). Update this file when Meta changes something.

## Setup (16 Dec 2026, Stefan)

- Meta app "Feed Planner App-IG", business-type app, Instagram API use case. The dashboard offers only **"API setup with Unified login"**: since late October 2026 Meta no longer gives new apps the separate "Instagram Login" (no Instagram app ID/secret). The first real login attempt with `instagram.com/oauth/authorize` failed with "Invalid platform app" [Verified, 16 Dec 2026]. Stefan chose to switch to Unified login (16 Dec).
- Stefan's Instagram account is a professional account and an accepted **Instagram Tester** on the app.
- Domain (OQ-22): `feed-planner-app.run.place` (DNSExit free subdomain). API will be `https://api.feed-planner-app.run.place`.
- Redirect URI: register under **Facebook Login for Business > Settings > Valid OAuth Redirect URIs** (must match `INSTAGRAM_REDIRECT_URI` exactly). Local PoC: the tunnel URL + `/api/auth/instagram/callback`.
- Deauthorize callback URL (same settings page): `https://api.<domain>/auth/instagram/deauthorize`.
- Data deletion request URL: not implemented yet (needed before public launch, Phase 6).
- App ID, App secret (App settings > Basic) and the login configuration ID go only into `server/.env` on the server. Never into the repository, the app build, chat or logs.

### Login configuration (Facebook Login for Business > Configurations > Create)

- Login variation: General. Access token: **System-user access token**, expiry **Never** (recommended; a user access token configuration also works, see below).
- Assets: **Instagram accounts** only (no Pages needed with a system-user token).
- Permissions: `instagram_basic`, `instagram_content_publish` (Phase 4 publishing). Add more only when a feature needs them.
- Copy the **Configuration ID** into `INSTAGRAM_LOGIN_CONFIG_ID`.
- A system-user configuration needs the app linked to a business portfolio; the person logging in needs full control of the business portfolio that owns the Instagram account (Meta can create one during login). To verify with each tester (OQ-17).

## OAuth (Facebook Login for Business with `config_id`) [Docs + third-party reports, 16 Dec 2026]

Sources: developers.facebook.com "Facebook Login for Business" (configurations, token types, code exchange); open-source projects that moved to Unified login in Nov 2026 (postiz-app PR 2404, genfeed.ai PR 9585). Meta has no single Instagram page for this flow yet, so the steps below are the documented Facebook Login for Business flow; check each on the real account.

| Step | Request | Notes |
|---|---|---|
| Authorize | `GET https://www.facebook.com/v26.0/dialog/oauth?client_id&redirect_uri&config_id&response_type=code&override_default_response_type=true&state` | No `scope`: permissions come from the configuration. `state` is ours (CSRF). `client_id` is the Meta App ID. |
| Redirect | `?code=…&state=…` | Cancel: `error=access_denied`. |
| Token | `GET https://graph.facebook.com/v26.0/oauth/access_token?client_id&client_secret&redirect_uri&code` | `{ access_token, token_type, expires_in? }`. System-user token: no `expires_in`, does not expire. User token: short-lived. |
| Long-lived (user tokens only) | `GET /v26.0/oauth/access_token?grant_type=fb_exchange_token&client_id&client_secret&fb_exchange_token` | About 60 days; cannot be refreshed without the user, so the app asks to reconnect when it expires. |
| Instagram account | `GET /me/assigned_instagram_accounts?fields=id,username` (system-user) or `GET /me/accounts?fields=instagram_business_account{id,username}` (user token, Page-linked) | First account found becomes the user's profile (one per user, SPECS §1). None → `?login=no_instagram_account`. |
| Identity | `GET /me?fields=id` | App-scoped Meta user ID, stored as `metaUserId` for the deauthorize callback. |
| Permissions | `GET /me/permissions` | Stored as `scopes` when Meta lists them. |

Every Graph call sends `appsecret_proof` (HMAC-SHA256 of the token with the app secret). Error code 190 (OAuthException) marks the connection `needs_reconnect`; the worker also marks expired tokens every 12 hours. Implementation: `server/src/instagram/instagram-api.ts`, `connection.service.ts`, `oauth.controller.ts`.

Access levels: **Standard Access** is enough for accounts with a role on the app (owner, testers). Serving accounts we do not own or manage needs **Advanced Access** through App Review (OQ-17).

## Graph API [Docs, 16 Dec 2026]

- Base: `https://graph.facebook.com/v26.0` (configurable: `INSTAGRAM_GRAPH_VERSION`, `INSTAGRAM_GRAPH_BASE`), with the Instagram account ID in the path.
- `GET /{ig-user-id}?fields=id,username,name,profile_picture_url,followers_count,follows_count,media_count,biography,website`. No `account_type` on this API (every account reached is professional). If Meta refuses a field (code 100), we retry once without `biography` and `website`.
- `GET /{ig-user-id}/media?fields=id,media_type,media_product_type,media_url,thumbnail_url,permalink,timestamp,caption,is_shared_to_feed&limit=50`, cursor pagination (`paging.cursors.after`, `paging.next` only when there is another page).
- `GET /{media-id}/children?fields=id,media_type,media_url,thumbnail_url` for carousels.
- The API returns no image dimensions; the server reads them from the cached file's header.

Import rules (`import.service.ts`): VIDEO (or `REELS`) → Reel, cover = `thumbnail_url`; missing `media_url` → `thumbnail_url`; permalink is never used as an image; images are copied to private storage at once (CDN URLs expire); posts are upserted by remote ID per profile; manual profile fields and all plan data are kept. Up to `INSTAGRAM_IMPORT_LIMIT` items per sync.

## Publishing (Phase 4, from OQ-11..OQ-18) [Docs, 16 Dec 2026]

JPEG only, aspect 4:5–1.91:1 (3:4 not accepted), carousels ≤ 10 items and no Reels inside, Reels 3 s–15 min MP4/MOV ≤ 300 MB, `location_id` is a Facebook Page ID, no photo grid-crop parameter, publishing limit read from `content_publishing_limit`, video published from a public `video_url`; with Facebook Login, resumable upload may also be available (check in Phase 4). Details in `docs/SPECS.md` §19.

### Publishing calls used by the worker [Docs, 19 Dec 2026; not yet run on a real account]

- `POST /{ig-user-id}/media`: `image_url` (JPEG) or `video_url` + `media_type=REELS` (`cover_url`, `thumb_offset`, `share_to_feed`, `caption`); carousel items with `is_carousel_item=true` and no caption; carousel parent `media_type=CAROUSEL`, `children` (comma-separated), `caption`. The docs now say "up to 20" children; the app keeps 10 (OQ-12) until checked.
- `GET /{container-id}?fields=status_code,status`: `IN_PROGRESS`, `FINISHED`, `PUBLISHED`, `ERROR` (subcode in `status`), `EXPIRED` (not published within 24 h). Meta suggests polling about once a minute for up to 5 minutes.
- `POST /{ig-user-id}/media_publish` with `creation_id` returns the media `id`. If no ID comes back, the docs say to check the container status; the worker does exactly that before any retry.
- `GET /{ig-user-id}/content_publishing_limit?fields=quota_usage,config` → `{ data: [{ quota_usage, config: { quota_total, quota_duration } }] }`. The page still names both 50 and 100 posts per 24 h; the worker reads the value at runtime.

## Login screen (checked 19 Dec 2026)

- Meta's App Dashboard for this app says "API setup with Instagram login is not available for newer apps"; only Unified login and Facebook login are offered. A pure `instagram.com/oauth/authorize` login is therefore not possible for this app.
- Unified login is hosted by Meta (facebook.com / business.facebook.com) but lets the user sign in with Instagram. Meta's docs ("Business onboarding", "Get started", Unified login, Oct 2026): without `prompt=login`, a browser already signed in to Facebook continues as that Facebook account; with `prompt=login` the dialog always shows "Continue with Instagram" and "Continue with Facebook". Instagram login opens in the browser and needs the Instagram password. Both configurations in the app carry the "Instagram Login Compatible" label.
- The app now sends `prompt=login`. After signing in, Meta still shows its own steps (business portfolio, Instagram account, permissions); these cannot be skipped.

## Real-account results [Verified, 16 Dec 2026, Stefan's account via the local PoC]

- Unified login with `config_id` works: Facebook dialog → callback → session; the import ran right after login.
- The token came back as a long-lived user token (expiry about 60 days, 14 Feb 2027), so the configuration in use issues user tokens (account found through `/me/accounts`). Without a refresh flow the app asks to reconnect when it expires.
- Granted: `instagram_basic`, `instagram_content_publish`, `public_profile` and also `instagram_manage_messages` (not used by the app; remove it from the configuration for least privilege).
- Import: 21 posts (10 photos, 10 carousels with children, 1 Reel shared to feed), 57 images cached, no API errors; `biography`/`website` not refused.

## To check on the real account (Phase 2 PoC)

- [x] Login with the tester account through the Unified login configuration; scopes granted; token expiry as configured.
- [ ] `assigned_instagram_accounts` returns the account (system-user configuration).
- [x] `biography`, `website` accepted on the IG user.
- [x] API media order equals the real profile order: **no**. The API returns newest first by `timestamp`; Instagram's manual grid rearrangement is not exposed. Stefan's profile shows the six newest posts as 3,2,5,1,6,4 (API positions), no pins. Fix: one-time "Match Instagram order" (SPECS §4 fallback).
- [x] `media_product_type` / `is_shared_to_feed` present; Reel covers; carousel children (counts OK; visual check pending).
- [ ] Tagged media available or not.
- [ ] Remove the app in Business Settings > Connected apps → 190 and deauthorize callback.
- [ ] A friend can log in as a tester in development mode (OQ-17).
