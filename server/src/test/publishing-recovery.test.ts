/**
 * Recovery tests with real worker processes (SPECS §12 step 6, §14): the worker is killed with
 * SIGKILL in the middle of publishing, Redis is flushed and Redis is stopped and restarted.
 * Each case must end with the post published exactly once.
 */
import assert from 'node:assert/strict';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { after, before, describe, test } from 'node:test';

import { Redis } from 'ioredis';

import { PrismaService } from '../prisma/prisma.service.js';
import { startFakeMetaPublish, type FakeMeta } from './fake-meta-publish.js';
import { runId, startTestApi, testEnv, type Client } from './helpers.js';
import { connectInstagram, publishEnv, sleep, uploadImage, uploadVideo, waitFor } from './publishing-helpers.js';

const WORKER = fileURLToPath(new URL('../worker.js', import.meta.url));
const hasRedisServer = spawnSync('redis-server', ['--version']).status === 0;

describe('Publishing recovery (worker and Redis failures)', () => {
  let fake: FakeMeta;
  let api: Awaited<ReturnType<typeof startTestApi>>;
  let prisma: PrismaService;
  const run = runId();
  const workers = new Set<ChildProcess>();
  let n = 0;

  before(async () => {
    fake = await startFakeMetaPublish();
    api = await startTestApi(publishEnv(fake));
    prisma = api.app.get(PrismaService);
  });
  after(async () => {
    for (const w of workers) w.kill('SIGKILL');
    await api.app.close();
    fake.close();
  });

  function startWorker(extra: Record<string, string> = {}) {
    const w = spawn(process.execPath, [WORKER], {
      env: { ...process.env, ...testEnv, ...publishEnv(fake), S3_AUTO_CREATE_BUCKET: 'false', ...extra },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const log: string[] = [];
    w.stdout!.on('data', (d) => log.push(String(d)));
    w.stderr!.on('data', (d) => log.push(String(d)));
    (w as ChildProcess & { log: string[] }).log = log;
    workers.add(w);
    w.on('exit', () => workers.delete(w));
    if (process.env.TEST_LOG) w.stdout!.pipe(process.stderr), w.stderr!.pipe(process.stderr);
    return w as ChildProcess & { log: string[] };
  }

  async function stop(w: ChildProcess, signal: NodeJS.Signals = 'SIGKILL') {
    if (w.exitCode !== null) return;
    const exited = new Promise((r) => w.once('exit', r));
    w.kill(signal);
    await exited;
  }

  async function user(): Promise<Client> {
    const c = await api.login(`rec-${run}-${++n}`);
    await connectInstagram(api.app, c.userId);
    return c;
  }

  const published = (postId: string) =>
    waitFor(async () => {
      const p = await prisma.post.findUniqueOrThrow({ where: { id: postId } });
      if (p.status === 'failed') throw new Error(`Post failed: ${p.publishError}`);
      return p.status === 'published' ? p : null;
    }, 30_000, 200);

  test('Redis is flushed while a Reel is processing: the sweep resumes, one container, one publish', async () => {
    const c = await user();
    const w = startWorker();
    fake.videoPolls = 6;
    const createsBefore = fake.createCalls;
    const caption = `Flush ${run}`;
    const video = await uploadVideo(api.app, c.userId);
    const post = await api.json('/posts', { method: 'POST', as: c, json: { mediaIds: [video], caption, schedule: { at: new Date().toISOString(), timezone: 'Europe/Sofia' } } }, 201);
    // Wait until the container exists and the worker is polling, then wipe Redis.
    await waitFor(async () => (await prisma.publishAttempt.findFirst({ where: { postId: post.id, state: 'processing' } })) ?? null, 15_000, 50);
    const redis = new Redis(testEnv.REDIS_URL);
    await redis.flushall();
    redis.disconnect();
    const done = await published(post.id);
    assert.ok(done.remoteId);
    assert.equal(fake.createCalls - createsBefore, 1, 'container created once');
    assert.equal(fake.published.filter((m) => m.caption === caption).length, 1);
    await stop(w, 'SIGTERM');
  });

  test('worker killed during media_publish: a new worker verifies instead of republishing', async () => {
    const c = await user();
    const caption = `Killed ${run}`;
    const w1 = startWorker();
    fake.videoPolls = 0;
    fake.publishMode = 'publish-then-hang';
    fake.hangMs = 20_000;
    const callsBefore = fake.publishCalls;
    const hit = new Promise<void>((resolve) => {
      fake.onPublishCall = () => resolve();
    });
    const img = await uploadImage(api.app, c.userId);
    const post = await api.json('/posts', { method: 'POST', as: c, json: { mediaIds: [img], caption, schedule: { at: new Date().toISOString(), timezone: 'Europe/Sofia' } } }, 201);
    await hit;
    await stop(w1, 'SIGKILL');
    fake.onPublishCall = undefined;
    fake.publishMode = 'ok';
    const attempt = await prisma.publishAttempt.findFirstOrThrow({ where: { postId: post.id } });
    assert.equal(attempt.state, 'publishing');
    assert.ok(attempt.publishRequestedAt, 'request time saved before calling Meta');

    const w2 = startWorker();
    const done = await published(post.id);
    assert.equal(fake.publishCalls - callsBefore, 1, 'media_publish called exactly once');
    assert.equal(fake.published.filter((m) => m.caption === caption).length, 1);
    assert.equal(done.remoteId, fake.published.find((m) => m.caption === caption)!.id);
    await stop(w2, 'SIGTERM');
  });

  test('worker killed while Meta processes a Reel: the next worker continues the same container', async () => {
    const c = await user();
    const caption = `Processing ${run}`;
    fake.videoPolls = 8;
    const w1 = startWorker();
    const createsBefore = fake.createCalls;
    const video = await uploadVideo(api.app, c.userId);
    const post = await api.json('/posts', { method: 'POST', as: c, json: { mediaIds: [video], caption, schedule: { at: new Date().toISOString(), timezone: 'Europe/Sofia' } } }, 201);
    await waitFor(async () => (await prisma.publishAttempt.findFirst({ where: { postId: post.id, state: 'processing', pollCount: { gte: 2 } } })) ?? null, 15_000, 20);
    await stop(w1, 'SIGKILL');
    const w2 = startWorker();
    await published(post.id);
    assert.equal(fake.createCalls - createsBefore, 1, 'no second container');
    assert.equal(fake.published.filter((m) => m.caption === caption).length, 1);
    await stop(w2, 'SIGTERM');
  });

  test('two workers race for the same due posts: each post is published once, in order', async () => {
    const c = await user();
    fake.videoPolls = 0;
    const at = new Date(Date.now() + 1500).toISOString();
    const captions = [0, 1, 2].map((i) => `Race ${i} ${run}`);
    for (const caption of captions) {
      const img = await uploadImage(api.app, c.userId);
      await api.json('/posts', { method: 'POST', as: c, json: { mediaIds: [img], caption, schedule: { at, timezone: 'Europe/Sofia' } } }, 201);
    }
    const w1 = startWorker();
    const w2 = startWorker();
    await waitFor(async () => captions.every((cap) => fake.published.some((m) => m.caption === cap)), 30_000, 200);
    await sleep(1500);
    for (const cap of captions) assert.equal(fake.published.filter((m) => m.caption === cap).length, 1, cap);
    const order = fake.published.filter((m) => captions.includes(m.caption!)).map((m) => m.caption);
    assert.deepEqual(order, captions, 'equal times publish in creation order');
    await stop(w1, 'SIGTERM');
    await stop(w2, 'SIGTERM');
  });

  test('Redis stopped and restarted: scheduled work survives in PostgreSQL', { skip: !hasRedisServer && 'redis-server not installed' }, async () => {
    const port = 6390 + Math.floor(Math.random() * 100);
    const startRedis = () => spawn('redis-server', ['--port', String(port), '--save', '', '--appendonly', 'no'], { stdio: 'ignore' });
    let redisProc = startRedis();
    await sleep(500);
    const redisUrl = `redis://127.0.0.1:${port}`;
    const w = startWorker({ REDIS_URL: redisUrl });
    await sleep(1500);
    const c = await user();
    const caption = `Redis down ${run}`;

    // Redis goes away; the post is planned meanwhile (the database is the record).
    const gone = new Promise((r) => redisProc.once('exit', r));
    redisProc.kill('SIGKILL');
    await gone;
    const img = await uploadImage(api.app, c.userId);
    const profile = await prisma.profile.findFirstOrThrow({ where: { ownerId: c.userId } });
    const post = await prisma.post.create({
      data: { ownerId: c.userId, profileId: profile.id, origin: 'planned', kind: 'photo', status: 'scheduled', mediaIds: [img], caption, scheduledAt: new Date(), timezone: 'Europe/Sofia' },
    });
    await sleep(2500);
    assert.equal((await prisma.post.findUniqueOrThrow({ where: { id: post.id } })).status, 'scheduled', 'nothing happens without Redis');

    redisProc = startRedis();
    await published(post.id);
    assert.equal(fake.published.filter((m) => m.caption === caption).length, 1);
    await stop(w, 'SIGTERM');
    redisProc.kill('SIGKILL');
  });
});
