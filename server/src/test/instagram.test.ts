/**
 * Instagram Login, import, token refresh and revocation (Phase 2) against a fake Meta server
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

interface FakeMeta {
  server: Server;
  base: string;
  /** Instagram user ID returned for each code. */
  users: Map<string, { id: string; type: string; username: string }>;
  revoked: Set<string>;
  rejectWebsiteField: boolean;
  calls: string[];
}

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
    let body = '';
    for await (const chunk of req) body += chunk;
    const send = (status: number, json: unknown, type = 'application/json') => {
      res.writeHead(status, { 'content-type': type });
      res.end(typeof json === 'string' || Buffer.isBuffer(json) ? json : JSON.stringify(json));
    };
    const oauthError = () =>
      send(400, { error: { message: 'Error validating access token: session has been invalidated', type: 'OAuthException', code: 190 } });
    const token = url.searchParams.get('access_token') ?? '';
    const user = fake.users.get(tokenUser.get(token) ?? '');

    if (req.method === 'POST' && url.pathname === '/oauth/access_token') {
      const form = new URLSearchParams(body);
      const u = fake.users.get(form.get('code') ?? '');
      if (!u || form.get('client_secret') !== APP_SECRET || form.get('grant_type') !== 'authorization_code') {
        return send(400, { error_type: 'OAuthException', code: 400, error_message: 'Matching code was not found or was already used' });
      }
      tokenUser.set(`short-${form.get('code')}`, form.get('code')!);
      return send(200, { data: [{ access_token: `short-${form.get('code')}`, user_id: u.id, permissions: 'instagram_business_basic,instagram_business_content_publish' }] });
    }
    if (url.pathname === '/access_token' && url.searchParams.get('grant_type') === 'ig_exchange_token') {
      if (url.searchParams.get('client_secret') !== APP_SECRET || !user) return oauthError();
      const long = `long-${tokenUser.get(token)}`;
      tokenUser.set(long, tokenUser.get(token)!);
      return send(200, { access_token: long, token_type: 'bearer', expires_in: 5183944 });
    }
    if (url.pathname === '/refresh_access_token') {
      if (!user || fake.revoked.has(token)) return oauthError();
      const next = `${token}-r`;
      tokenUser.set(next, tokenUser.get(token)!);
      return send(200, { access_token: next, token_type: 'bearer', expires_in: 5183944 });
    }
    if (url.pathname.startsWith('/img/')) return send(200, jpeg(1080, 1350), 'image/jpeg');
    if (!url.pathname.startsWith('/v26.0/')) return send(404, { error: { message: 'Unknown path', code: 803 } });
    if (!user || fake.revoked.has(token)) return oauthError();

    const path = url.pathname.slice('/v26.0'.length);
    const fields = url.searchParams.get('fields') ?? '';
    const img = (name: string) => `${fake.base}/img/${name}.jpg?oe=expires`;
    if (path === '/me') {
      if (fake.rejectWebsiteField && fields.includes('website')) {
        return send(400, { error: { message: '(#100) Tried accessing nonexisting field (website)', type: 'IGApiException', code: 100 } });
      }
      return send(200, {
        id: user.id, user_id: user.id, username: user.username, name: 'Real Name', account_type: user.type,
        profile_picture_url: img('avatar'), followers_count: 10, follows_count: 5, media_count: 4,
        biography: 'Bio from Instagram', ...(fields.includes('website') ? { website: 'https://example.com/' } : {}),
      });
    }
    if (path === '/me/media') {
      if (!url.searchParams.get('after')) {
        return send(200, {
          data: [
            { id: 'm1', media_type: 'IMAGE', media_product_type: 'FEED', media_url: img('m1'), timestamp: '2026-12-01T10:00:00+0000', caption: 'Sea #sea #sofia' },
            { id: 'c1', media_type: 'CAROUSEL_ALBUM', media_url: img('c1'), timestamp: '2026-11-20T10:00:00+0000' },
            { id: 'r1', media_type: 'VIDEO', media_product_type: 'REELS', media_url: `${fake.base}/video.mp4`, thumbnail_url: img('r1'), is_shared_to_feed: false, timestamp: '2026-11-10T10:00:00+0000' },
          ],
          paging: { cursors: { before: 'b1', after: 'p2' }, next: `${fake.base}/v26.0/me/media?after=p2` },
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

  before(async () => {
    fake = await startFakeMeta();
    fake.users.set(code, { id: igUser, type: 'MEDIA_CREATOR', username: `creator_${run}` });
    fake.users.set(`personal-${run}`, { id: `p${Date.now()}`, type: 'PERSONAL', username: 'someone' });
    api = await startTestApi({
      INSTAGRAM_APP_ID: '123456',
      INSTAGRAM_APP_SECRET: APP_SECRET,
      INSTAGRAM_REDIRECT_URI: 'https://api.example.test/auth/instagram/callback',
      INSTAGRAM_OAUTH_BASE: fake.base,
      INSTAGRAM_API_BASE: fake.base,
      INSTAGRAM_GRAPH_BASE: fake.base,
    });
    prisma = api.app.get(PrismaService);
  });
  after(async () => {
    await api.app.close();
    fake.server.closeAllConnections();
    fake.server.close();
  });

  /** Runs start → Instagram → callback like a browser; returns the final redirect and session. */
  async function signIn(withCode: string, opts: { tamperState?: boolean; error?: string } = {}) {
    const start = await api.call('/auth/instagram/start', { redirect: 'manual' });
    assert.equal(start.status, 303);
    const authorize = new URL(start.headers.get('location')!);
    assert.equal(authorize.pathname, '/oauth/authorize');
    assert.equal(authorize.searchParams.get('client_id'), '123456');
    assert.equal(authorize.searchParams.get('scope'), 'instagram_business_basic,instagram_business_content_publish');
    assert.equal(authorize.searchParams.get('response_type'), 'code');
    const stateCookie = cookieFrom(start, 'fp_oauth_state')!;
    const state = opts.tamperState ? 'forged' : authorize.searchParams.get('state')!;
    const query = opts.error ? `error=${opts.error}&error_reason=user_denied` : `code=${withCode}%23_`;
    const cb = await api.call(`/auth/instagram/callback?${query}&state=${state}`, { redirect: 'manual', headers: { cookie: stateCookie } });
    assert.equal(cb.status, 303);
    return { location: cb.headers.get('location')!, session: cookieFrom(cb, 'fp_session') };
  }

  test('login creates a user, profile and encrypted token; same account maps to same user', async () => {
    const first = await signIn(code);
    assert.equal(first.location, 'http://localhost:8081/');
    assert.ok(first.session);
    const s1 = await api.json('/auth/session', { headers: { cookie: first.session! } });
    const conn = await prisma.instagramConnection.findUniqueOrThrow({ where: { remoteAccountId: igUser } });
    assert.equal(conn.userId, s1.userId);
    assert.equal(conn.state, 'connected');
    assert.ok(!conn.encryptedToken.includes('long-'), 'token stored encrypted');
    assert.ok(conn.tokenExpiresAt && conn.tokenExpiresAt.getTime() > Date.now() + 50 * 86400_000);
    assert.deepEqual(conn.scopes, ['instagram_business_basic', 'instagram_business_content_publish']);

    const again = await signIn(code);
    const s2 = await api.json('/auth/session', { headers: { cookie: again.session! } });
    assert.equal(s2.userId, s1.userId);
    assert.notEqual(again.session, first.session, 'a new session on every login');

    const status = await api.json('/instagram/connection', { headers: { cookie: again.session! } });
    assert.equal(status.state, 'connected');
    assert.equal(JSON.stringify(status).includes('long-'), false, 'no token in API responses');
  });

  test('state mismatch, cancel and personal accounts do not sign in', async () => {
    const forged = await signIn(code, { tamperState: true });
    assert.match(forged.location, /login=invalid_state/);
    assert.equal(forged.session, undefined);
    const cancelled = await signIn(code, { error: 'access_denied' });
    assert.match(cancelled.location, /login=cancelled/);
    const personal = await signIn(`personal-${run}`);
    assert.match(personal.location, /login=personal_account/);
    assert.equal(personal.session, undefined);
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

  test('token refresh replaces the token; revoked tokens ask for reconnect', async () => {
    const conn = await prisma.instagramConnection.findUniqueOrThrow({ where: { remoteAccountId: igUser } });
    await prisma.instagramConnection.update({
      where: { id: conn.id },
      data: { tokenIssuedAt: new Date(Date.now() - 50 * 86400_000), tokenExpiresAt: new Date(Date.now() + 5 * 86400_000) },
    });
    const r = await api.app.get(ConnectionService).refreshDueTokens();
    assert.ok(r.refreshed >= 1);
    const cipher = api.app.get(TokenCipher);
    const after1 = await prisma.instagramConnection.findUniqueOrThrow({ where: { id: conn.id } });
    const token = cipher.decrypt(after1.encryptedToken, conn.id);
    assert.match(token, /-r$/);
    assert.ok(after1.tokenExpiresAt!.getTime() > Date.now() + 50 * 86400_000);

    fake.revoked.add(token);
    await assert.rejects(api.app.get(ImportService).sync(conn.userId));
    const after2 = await prisma.instagramConnection.findUniqueOrThrow({ where: { id: conn.id } });
    assert.equal(after2.state, 'needs_reconnect');
    fake.revoked.delete(token);
  });

  test('deauthorize callback checks the signature; disconnect removes the token', async () => {
    const payload = Buffer.from(JSON.stringify({ algorithm: 'HMAC-SHA256', user_id: igUser })).toString('base64url');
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
