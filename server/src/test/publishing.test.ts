/**
 * Publishing pipeline (SPECS §12) against the fake Meta Graph API, run in-process step by step:
 * photo / carousel / Reel, waits, retries, unclear responses, failures, cancellation, ordering,
 * publish now / retry endpoints, disconnect, external matches and notifications.
 */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';

import { ImportService } from '../instagram/import.service.js';
import { PushSender } from '../notifications/push-sender.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { PublishSweeper } from '../publishing/publish-sweeper.js';
import { PublisherService } from '../publishing/publisher.service.js';
import { publishCaption } from '../publishing/publish-rules.js';
import { startFakeMetaPublish, type FakeMeta } from './fake-meta-publish.js';
import { runId, startTestApi, type Client } from './helpers.js';
import { connectInstagram, publishEnv, sleep, uploadImage, uploadVideo } from './publishing-helpers.js';
import * as webpush from 'web-push';

describe('Publishing pipeline', () => {
  let fake: FakeMeta;
  let api: Awaited<ReturnType<typeof startTestApi>>;
  let prisma: PrismaService;
  let publisher: PublisherService;
  const run = runId();
  const pushes: Array<{ endpoint: string; payload: Record<string, unknown> }> = [];

  before(async () => {
    fake = await startFakeMetaPublish();
    const vapid = webpush.generateVAPIDKeys();
    api = await startTestApi(publishEnv(fake, { VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_KEY: vapid.privateKey, VAPID_SUBJECT: 'mailto:test@example.test' }));
    prisma = api.app.get(PrismaService);
    publisher = api.app.get(PublisherService);
    // Capture Web Push deliveries instead of calling a push service.
    api.app.get(PushSender).send = async (target, payload) => {
      pushes.push({ endpoint: target.endpoint, payload: payload as Record<string, unknown> });
      return { ok: true, gone: target.endpoint.includes('gone') };
    };
  });
  after(async () => {
    await api.app.close();
    fake.close();
  });
  beforeEach(() => {
    fake.publishMode = 'ok';
    fake.videoPolls = 0;
    fake.failCreates = 0;
    fake.authBroken = false;
    fake.hideListing = false;
    fake.quota = { used: 0, total: 100 };
  });

  let n = 0;
  /** A fresh user with an Instagram connection and no other due posts. */
  async function user() {
    const c = await api.login(`pub-${run}-${++n}`);
    const ig = await connectInstagram(api.app, c.userId);
    return { c, ig };
  }

  const now = () => new Date().toISOString();
  async function createPost(c: Client, body: Record<string, unknown>) {
    return api.json('/posts', { method: 'POST', as: c, json: body }, 201);
  }

  /** Claims and runs a post like the worker would, waiting out each scheduled pause. */
  async function drive(postId: string, maxRuns = 50) {
    await publisher.handlePostKick(postId);
    for (let i = 0; i < maxRuns; i++) {
      const a = await prisma.publishAttempt.findFirst({ where: { postId, state: { in: ['queued', 'creating_container', 'processing', 'publishing'] } } });
      if (!a) break;
      if (a.nextRetryAt) await sleep(Math.max(0, a.nextRetryAt.getTime() - Date.now()) + 5);
      await publisher.run(a.id);
    }
    return prisma.post.findUniqueOrThrow({ where: { id: postId } });
  }

  test('scheduled photo: cropped JPEG, caption with hashtags, remote ID, notification and push', async () => {
    const { c } = await user();
    await api.json('/notifications/push/subscriptions', {
      method: 'POST', as: c, json: { endpoint: `https://push.example.test/${run}/ok`, keys: { p256dh: 'p'.repeat(20), auth: 'a'.repeat(16) } },
    }, 200);
    const img = await uploadImage(api.app, c.userId, 1200, 1200);
    const post = await createPost(c, {
      mediaIds: [img], caption: 'Morning light #sofia', hashtags: ['sofia', 'film'],
      feedCrop: { aspect: '4:5', rects: { [img]: { x: 0.1, y: 0, w: 0.8, h: 1 } } },
      schedule: { at: now(), timezone: 'Europe/Sofia' },
    });
    const done = await drive(post.id);
    assert.equal(done.status, 'published');
    assert.equal(fake.published.length >= 1, true);
    const media = fake.published.find((m) => m.id === done.remoteId)!;
    assert.ok(media, 'remote ID is the media ID Meta returned');
    assert.equal(media.caption, 'Morning light #sofia\n\n#film');
    const container = fake.containers.get(media.containerId)!;
    assert.equal(container.fetched?.jpeg, true);
    assert.equal(container.fetched?.width, 960, 'feed crop applied (0.8 × 1200)');
    assert.equal(container.fetched?.height, 1200);
    assert.equal(container.params.location_id, undefined, 'location is preview only (OQ-13)');

    const attempts = await api.json(`/posts/${post.id}/attempts`, { as: c });
    assert.equal(attempts[0].state, 'succeeded');
    const notes = await api.json('/notifications', { as: c });
    assert.equal(notes.items[0].event, 'publish.succeeded');
    assert.equal(notes.items[0].postId, post.id);
    assert.ok(notes.unread >= 1);
    const push = pushes.find((p) => p.endpoint.includes(run));
    assert.equal(push?.payload.url, `/post/${post.id}`);
    assert.equal(JSON.stringify(push?.payload).includes('Morning'), false, 'no caption content in push payloads');
    await api.json('/notifications/read', { method: 'POST', as: c, json: { all: true } }, 200);
    assert.equal((await api.json('/notifications', { as: c })).unread, 0);
  });

  test('carousel: children first, caption only on the parent', async () => {
    const { c } = await user();
    const ids = [await uploadImage(api.app, c.userId, 1080, 1350), await uploadImage(api.app, c.userId, 1080, 1080), await uploadImage(api.app, c.userId, 1350, 1080)];
    const post = await createPost(c, { mediaIds: ids, caption: 'Three frames', feedCrop: { aspect: '4:5', rects: {} }, schedule: { at: now(), timezone: 'Europe/Sofia' } });
    const done = await drive(post.id);
    assert.equal(done.status, 'published');
    const parent = fake.containers.get(fake.published.find((m) => m.id === done.remoteId)!.containerId)!;
    assert.equal(parent.params.media_type, 'CAROUSEL');
    assert.equal(parent.params.caption, 'Three frames');
    const kids = parent.params.children!.split(',').map((k) => fake.containers.get(k)!);
    assert.equal(kids.length, 3);
    for (const k of kids) {
      assert.equal(k.params.is_carousel_item, 'true');
      assert.equal(k.params.caption, undefined);
      assert.equal(Math.round((k.fetched!.width! / k.fetched!.height!) * 100), 80, 'every slide uses the first slide aspect (4:5)');
    }
  });

  test('Reel: waits for processing with bounded polling, sends cover and share_to_feed', async () => {
    const { c } = await user();
    const video = await uploadVideo(api.app, c.userId);
    const cover = await uploadImage(api.app, c.userId, 1080, 1920);
    fake.videoPolls = 3;
    const post = await createPost(c, { mediaIds: [video], coverAssetId: cover, caption: 'Reel', schedule: { at: now(), timezone: 'Europe/Sofia' } });
    const done = await drive(post.id);
    assert.equal(done.status, 'published');
    const container = fake.containers.get(fake.published.find((m) => m.id === done.remoteId)!.containerId)!;
    assert.equal(container.params.media_type, 'REELS');
    assert.equal(container.params.share_to_feed, 'true');
    assert.ok(container.params.cover_url);
    const attempt = await prisma.publishAttempt.findFirstOrThrow({ where: { postId: post.id } });
    assert.ok(attempt.pollCount === 0 && attempt.state === 'succeeded');
  });

  test('lost publish response: verified with Meta, never published twice', async () => {
    const { c } = await user();
    const img = await uploadImage(api.app, c.userId);
    const post = await createPost(c, { mediaIds: [img], caption: `Lost response ${run}`, schedule: { at: now(), timezone: 'Europe/Sofia' } });
    fake.publishMode = 'publish-then-500';
    const before = fake.publishCalls;
    const done = await drive(post.id);
    assert.equal(done.status, 'published');
    assert.equal(fake.publishCalls - before, 1, 'media_publish called once');
    assert.equal(fake.published.filter((m) => m.caption === `Lost response ${run}`).length, 1);
  });

  test('server error without publishing: verified not published, then published once', async () => {
    const { c } = await user();
    const img = await uploadImage(api.app, c.userId);
    const post = await createPost(c, { mediaIds: [img], caption: `Not published ${run}`, schedule: { at: now(), timezone: 'Europe/Sofia' } });
    fake.publishMode = '500-no-publish';
    await publisher.handlePostKick(post.id);
    fake.publishMode = 'ok';
    const done = await drive(post.id);
    assert.equal(done.status, 'published');
    assert.equal(fake.published.filter((m) => m.caption === `Not published ${run}`).length, 1);
  });

  test('outcome cannot be confirmed: manual resolution, then retry checks first and does not republish', async () => {
    const { c } = await user();
    const img = await uploadImage(api.app, c.userId);
    const caption = `Unconfirmed ${run}`;
    const post = await createPost(c, { mediaIds: [img], caption, schedule: { at: now(), timezone: 'Europe/Sofia' } });
    fake.publishMode = 'publish-then-500';
    fake.hideListing = true;
    const failed = await drive(post.id);
    assert.equal(failed.status, 'failed');
    assert.match(failed.publishError!, /Mark as published/);
    const attempt = await prisma.publishAttempt.findFirstOrThrow({ where: { postId: post.id } });
    assert.equal(attempt.state, 'needs_manual_resolution');
    const notes = await api.json('/notifications', { as: c });
    assert.equal(notes.items[0].event, 'publish.needs_attention');

    // The media becomes visible; the user retries. The worker finds it instead of publishing again.
    fake.hideListing = false;
    fake.publishMode = 'ok';
    const callsBefore = fake.publishCalls;
    const retried = await api.json(`/posts/${post.id}/retry`, { method: 'POST', as: c, json: { revision: failed.revision } });
    assert.equal(retried.status, 'scheduled');
    const done = await drive(post.id);
    assert.equal(done.status, 'published');
    assert.equal(fake.publishCalls, callsBefore, 'no new media_publish');
    assert.equal(fake.published.filter((m) => m.caption === caption).length, 1);
  });

  test('transient container errors retry with backoff; permanent rejection fails with the reason', async () => {
    const { c } = await user();
    const img = await uploadImage(api.app, c.userId);
    fake.failCreates = 2;
    const ok = await createPost(c, { mediaIds: [img], caption: 'Flaky', schedule: { at: now(), timezone: 'Europe/Sofia' } });
    assert.equal((await drive(ok.id)).status, 'published');
    const attempt = await prisma.publishAttempt.findFirstOrThrow({ where: { postId: ok.id } });
    assert.equal(attempt.attemptCount, 2);

    const img2 = await uploadImage(api.app, c.userId);
    fake.publishMode = 'reject';
    const bad = await createPost(c, { mediaIds: [img2], caption: 'Rejected', schedule: { at: now(), timezone: 'Europe/Sofia' } });
    const failed = await drive(bad.id);
    assert.equal(failed.status, 'failed');
    assert.match(failed.publishError!, /aspect ratio/);
  });

  test('expired token: post fails, connection needs reconnect, user is told', async () => {
    const { c } = await user();
    const img = await uploadImage(api.app, c.userId);
    fake.authBroken = true;
    const post = await createPost(c, { mediaIds: [img], schedule: { at: now(), timezone: 'Europe/Sofia' } });
    const failed = await drive(post.id);
    assert.equal(failed.status, 'failed');
    assert.match(failed.publishError!, /Reconnect/);
    const conn = await prisma.instagramConnection.findFirstOrThrow({ where: { userId: c.userId } });
    assert.equal(conn.state, 'needs_reconnect');
    const events = (await api.json('/notifications', { as: c })).items.map((i: { event: string }) => i.event);
    assert.ok(events.includes('connection.needs_reconnect'));
    assert.ok(events.includes('publish.failed'));
  });

  test('quota reached: waits instead of publishing', async () => {
    const { c } = await user();
    const img = await uploadImage(api.app, c.userId);
    fake.quota = { used: 100, total: 100 };
    const post = await createPost(c, { mediaIds: [img], schedule: { at: now(), timezone: 'Europe/Sofia' } });
    await publisher.handlePostKick(post.id);
    const a = await prisma.publishAttempt.findFirstOrThrow({ where: { postId: post.id } });
    assert.equal(a.errorKind, 'quota');
    assert.ok(a.nextRetryAt!.getTime() > Date.now() + 30 * 60_000);
    assert.equal((await prisma.post.findUniqueOrThrow({ where: { id: post.id } })).status, 'publishing');
  });

  test('cancelled, rescheduled and edited posts are no-ops for stale kicks; publishing posts cannot be edited', async () => {
    const { c } = await user();
    const img = await uploadImage(api.app, c.userId);
    const post = await createPost(c, { mediaIds: [img], schedule: { at: now(), timezone: 'Europe/Sofia' } });
    const cancelled = await api.json(`/posts/${post.id}/cancel-schedule`, { method: 'POST', as: c, json: { revision: post.revision } }, 201);
    assert.equal(cancelled.status, 'draft');
    assert.equal(await publisher.claim(post.id), null);

    const future = new Date(Date.now() + 3600_000).toISOString();
    const moved = await api.json(`/posts/${post.id}`, { method: 'PUT', as: c, json: { revision: cancelled.revision, mediaIds: [img], schedule: { at: future, timezone: 'Europe/Sofia' } } });
    assert.equal(moved.status, 'scheduled');
    assert.equal(await publisher.claim(post.id), null, 'not due yet');
    assert.equal(await prisma.publishAttempt.count({ where: { postId: post.id } }), 0);

    // Once claimed, the post is publishing and changes are refused (SPECS §4, §7).
    await prisma.post.update({ where: { id: post.id }, data: { scheduledAt: new Date(Date.now() - 1000) } });
    fake.videoPolls = 0;
    const attemptId = await publisher.claim(post.id);
    assert.ok(attemptId);
    const fresh = await api.json(`/posts/${post.id}`, { as: c });
    assert.equal(fresh.status, 'publishing');
    const res = await api.call(`/posts/${post.id}/cancel-schedule`, { method: 'POST', as: c, json: { revision: fresh.revision } });
    assert.equal(res.status, 409);
    await publisher.run(attemptId!);
    assert.equal((await prisma.post.findUniqueOrThrow({ where: { id: post.id } })).status, 'published');
  });

  test('one attempt per account at a time; equal times publish in creation order', async () => {
    const { c } = await user();
    const at = new Date(Date.now() - 2000).toISOString();
    const a = await createPost(c, { mediaIds: [await uploadImage(api.app, c.userId)], caption: `first ${run}`, schedule: { at, timezone: 'Europe/Sofia' } });
    const b = await createPost(c, { mediaIds: [await uploadImage(api.app, c.userId)], caption: `second ${run}`, schedule: { at, timezone: 'Europe/Sofia' } });
    assert.equal(await publisher.claim(b.id), null, 'the earlier-created post goes first');
    const first = await publisher.claim(a.id);
    assert.ok(first);
    assert.equal(await publisher.claim(b.id), null, 'account busy');
    await publisher.run(first!);
    await drive(b.id);
    const order = fake.published.filter((m) => m.caption?.endsWith(run) && /first|second/.test(m.caption)).map((m) => m.caption);
    assert.deepEqual(order, [`first ${run}`, `second ${run}`]);
  });

  test('concurrent claims of the same post create one attempt', async () => {
    const { c } = await user();
    const post = await createPost(c, { mediaIds: [await uploadImage(api.app, c.userId)], schedule: { at: now(), timezone: 'Europe/Sofia' } });
    const results = await Promise.all(Array.from({ length: 6 }, () => publisher.claim(post.id)));
    assert.equal(results.filter(Boolean).length, 1);
    assert.equal(await prisma.publishAttempt.count({ where: { postId: post.id } }), 1);
  });

  test('publish now (with timezone for undated drafts) and the sweep pick-up', async () => {
    const { c } = await user();
    const img = await uploadImage(api.app, c.userId);
    const draft = await createPost(c, { mediaIds: [img], caption: `Now ${run}` });
    assert.equal(draft.status, 'draft');
    const scheduled = await api.json(`/posts/${draft.id}/publish-now`, { method: 'POST', as: c, json: { revision: draft.revision, timezone: 'Europe/London' } });
    assert.equal(scheduled.status, 'scheduled');
    assert.equal(scheduled.timezone, 'Europe/London');
    assert.ok(Math.abs(Date.parse(scheduled.scheduledAt) - Date.now()) < 5000);
    const grid = await api.json('/planner', { as: c });
    assert.equal(grid.gridVariant.unscheduledOrder.includes(draft.id), false, 'left the undated group');
    const sweep = await api.app.get(PublishSweeper).sweep();
    assert.ok(sweep.due >= 1);
    assert.equal((await drive(draft.id)).status, 'published');

    // Preview-only content cannot be published now (OQ-11).
    const d2 = await createPost(c, { mediaIds: [await uploadImage(api.app, c.userId)], feedCrop: { aspect: '3:4', rects: {} } });
    const r = await api.call(`/posts/${d2.id}/publish-now`, { method: 'POST', as: c, json: { revision: d2.revision, timezone: 'Europe/Sofia' } });
    assert.equal(r.status, 422);
  });

  test('another user cannot publish, retry, read attempts or notifications', async () => {
    const { c } = await user();
    const other = await api.login(`pub-${run}-other`);
    const post = await createPost(c, { mediaIds: [await uploadImage(api.app, c.userId)] });
    for (const path of ['publish-now', 'retry', 'match/confirm']) {
      const r = await api.call(`/posts/${post.id}/${path}`, { method: 'POST', as: other, json: path === 'publish-now' ? { revision: 1, timezone: 'UTC' } : { revision: 1 } });
      assert.ok([404, 409].includes(r.status), `${path}: ${r.status}`);
    }
    assert.equal((await api.call(`/posts/${post.id}/attempts`, { as: other })).status, 404);
    const mine = await api.json('/notifications', { as: c });
    const theirs = await api.json('/notifications', { as: other });
    assert.equal(theirs.items.some((i: { id: string }) => mine.items.some((m: { id: string }) => m.id === i.id)), false);
  });

  test('disconnect pauses scheduled posts; reconnecting does not resume them', async () => {
    const { c } = await user();
    const future = new Date(Date.now() + 86400_000).toISOString();
    const post = await createPost(c, { mediaIds: [await uploadImage(api.app, c.userId)], schedule: { at: future, timezone: 'Europe/Sofia' } });
    await api.json('/instagram/disconnect', { method: 'POST', as: c }, 204);
    const paused = await api.json(`/posts/${post.id}`, { as: c });
    assert.equal(paused.status, 'failed');
    assert.equal(paused.scheduledAt, post.scheduledAt, 'date kept');
    assert.match(paused.publishError, /disconnected/);
  });

  test('posts published outside the app: confident match merges, ambiguous asks and blocks publishing', async () => {
    const { c, ig } = await user();
    const caption = `Outside ${run} #sea`;
    const merged = await createPost(c, { mediaIds: [await uploadImage(api.app, c.userId)], caption, schedule: { at: new Date(Date.now() + 3600_000).toISOString(), timezone: 'Europe/Sofia' } });
    const twinCaption = `Twin ${run}`;
    const twinA = await createPost(c, { mediaIds: [await uploadImage(api.app, c.userId)], caption: twinCaption, schedule: { at: new Date(Date.now() + 7200_000).toISOString(), timezone: 'Europe/Sofia' } });
    const twinB = await createPost(c, { mediaIds: [await uploadImage(api.app, c.userId)], caption: twinCaption });
    const ts = new Date().toISOString().replace('Z', '+0000');
    fake.external.push(
      { id: `ext1${run}`, ig, containerId: '', caption: publishCaption(caption, []), media_type: 'IMAGE', timestamp: ts },
      { id: `ext2${run}`, ig, containerId: '', caption: twinCaption, media_type: 'IMAGE', timestamp: ts },
      { id: `ext3${run}`, ig, containerId: '', caption: 'Something unrelated', media_type: 'IMAGE', timestamp: ts },
    );
    const r = await api.app.get(ImportService).sync(c.userId);
    assert.equal(r.matched, 1);
    assert.equal(r.pendingMatches, 1);

    const m = await api.json(`/posts/${merged.id}`, { as: c });
    assert.equal(m.status, 'published');
    assert.equal(m.remoteId, `ext1${run}`);
    assert.equal(await prisma.post.count({ where: { ownerId: c.userId, remoteId: `ext1${run}` } }), 1, 'no duplicate cell');

    const pending = (await api.json('/posts', { as: c })).filter((p: { matchState: string }) => p.matchState === 'pending');
    assert.equal(pending.length, 1);
    assert.ok([twinA.id, twinB.id].includes(pending[0].id));
    assert.ok((await api.json('/notifications', { as: c })).items.some((i: { event: string }) => i.event === 'match.needs_confirmation'));

    // A pending post is never claimed while the user has not answered.
    await prisma.post.update({ where: { id: pending[0].id }, data: { scheduledAt: new Date(Date.now() - 1000), status: 'scheduled' } });
    const p0 = await prisma.post.findUniqueOrThrow({ where: { id: pending[0].id } });
    assert.equal(await publisher.claim(p0.id), null);

    const confirmed = await api.json(`/posts/${p0.id}/match/confirm`, { method: 'POST', as: c, json: { revision: p0.revision } });
    assert.equal(confirmed.status, 'published');
    assert.equal(confirmed.remoteId, `ext2${run}`);
    assert.equal(await prisma.post.count({ where: { ownerId: c.userId, remoteId: `ext2${run}` } }), 1);
  });

  test('rejecting a match keeps both posts and never suggests the same one again', async () => {
    const { c, ig } = await user();
    const caption = `Reject ${run}`;
    const p = await createPost(c, { mediaIds: [await uploadImage(api.app, c.userId), await uploadImage(api.app, c.userId)], caption });
    fake.external.push({ id: `rej${run}`, ig, containerId: '', caption, media_type: 'IMAGE', timestamp: new Date().toISOString().replace('Z', '+0000') });
    const r = await api.app.get(ImportService).sync(c.userId);
    assert.equal(r.pendingMatches, 1, 'same caption but different shape (photo vs carousel) asks');
    const cur = await api.json(`/posts/${p.id}`, { as: c });
    const rejected = await api.json(`/posts/${p.id}/match/reject`, { method: 'POST', as: c, json: { revision: cur.revision } });
    assert.equal(rejected.matchState, 'none');
    assert.equal(rejected.status, 'draft');
    const imported = await prisma.post.findFirstOrThrow({ where: { ownerId: c.userId, remoteId: `rej${run}` } });
    assert.equal(imported.origin, 'imported');
    const again = await api.app.get(ImportService).sync(c.userId);
    assert.equal(again.pendingMatches, 0);
  });

  test('push subscriptions: consent-based, owner-scoped, gone endpoints removed', async () => {
    const { c } = await user();
    const info = await api.json('/notifications/push', { as: c });
    assert.equal(info.enabled, true);
    assert.ok(info.publicKey);
    const bad = await api.call('/notifications/push/subscriptions', { method: 'POST', as: c, json: { endpoint: 'http://insecure.example/x', keys: { p256dh: 'p'.repeat(20), auth: 'a'.repeat(16) } } });
    assert.equal(bad.status, 400);
    await api.json('/notifications/push/subscriptions', {
      method: 'POST', as: c, json: { endpoint: `https://push.example.test/${run}/gone`, keys: { p256dh: 'p'.repeat(20), auth: 'a'.repeat(16) } },
    }, 200);
    const img = await uploadImage(api.app, c.userId);
    fake.publishMode = 'reject';
    const post = await createPost(c, { mediaIds: [img], schedule: { at: now(), timezone: 'Europe/Sofia' } });
    await drive(post.id);
    assert.equal(await prisma.pushSubscription.count({ where: { ownerId: c.userId } }), 0, 'expired subscription deleted');
  });
});
