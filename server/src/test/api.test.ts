/**
 * Integration tests against a real PostgreSQL and Redis (DATABASE_URL, REDIS_URL;
 * migrations applied). Covers session security and per-user isolation (SPECS §14, §15).
 */
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';

import type { INestApplication } from '@nestjs/common';

import { createApp } from '../app.factory.js';
import { loadConfig } from '../config/env.js';
import { PrismaService } from '../prisma/prisma.service.js';

const env = {
  NODE_ENV: 'test',
  DATABASE_URL: process.env.DATABASE_URL ?? 'postgresql://feedplanner:feedplanner@localhost:5432/feedplanner',
  REDIS_URL: process.env.REDIS_URL ?? 'redis://localhost:6379',
  APP_ORIGIN: 'http://localhost:8081',
  COOKIE_SECURE: 'false',
  TOKEN_ENCRYPTION_KEYS: `k1:${randomBytes(32).toString('base64')}`,
  TOKEN_ENCRYPTION_ACTIVE_KEY: 'k1',
  S3_ENDPOINT: process.env.S3_ENDPOINT ?? 'http://localhost:9000',
  S3_BUCKET: process.env.S3_BUCKET ?? 'feedplanner-test',
  S3_ACCESS_KEY_ID: process.env.S3_ACCESS_KEY_ID ?? 'devaccesskey',
  S3_SECRET_ACCESS_KEY: process.env.S3_SECRET_ACCESS_KEY ?? 'devsecretkey123',
  S3_REGION: process.env.S3_REGION ?? 'us-east-1',
  S3_FORCE_PATH_STYLE: 'true',
  S3_AUTO_CREATE_BUCKET: 'true',
  STORAGE_QUOTA_BYTES: String(5 * 1024 ** 2),
};

interface Client {
  cookie: string;
  csrf: string;
  userId: string;
}

async function start(extra: Record<string, string> = {}) {
  const app = await createApp(loadConfig({ ...env, ...extra }), { logger: false });
  await app.listen(0);
  const url = (await app.getUrl()).replace('[::1]', 'localhost');
  return { app, url };
}

