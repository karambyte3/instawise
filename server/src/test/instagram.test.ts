/**
 * Instagram sign-in via Meta's Unified login, import, token expiry and revocation against a fake Meta server
 * that follows the documented request/response shapes (docs/META_API_NOTES.md).
 */
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';

import { TokenCipher } from '../crypto/token-cipher.js';
import { ConnectionService } from '../instagram/connection.service.js';
import { ImportService } from '../instagram/import.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { runId, startTestApi } from './helpers.js';

const APP_SECRET = 'test-app-secret-0123456789';

/** Smallest JPEG header with a frame size (SOF0) that the size parser understands. */
function jpeg(width: number, height: number): Buffer {
  return Buffer.from([
    0xff, 0xd8,
    0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00,
    0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 0xff, width >> 8, width & 0xff,
    0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01,
    0xff, 0xd9,
  ]);
}

interface FakeUser {
  /** Instagram professional account ID. */
  id: string;
  username: string;
  /** App-scoped Meta user ID. */
  metaUser: string;
  /** Login configuration type: system-user token, user token (via Pages), or no IG account granted. */
  kind: 'system' | 'user' | 'none';
}

interface FakeMeta {
  server: Server;
  base: string;
  /** Login result for each code. */
  users: Map<string, FakeUser>;
  revoked: Set<string>;
  rejectWebsiteField: boolean;
  calls: string[];
}

/** Fake Meta Graph API for Unified login (graph.facebook.com shapes, docs/META_API_NOTES.md). */
async function startFakeMeta(): Promise<FakeMeta> {
  const fake: FakeMeta = {
    server: null as unknown as Server,
    base: '',
    users: new Map(),
    revoked: new Set(),
    rejectWebsiteField: false,
    calls: [],
  };
  const tokenUser = new Map<string, string>(); // token -> code
  fake.server = createServer(async (req, res) => {
    const url = new URL(req.url!, 'http://x');
    fake.calls.push(`${req.method} ${url.pathname}`);
    for await (const _ of req) void _;
    const send = (status: number, json: unknown, type = 'application/json') => {
      res.writeHead(status, { 'content-type': type });
      res.end(typeof json === 'string' || Buffer.isBuffer(json) ? json : JSON.stringify(json));
    };
    const oauthError = () =>
      send(400, { error: { message: 'Error validating access token: session has been invalidated', type: 'OAuthException', code: 190 } });
    const q = url.searchParams;

    if (url.pathname === '/v26.0/oauth/access_token') {
      if (q.get('client_id') !== '123456' || q.get('client_secret') !== APP_SECRET) {
        return send(400, { error: { message: 'Error validating client secret.', type: 'OAuthException', code: 1 } });
      }
      if (q.get('grant_type') === 'fb_exchange_token') {
        const from = q.get('fb_exchange_token') ?? '';
        if (!tokenUser.has(from)) return oauthError();
        const long = `long-${tokenUser.get(from)}`;
        tokenUser.set(long, tokenUser.get(from)!);
        return send(200, { access_token: long, token_type: 'bearer', expires_in: 5183944 });
      }
      const c = q.get('code') ?? '';
      const u = fake.users.get(c);
      if (!u || q.get('redirect_uri') !== 'https://api.example.test/auth/instagram/callback') {
        return send(400, { error: { message: 'Invalid verification code format.', type: 'OAuthException', code: 100 } });
      }
      // System-user tokens do not expire; user tokens are short-lived.
      const t = u.kind === 'system' ? `sys-${c}` : `short-${c}`;
      tokenUser.set(t, c);
      return send(200, u.kind === 'system' ? { access_token: t, token_type: 'bearer' } : { access_token: t, token_type: 'bearer', expires_in: 3600 });
    }
    if (url.pathname.startsWith('/img/')) return send(200, jpeg(1080, 1350), 'image/jpeg');
    if (!url.pathname.startsWith('/v26.0/')) return send(404, { error: { message: 'Unknown path', code: 803 } });
    const token = q.get('access_token') ?? '';
    const user = fake.users.get(tokenUser.get(token) ?? '');
    if (!user || fake.revoked.has(token)) return oauthError();
    if (q.get('appsecret_proof') !== createHmac('sha256', APP_SECRET).update(token).digest('hex')) {
      return send(400, { error: { message: 'Invalid appsecret_proof provided in the API argument', type: 'GraphMethodException', code: 100 } });
    }

    const path = url.pathname.slice('/v26.0'.length);
    const fields = q.get('fields') ?? '';
    const img = (name: string) => `${fake.base}/img/${name}.jpg?oe=expires`;
    if (path === '/me') return send(200, { id: user.metaUser });
    if (path === '/me/permissions') {
      return send(200, { data: [{ permission: 'instagram_basic', status: 'granted' }, { permission: 'instagram_content_publish', status: 'granted' }] });
    }
    if (path === '/me/assigned_instagram_accounts') {
      if (user.kind === 'user') return send(400, { error: { message: '(#100) Unsupported for this token type', type: 'OAuthException', code: 100 } });
      return send(200, { data: user.kind === 'system' ? [{ id: user.id, username: user.username }] : [] });
    }
    if (path === '/me/accounts') {
      return send(200, { data: user.kind === 'user' ? [{ instagram_business_account: { id: user.id, username: user.username } }] : [] });
    }
    if (path === `/${user.id}`) {
      if (fake.rejectWebsiteField && fields.includes('website')) {
        return send(400, { error: { message: '(#100) Tried accessing nonexisting field (website)', type: 'IGApiException', code: 100 } });
      }
      if (fields.includes('account_type')) return send(400, { error: { message: '(#100) Tried accessing nonexisting field (account_type)', code: 100 } });
      return send(200, {
        id: user.id, username: user.username, name: 'Real Name',
        profile_picture_url: img('avatar'), followers_count: 10, follows_count: 5, media_count: 4,
        biography: 'Bio from Instagram', ...(fields.includes('website') ? { website: 'https://example.com/' } : {}),
      });
    }
    if (path === `/${user.id}/media`) {
      if (!q.get('after')) {
        return send(200, {
          data: [
            { id: 'm1', media_type: 'IMAGE', media_product_type: 'FEED', media_url: img('m1'), timestamp: '2026-12-01T10:00:00+0000', caption: 'Sea #sea #sofia' },
            { id: 'c1', media_type: 'CAROUSEL_ALBUM', media_url: img('c1'), timestamp: '2026-11-20T10:00:00+0000' },
            { id: 'r1', media_type: 'VIDEO', media_product_type: 'REELS', media_url: `${fake.base}/video.mp4`, thumbnail_url: img('r1'), is_shared_to_feed: false, timestamp: '2026-11-10T10:00:00+0000' },
          ],
          paging: { cursors: { before: 'b1', after: 'p2' }, next: `${fake.base}/v26.0/${user.id}/media?after=p2` },
        });
      }
      return send(200, {
        data: [{ id: 'm2', media_type: 'IMAGE', timestamp: '2026-10-01T10:00:00+0000', thumbnail_url: img('m2') }],
        paging: { cursors: { before: 'b2', after: 'end' } },
      });
    }
    if (path === '/c1/children') {
      return send(200, { data: [{ id: 'c1a', media_type: 'IMAGE', media_url: img('c1a') }, { id: 'c1b', media_type: 'IMAGE', media_url: img('c1b') }] });
    }
    return send(404, { error: { message: 'Unsupported get request', code: 100 } });
  });
  await new Promise<void>((resolve) => fake.server.listen(0, '127.0.0.1', resolve));
  fake.base = `http://127.0.0.1:${(fake.server.address() as AddressInfo).port}`;
  return fake;
}

