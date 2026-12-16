# Meta / Instagram API notes

Facts the code relies on, with where they come from. **[Docs]** = read in Meta's documentation on the date given, not yet seen on a real account. **[Verified]** = observed on Stefan's test account (to fill in during the Phase 2 real-account check). Update this file when Meta changes something.

## Setup (16 Dec 2026, Stefan)

- Meta app "Feed Planner App-IG", Instagram API use case, **Instagram Login** ("API setup with Instagram login" / Unified login). Business-type app.
- Stefan's Instagram account is a professional account and an accepted **Instagram Tester** on the app.
- Domain (OQ-22): `feed-planner-app.run.place` (DNSExit free subdomain). API will be `https://api.feed-planner-app.run.place`.
- Redirect URI to register in the dashboard: `https://api.feed-planner-app.run.place/auth/instagram/callback` (must match `INSTAGRAM_REDIRECT_URI` exactly, watch for a trailing slash the dashboard may add).
- Deauthorize callback URL to register: `https://api.feed-planner-app.run.place/auth/instagram/deauthorize`.
- Data deletion request URL: not implemented yet (needed before public launch, Phase 6).
- App ID and App Secret are kept by Stefan and go only into `server/.env` on the server. Never into the repository, the app build, chat or logs.

## OAuth (Business Login for Instagram) [Docs, 16 Dec 2026]

Source: developers.facebook.com, "Business Login for Instagram" and "Refresh access token".

| Step | Request | Notes |
|---|---|---|
| Authorize | `GET https://www.instagram.com/oauth/authorize?client_id&redirect_uri&response_type=code&scope&state` | Scopes comma-separated. We request `instagram_business_basic,instagram_business_content_publish` (old `business_*` names are deprecated). `state` is ours (CSRF). No PKCE in the docs: confidential server-side flow with the app secret. |
| Redirect | `?code=…#_` | Strip `#_`. Code is single-use, valid 1 hour. Cancel: `error=access_denied&error_reason=user_denied`. |
| Short-lived token | `POST https://api.instagram.com/oauth/access_token` (form: `client_id, client_secret, grant_type=authorization_code, redirect_uri, code`) | Response `{ data: [{ access_token, user_id, permissions }] }`; `permissions` is a comma-separated string. Token lasts 1 hour. |
| Long-lived token | `GET https://graph.instagram.com/access_token?grant_type=ig_exchange_token&client_secret&access_token` | `{ access_token, token_type: "bearer", expires_in }`, about 60 days (sample 5183944 s). Server-side only. |
| Refresh | `GET https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token` | Token must be ≥ 24 h old and not expired; needs `instagram_business_basic`. Gives another 60 days. Expired tokens cannot be refreshed. |

Implementation: `server/src/instagram/instagram-api.ts`, `connection.service.ts`, `oauth.controller.ts`. The worker refreshes tokens that expire within 20 days, every 12 hours. Error code 190 (OAuthException) marks the connection `needs_reconnect`; publishing is blocked and the app shows a reconnect banner.

Access levels: **Standard Access** is enough for accounts with a role on the app (owner, testers). Serving accounts we do not own or manage needs **Advanced Access** through App Review (OQ-17, before inviting friends who cannot be testers).

## Graph API [Docs, 16 Dec 2026]

- Base: `https://graph.instagram.com/v26.0` (configurable: `INSTAGRAM_GRAPH_VERSION`).
- `GET /me?fields=…` documented fields: `id, user_id, username, name, account_type ("Business" | "Media_Creator"), profile_picture_url, followers_count, follows_count, media_count`. We also ask for `biography` and `website` (IG User reference); if Meta refuses a field (error code 100) we retry once without these two.
- `GET /me/media?fields=id,media_type,media_product_type,media_url,thumbnail_url,permalink,timestamp,caption,is_shared_to_feed&limit=50`, cursor pagination (`paging.cursors.after`, `paging.next` only when there is another page). `media_product_type` and `is_shared_to_feed` are dropped and retried if refused.
- `GET /{media-id}/children?fields=id,media_type,media_url,thumbnail_url` for carousels.
- The API returns no image dimensions; the server reads them from the cached file's header.

Import rules (`import.service.ts`): VIDEO (or `REELS`) → Reel, cover = `thumbnail_url`; missing `media_url` → `thumbnail_url`; permalink is never used as an image; images are copied to private storage at once (CDN URLs expire); posts are upserted by remote ID per profile; manual profile fields and all plan data are kept. Up to `INSTAGRAM_IMPORT_LIMIT` items per sync.

## Publishing (Phase 4, from OQ-11..OQ-18) [Docs, 16 Dec 2026]

JPEG only, aspect 4:5–1.91:1 (3:4 not accepted), carousels ≤ 10 items and no Reels inside, Reels 3 s–15 min MP4/MOV ≤ 300 MB, `location_id` is a Facebook Page ID, no photo grid-crop parameter, publishing limit read from `content_publishing_limit`, video published from a public `video_url` (resumable upload is for Facebook Login apps). Details in `docs/SPECS.md` §19.

## To check on the real account (Phase 2 PoC)

- [ ] Login with the tester account; `account_type` value; scopes granted.
- [ ] `biography`, `website` accepted on `/me`.
- [ ] API media order equals the real profile order (pinned posts?).
- [ ] `media_product_type` / `is_shared_to_feed` present; Reel covers; carousel children.
- [ ] Tagged media available or not.
- [ ] Token refresh after 24 h; revoke the app on Instagram → 190 and deauthorize callback.
- [ ] A friend can log in as a tester in development mode (OQ-17).