describe('API with dev login enabled', () => {
  let app: INestApplication;
  let url: string;
  const run = randomBytes(4).toString('hex');

  const call = (path: string, init: RequestInit & { as?: Client; csrf?: string | null } = {}) => {
    const headers = new Headers(init.headers);
    if (init.as) headers.set('cookie', init.as.cookie);
    const csrf = init.csrf === undefined ? init.as?.csrf : init.csrf;
    if (csrf) headers.set('x-csrf-token', csrf);
    if (init.body) headers.set('content-type', 'application/json');
    return fetch(url + path, { ...init, headers });
  };

  const login = async (fixture: string): Promise<Client> => {
    const res = await call('/auth/dev-login', { method: 'POST', body: JSON.stringify({ fixture }) });
    assert.equal(res.status, 200);
    const setCookie = res.headers.get('set-cookie') ?? '';
    assert.match(setCookie, /HttpOnly/i);
    assert.match(setCookie, /SameSite=Lax/i);
    const body = (await res.json()) as { csrfToken: string; userId: string };
    return { cookie: setCookie.split(';')[0], csrf: body.csrfToken, userId: body.userId };
  };

  let alice: Client;
  let bob: Client;

  before(async () => {
    ({ app, url } = await start({ DEV_LOGIN_ENABLED: 'true' }));
    alice = await login(`alice-${run}`);
    bob = await login(`bob-${run}`);
  });
  after(async () => {
    await app?.close();
  });

  test('health reports database and Redis', async () => {
    const res = await call('/health');
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { status: 'up', database: 'up', redis: 'up' });
  });

  test('protected routes require a session', async () => {
    for (const path of ['/me', '/profile', '/posts', `/posts/${randomUUID()}`]) {
      assert.equal((await call(path)).status, 401, path);
    }
    assert.equal((await call('/posts', { headers: { cookie: 'fp_session=forged' } })).status, 401);
  });

  test('each user sees only their own profile and posts', async () => {
    const pa = (await (await call('/profile', { as: alice })).json()) as { id: string; ownerId: string };
    const pb = (await (await call('/profile', { as: bob })).json()) as { id: string; ownerId: string };
    assert.equal(pa.ownerId, alice.userId);
    assert.equal(pb.ownerId, bob.userId);
    const a = (await (await call('/posts', { as: alice })).json()) as { id: string; profileId: string }[];
    const b = (await (await call('/posts', { as: bob })).json()) as { id: string; profileId: string }[];
    assert.ok(a.length > 0 && b.length > 0);
    assert.ok(a.every((p) => p.profileId === pa.id));
    assert.ok(b.every((p) => p.profileId === pb.id));
    const ids = new Set(a.map((p) => p.id));
    assert.ok(b.every((p) => !ids.has(p.id)));
  });

  test("another user's post is not found, for reads and writes", async () => {
    const [bobPost] = (await (await call('/posts', { as: bob })).json()) as { id: string; revision: number }[];
    assert.equal((await call(`/posts/${bobPost.id}`, { as: alice })).status, 404);
    const res = await call(`/posts/${bobPost.id}`, {
      as: alice,
      method: 'PATCH',
      body: JSON.stringify({ revision: bobPost.revision, caption: 'hijacked' }),
    });
    assert.equal(res.status, 404);
    const after = (await (await call(`/posts/${bobPost.id}`, { as: bob })).json()) as { caption: string | null };
    assert.notEqual(after.caption, 'hijacked');
  });

  test('mutations need the CSRF token of the same session', async () => {
    const [post] = (await (await call('/posts', { as: alice })).json()) as { id: string; revision: number }[];
    const body = JSON.stringify({ revision: post.revision, caption: 'x' });
    assert.equal((await call(`/posts/${post.id}`, { as: alice, method: 'PATCH', body, csrf: null })).status, 403);
    assert.equal((await call(`/posts/${post.id}`, { as: alice, method: 'PATCH', body, csrf: bob.csrf })).status, 403);
  });

  test('stale revisions are rejected; current ones apply and increment', async () => {
    const [post] = (await (await call('/posts', { as: alice })).json()) as { id: string; revision: number }[];
    const ok = await call(`/posts/${post.id}`, {
      as: alice, method: 'PATCH', body: JSON.stringify({ revision: post.revision, caption: 'Golden hour' }),
    });
    assert.equal(ok.status, 200);
    const updated = (await ok.json()) as { revision: number; caption: string };
    assert.equal(updated.revision, post.revision + 1);
    assert.equal(updated.caption, 'Golden hour');
    const stale = await call(`/posts/${post.id}`, {
      as: alice, method: 'PATCH', body: JSON.stringify({ revision: post.revision, caption: 'Old' }),
    });
    assert.equal(stale.status, 409);
  });

  test('invalid input is rejected (unknown fields, ownerId injection, bad IDs)', async () => {
    const [post] = (await (await call('/posts', { as: alice })).json()) as { id: string; revision: number }[];
    const inject = await call(`/posts/${post.id}`, {
      as: alice, method: 'PATCH', body: JSON.stringify({ revision: post.revision, ownerId: bob.userId }),
    });
    assert.equal(inject.status, 400);
    assert.equal((await call('/posts/not-a-uuid', { as: alice })).status, 400);
    assert.equal(
      (await call('/auth/dev-login', { method: 'POST', body: JSON.stringify({ fixture: '../admin' }) })).status,
      400,
    );
  });

  test('logout revokes the session; a new login gets a new token', async () => {
    const carol = await login(`carol-${run}`);
    const again = await login(`carol-${run}`);
    assert.equal(again.userId, carol.userId);
    assert.notEqual(again.cookie, carol.cookie);
    assert.equal((await call('/auth/logout', { as: carol, method: 'POST' })).status, 204);
    assert.equal((await call('/me', { as: carol })).status, 401);
    assert.equal((await call('/me', { as: again })).status, 200);
  });
});

describe('Session expiry', () => {
  test('an active session sends the cookie again with the extended expiry', async () => {
    const { app, url } = await start({ DEV_LOGIN_ENABLED: 'true' });
    try {
      const res = await fetch(`${url}/auth/dev-login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ fixture: `dave-${randomBytes(4).toString('hex')}` }),
      });
      const cookie = (res.headers.get('set-cookie') ?? '').split(';')[0];
      const fresh = await fetch(`${url}/me`, { headers: { cookie } });
      assert.equal(fresh.status, 200);
      assert.equal(fresh.headers.get('set-cookie'), null, 'no renewal within the touch interval');

      const { userId } = (await (await fetch(`${url}/auth/session`, { headers: { cookie } })).json()) as { userId: string };
      const longAgo = new Date(Date.now() - 24 * 3600_000);
      await app.get(PrismaService).session.updateMany({ where: { userId }, data: { lastSeenAt: longAgo, expiresAt: new Date(Date.now() + 3600_000) } });

      const renewed = await fetch(`${url}/me`, { headers: { cookie } });
      assert.equal(renewed.status, 200);
      const setCookie = renewed.headers.get('set-cookie') ?? '';
      assert.equal(setCookie.split(';')[0], cookie, 'same session token');
      assert.match(setCookie, /HttpOnly/i);
      const expires = new Date(/Expires=([^;]+)/i.exec(setCookie)![1]).getTime();
      assert.ok(expires > Date.now() + 2100 * 3600_000, 'expiry extended to the full 90 days');
    } finally {
      await app.close();
    }
  });
});

describe('API with dev login disabled (default)', () => {
  test('dev login is refused', async () => {
    const { app, url } = await start();
    try {
      const res = await fetch(`${url}/auth/dev-login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ fixture: 'mallory' }),
      });
      assert.equal(res.status, 403);
    } finally {
      await app.close();
    }
  });
});