const cookieFrom = (res: Response, name: string) =>
  res.headers.getSetCookie().map((c) => c.split(';')[0]!).find((c) => c.startsWith(`${name}=`) && c.length > name.length + 1);

describe('Instagram login and import', () => {
  let fake: FakeMeta;
  let api: Awaited<ReturnType<typeof startTestApi>>;
  let prisma: PrismaService;
  const run = runId();
  const code = `code-${run}`;
  const igUser = `17841${Date.now()}`;
  const metaUser = `9${Date.now()}`;

  before(async () => {
    fake = await startFakeMeta();
    fake.users.set(code, { id: igUser, username: `creator_${run}`, metaUser, kind: 'system' });
    fake.users.set(`user-${run}`, { id: `17842${Date.now()}`, username: `paged_${run}`, metaUser: `8${Date.now()}`, kind: 'user' });
    fake.users.set(`none-${run}`, { id: `x${Date.now()}`, username: 'someone', metaUser: `7${Date.now()}`, kind: 'none' });
    api = await startTestApi({
      INSTAGRAM_APP_ID: '123456',
      INSTAGRAM_APP_SECRET: APP_SECRET,
      INSTAGRAM_LOGIN_CONFIG_ID: '987654321',
      INSTAGRAM_REDIRECT_URI: 'https://api.example.test/auth/instagram/callback',
      INSTAGRAM_OAUTH_BASE: fake.base,
      INSTAGRAM_GRAPH_BASE: fake.base,
    });
    prisma = api.app.get(PrismaService);
  });
  after(async () => {
    await api.app.close();
    fake.server.closeAllConnections();
    fake.server.close();
  });

  /** Runs start → Meta login dialog → callback like a browser; returns the final redirect and session. */
  async function signIn(withCode: string, opts: { tamperState?: boolean; error?: string } = {}) {
    const start = await api.call('/auth/instagram/start', { redirect: 'manual' });
    assert.equal(start.status, 303);
    const authorize = new URL(start.headers.get('location')!);
    assert.equal(authorize.pathname, '/v26.0/dialog/oauth');
    assert.equal(authorize.searchParams.get('client_id'), '123456');
    assert.equal(authorize.searchParams.get('config_id'), '987654321');
    assert.equal(authorize.searchParams.get('scope'), null, 'permissions come from the configuration');
    assert.equal(authorize.searchParams.get('response_type'), 'code');
    assert.equal(authorize.searchParams.get('override_default_response_type'), 'true');
    assert.equal(authorize.searchParams.get('prompt'), 'login', 'always offer the Instagram login option');
    assert.equal(authorize.searchParams.get('redirect_uri'), 'https://api.example.test/auth/instagram/callback');
    const stateCookie = cookieFrom(start, 'fp_oauth_state')!;
    const state = opts.tamperState ? 'forged' : authorize.searchParams.get('state')!;
    const query = opts.error ? `error=${opts.error}&error_reason=user_denied` : `code=${withCode}`;
    const cb = await api.call(`/auth/instagram/callback?${query}&state=${state}`, { redirect: 'manual', headers: { cookie: stateCookie } });
    assert.equal(cb.status, 303);
    return { location: cb.headers.get('location')!, session: cookieFrom(cb, 'fp_session') };
  }

  test('login (system-user token) creates a user, profile and encrypted token; same account maps to same user', async () => {
    const first = await signIn(code);
    assert.equal(first.location, 'http://localhost:8081/');
    assert.ok(first.session);
    const s1 = await api.json('/auth/session', { headers: { cookie: first.session! } });
    const conn = await prisma.instagramConnection.findUniqueOrThrow({ where: { remoteAccountId: igUser } });
    assert.equal(conn.userId, s1.userId);
    assert.equal(conn.state, 'connected');
    assert.ok(!conn.encryptedToken.includes('sys-'), 'token stored encrypted');
    assert.equal(conn.tokenExpiresAt, null, 'system-user tokens do not expire');
    assert.equal(conn.metaUserId, metaUser);
    assert.deepEqual(conn.scopes, ['instagram_basic', 'instagram_content_publish']);

    const again = await signIn(code);
    const s2 = await api.json('/auth/session', { headers: { cookie: again.session! } });
    assert.equal(s2.userId, s1.userId);
    assert.notEqual(again.session, first.session, 'a new session on every login');

    const status = await api.json('/instagram/connection', { headers: { cookie: again.session! } });
    assert.equal(status.state, 'connected');
    assert.equal(JSON.stringify(status).includes('sys-'), false, 'no token in API responses');
  });

  test('login (user token): account found through Pages, token exchanged for a long-lived one', async () => {
    const { location, session } = await signIn(`user-${run}`);
    assert.equal(location, 'http://localhost:8081/');
    assert.ok(session);
    const conn = await prisma.instagramConnection.findUniqueOrThrow({ where: { remoteAccountId: fake.users.get(`user-${run}`)!.id } });
    assert.ok(conn.tokenExpiresAt && conn.tokenExpiresAt.getTime() > Date.now() + 50 * 86400_000);
    const cipher = api.app.get(TokenCipher);
    assert.match(cipher.decrypt(conn.encryptedToken, conn.id), /^long-/);
  });

  test('state mismatch, cancel and logins without an Instagram account do not sign in', async () => {
    const forged = await signIn(code, { tamperState: true });
    assert.match(forged.location, /login=invalid_state/);
    assert.equal(forged.session, undefined);
    const cancelled = await signIn(code, { error: 'access_denied' });
    assert.match(cancelled.location, /login=cancelled/);
    const none = await signIn(`none-${run}`);
    assert.match(none.location, /login=no_instagram_account/);
    assert.equal(none.session, undefined);
    const badCode = await signIn('unknown-code');
    assert.match(badCode.location, /login=error/);
  });

  test('import: profile, pagination, carousel children, Reels, fallbacks; repeat is idempotent', async () => {
    const { userId } = await prisma.instagramConnection.findUniqueOrThrow({ where: { remoteAccountId: igUser } });
    const importer = api.app.get(ImportService);
    fake.rejectWebsiteField = true; // optional field refused once → retried without it
    const first = await importer.sync(userId);
    fake.rejectWebsiteField = false;
    assert.equal(first.pages, 2);
    assert.equal(first.imported, 4);
    assert.equal(first.complete, true);

    const { session } = await signIn(code);
    const snap = await api.json('/planner', { headers: { cookie: session! } });
    assert.equal(snap.connection.state, 'connected');
    assert.equal(snap.profile.username, `creator_${run}`);
    assert.equal(snap.profile.biography, 'Bio from Instagram');
    assert.ok(snap.profile.avatarAssetId);
    const byRemote = new Map(snap.posts.filter((p: any) => p.origin === 'imported').map((p: any) => [p.remoteId, p]));
    assert.equal(byRemote.size, 4);
    const carousel: any = byRemote.get('c1');
    assert.equal(carousel.kind, 'carousel');
    assert.equal(carousel.mediaIds.length, 2);
    const reel: any = byRemote.get('r1');
    assert.equal(reel.kind, 'reel');
    assert.equal(reel.isSharedToFeed, false);
    assert.equal(reel.coverAssetId, reel.mediaIds[0]);
    assert.deepEqual((byRemote.get('m1') as any).hashtags, ['sea', 'sofia']);
    assert.equal((byRemote.get('m2') as any).mediaIds.length, 1, 'thumbnail_url fallback');
    const asset = snap.assets.find((a: any) => a.id === carousel.mediaIds[0]);
    assert.equal(asset.width, 1080);
    assert.equal(asset.height, 1350);
    assert.ok(!asset.ref.includes('127.0.0.1'), 'served from private storage, not the CDN');

    // Manual fields survive a sync.
    const csrf = (await api.json('/auth/session', { headers: { cookie: session! } })).csrfToken;
    const links = [{ title: 'shop', url: 'https://shop.example' }];
    await api.json('/profile', { method: 'PATCH', headers: { cookie: session! }, csrf, json: { category: 'Artist', links } });
    const again = await importer.sync(userId);
    const synced = await api.json('/planner', { headers: { cookie: session! } });
    assert.equal(synced.profile.category, 'Artist');
    assert.deepEqual(synced.profile.links, links, 'manual links are not replaced by the API website');
    assert.equal(again.imported, 0);
    assert.equal(again.updated, 4);
    const count = await prisma.post.count({ where: { ownerId: userId, origin: 'imported' } });
    assert.equal(count, 4);
  });

  test('expired tokens and revoked tokens ask for reconnect', async () => {
    const conn = await prisma.instagramConnection.findUniqueOrThrow({ where: { remoteAccountId: igUser } });
    await prisma.instagramConnection.update({ where: { id: conn.id }, data: { tokenExpiresAt: new Date(Date.now() - 1000) } });
    const r = await api.app.get(ConnectionService).expireTokens();
    assert.ok(r.expired >= 1);
    assert.equal((await prisma.instagramConnection.findUniqueOrThrow({ where: { id: conn.id } })).state, 'needs_reconnect');

    await signIn(code); // reconnect
    const cipher = api.app.get(TokenCipher);
    const fresh = await prisma.instagramConnection.findUniqueOrThrow({ where: { id: conn.id } });
    assert.equal(fresh.state, 'connected');
    const token = cipher.decrypt(fresh.encryptedToken, conn.id);
    fake.revoked.add(token);
    await assert.rejects(api.app.get(ImportService).sync(conn.userId));
    const after2 = await prisma.instagramConnection.findUniqueOrThrow({ where: { id: conn.id } });
    assert.equal(after2.state, 'needs_reconnect');
    fake.revoked.delete(token);
  });

  test('deauthorize callback checks the signature; disconnect removes the token', async () => {
    const payload = Buffer.from(JSON.stringify({ algorithm: 'HMAC-SHA256', user_id: metaUser })).toString('base64url');
    const bad = `${createHmac('sha256', 'wrong').update(payload).digest('base64url')}.${payload}`;
    const badRes = await api.json('/auth/instagram/deauthorize', { method: 'POST', json: { signed_request: bad } });
    assert.equal(badRes.ok, false);

    const { session } = await signIn(code); // reconnect
    const csrf = (await api.json('/auth/session', { headers: { cookie: session! } })).csrfToken;
    const good = `${createHmac('sha256', APP_SECRET).update(payload).digest('base64url')}.${payload}`;
    assert.equal((await api.json('/auth/instagram/deauthorize', { method: 'POST', json: { signed_request: good } })).ok, true);
    let conn = await prisma.instagramConnection.findUniqueOrThrow({ where: { remoteAccountId: igUser } });
    assert.equal(conn.state, 'disconnected');
    assert.equal(conn.encryptedToken, 'removed');

    await signIn(code);
    await api.json('/instagram/disconnect', { method: 'POST', headers: { cookie: session! }, csrf }, 204);
    conn = await prisma.instagramConnection.findUniqueOrThrow({ where: { remoteAccountId: igUser } });
    assert.equal(conn.state, 'disconnected');
  });
});

describe('Instagram login not configured', () => {
  test('start redirects back with a clear reason', async () => {
    const api = await startTestApi();
    try {
      const res = await api.call('/auth/instagram/start', { redirect: 'manual' });
      assert.equal(res.status, 303);
      assert.match(res.headers.get('location')!, /login=not_configured/);
    } finally {
      await api.app.close();
    }
  });
});
