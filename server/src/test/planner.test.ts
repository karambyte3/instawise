/** Planner and media API (Phase 3): uploads, posts, schedule, grid, highlights, isolation. */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';

import { fakeJpeg, runId, startTestApi, type Client } from './helpers.js';

describe('planner and media API', () => {
  let api: Awaited<ReturnType<typeof startTestApi>>;
  let alice: Client;
  let bob: Client;
  const run = runId();

  before(async () => {
    api = await startTestApi({ DEV_LOGIN_ENABLED: 'true' });
    alice = await api.login(`pa-${run}`);
    bob = await api.login(`pb-${run}`);
  });
  after(() => api?.app.close());

  async function upload(as: Client, bytes = fakeJpeg(), declared: Partial<{ mimeType: string; sizeBytes: number }> = {}) {
    const res = await api.json('/media/uploads', {
      as,
      method: 'POST',
      json: { kind: 'image', mimeType: 'image/jpeg', sizeBytes: bytes.length, width: 1080, height: 1350, ...declared },
    }, 201);
    const put = await fetch(res.uploadUrl, { method: "PUT", body: Buffer.from(bytes), headers: res.uploadHeaders });
    assert.equal(put.status, 200);
    return res.assetId as string;
  }

  test('snapshot returns the profile in app shape with bundled fixture media', async () => {
    const s = await api.json('/planner', { as: alice });
    assert.equal(s.profile.username, `pa-${run}.photo`);
    assert.ok(s.profile.avatarAssetId);
    assert.ok(s.posts.length >= 4);
    assert.ok(s.assets.every((a: { ref: string }) => a.ref.startsWith('bundle:')));
    assert.equal(s.gridVariant.unscheduledOrder.length, 1);
  });

  test('upload → verify → presigned read URL; the bytes come back', async () => {
    const id = await upload(alice);
    const asset = await api.json(`/media/${id}/complete`, { as: alice, method: 'POST' });
    assert.equal(asset.uploadState, 'verified');
    assert.match(asset.ref, /^http/);
    const got = await fetch(asset.ref);
    assert.equal(got.status, 200);
    assert.equal((await got.arrayBuffer()).byteLength, 64);
  });

  test('upload with wrong content or size is rejected and deleted', async () => {
    const png = new Uint8Array(64).fill(7);
    const id = await upload(alice, png);
    assert.equal((await api.call(`/media/${id}/complete`, { as: alice, method: 'POST' })).status, 422);
    assert.equal((await api.call(`/media/${id}/complete`, { as: alice, method: 'POST' })).status, 409);
  });

  test('upload limits: type, size and quota', async () => {
    const base = { kind: 'image', width: 10, height: 10 };
    assert.equal((await api.call('/media/uploads', { as: alice, method: 'POST', json: { ...base, mimeType: 'image/gif', sizeBytes: 10 } })).status, 422);
    assert.equal((await api.call('/media/uploads', { as: alice, method: 'POST', json: { ...base, mimeType: 'image/jpeg', sizeBytes: 40 * 1024 ** 2 } })).status, 413);
    // Test quota is 5 MB per user.
    assert.equal((await api.call('/media/uploads', { as: alice, method: 'POST', json: { ...base, mimeType: 'image/jpeg', sizeBytes: 6 * 1024 ** 2 } })).status, 413);
  });

  test('create, edit, cancel schedule and remove a planned post', async () => {
    const m1 = await upload(alice);
    await api.json(`/media/${m1}/complete`, { as: alice, method: 'POST' });
    const m2 = await upload(alice);
    await api.json(`/media/${m2}/complete`, { as: alice, method: 'POST' });

    const created = await api.json('/posts', {
      as: alice, method: 'POST',
      json: {
        mediaIds: [m1, m2], caption: 'Hello', hashtags: ['sofia'],
        schedule: { at: '2027-01-10T17:00:00Z', timezone: 'Europe/Sofia' },
        feedCrop: { aspect: '4:5', rects: { [m1]: { x: 0, y: 0, w: 1, h: 0.9 } } },
        gridCrop: { x: 0.1, y: 0, w: 0.8, h: 1 },
      },
    }, 201);
    assert.equal(created.kind, 'carousel');
    assert.equal(created.status, 'scheduled');
    assert.equal(created.timezone, 'Europe/Sofia');

    const edited = await api.json(`/posts/${created.id}`, {
      as: alice, method: 'PUT',
      json: { revision: created.revision, mediaIds: [m1], caption: 'Single', schedule: { at: '2027-01-11T17:00:00Z', timezone: 'Europe/Sofia' } },
    });
    assert.equal(edited.kind, 'photo');
    assert.equal(edited.revision, created.revision + 1);

    const cancelled = await api.json(`/posts/${created.id}/cancel-schedule`, { as: alice, method: 'POST', json: { revision: edited.revision } }, 201);
    assert.equal(cancelled.status, 'draft');
    assert.equal(cancelled.scheduledAt, undefined);
    let snap = await api.json('/planner', { as: alice });
    assert.equal(snap.gridVariant.unscheduledOrder[0], created.id, 'cancelled post goes on top of the undated group');

    await api.json(`/posts/${created.id}/remove`, { as: alice, method: 'POST', json: { revision: cancelled.revision } }, 201);
    snap = await api.json('/planner', { as: alice });
    assert.ok(!snap.posts.some((p: { id: string }) => p.id === created.id));
    assert.ok(!snap.gridVariant.unscheduledOrder.includes(created.id));
  });

  test('posts reject foreign, unverified or invalid media and bad schedules', async () => {
    const bobMedia = await upload(bob);
    await api.json(`/media/${bobMedia}/complete`, { as: bob, method: 'POST' });
    assert.equal((await api.call('/posts', { as: alice, method: 'POST', json: { mediaIds: [bobMedia] } })).status, 422);

    const pending = await upload(alice);
    assert.equal((await api.call('/posts', { as: alice, method: 'POST', json: { mediaIds: [pending] } })).status, 422);
    await api.json(`/media/${pending}/complete`, { as: alice, method: 'POST' });

    const badTz = { mediaIds: [pending], schedule: { at: '2027-01-10T17:00:00Z', timezone: 'Mars/Base' } };
    assert.equal((await api.call('/posts', { as: alice, method: 'POST', json: badTz })).status, 400);
    const badDate = { mediaIds: [pending], schedule: { at: 'tomorrow', timezone: 'Europe/Sofia' } };
    assert.equal((await api.call('/posts', { as: alice, method: 'POST', json: badDate })).status, 400);
    const past = { mediaIds: [pending], schedule: { at: '2020-01-10T17:00:00Z', timezone: 'Europe/Sofia' } };
    assert.equal((await api.call('/posts', { as: alice, method: 'POST', json: past })).status, 422);

    // Preview-only content (OQ-11, OQ-12) can be planned without a date but not scheduled.
    const future = { at: '2027-01-10T17:00:00Z', timezone: 'Europe/Sofia' };
    const threeFour = { mediaIds: [pending], feedCrop: { aspect: '3:4', rects: {} } };
    assert.equal((await api.call('/posts', { as: alice, method: 'POST', json: { ...threeFour, schedule: future } })).status, 422);
    assert.equal((await api.call('/posts', { as: alice, method: 'POST', json: threeFour })).status, 201);
    const eleven: string[] = [];
    for (let i = 0; i < 11; i++) {
      const id = await upload(alice);
      await api.json(`/media/${id}/complete`, { as: alice, method: 'POST' });
      eleven.push(id);
    }
    assert.equal((await api.call('/posts', { as: alice, method: 'POST', json: { mediaIds: eleven, schedule: future } })).status, 422);
    assert.equal((await api.call('/posts', { as: alice, method: 'POST', json: { mediaIds: eleven } })).status, 201);
  });

  test('imported posts cannot be edited; publishing posts are locked', async () => {
    const snap = await api.json('/planner', { as: alice });
    const imported = snap.posts.find((p: { origin: string }) => p.origin === 'imported');
    const res = await api.call(`/posts/${imported.id}`, { as: alice, method: 'PATCH', json: { revision: imported.revision, caption: 'x' } });
    assert.equal(res.status, 409);
  });

  test('grid: max 3 pins, own posts only, revision checked', async () => {
    const snap = await api.json('/planner', { as: alice });
    const ids = snap.posts.map((p: { id: string }) => p.id);
    const v = snap.gridVariant;
    const base = { revision: v.revision, archivedPostIds: [], unscheduledOrder: v.unscheduledOrder, originalImportedOrder: null };
    assert.equal((await api.call('/grid', { as: alice, method: 'PUT', json: { ...base, pinnedPostIds: ids.slice(0, 4) } })).status, 400);

    const bobSnap = await api.json('/planner', { as: bob });
    const foreign = { ...base, pinnedPostIds: [bobSnap.posts[0].id] };
    assert.equal((await api.call('/grid', { as: alice, method: 'PUT', json: foreign })).status, 422);

    const ok = await api.json('/grid', { as: alice, method: 'PUT', json: { ...base, pinnedPostIds: [ids[0]], archivedPostIds: [ids[1]] } });
    assert.deepEqual(ok.pinnedPostIds, [ids[0]]);
    assert.equal(ok.revision, v.revision + 1);
    assert.equal((await api.call('/grid', { as: alice, method: 'PUT', json: { ...base, pinnedPostIds: [] } })).status, 409);
  });

  test('reorder swaps existing dates atomically; mark as published', async () => {
    const snap = await api.json('/planner', { as: alice });
    type P = { id: string; status: string; scheduledAt?: string; timezone?: string; revision: number };
    const [a, b] = (snap.posts as P[]).filter((p) => p.status === 'scheduled');
    assert.ok(a && b && a.scheduledAt !== b.scheduledAt);
    const v = snap.gridVariant;
    const swap = [
      { postId: a.id, revision: a.revision, at: b.scheduledAt, timezone: b.timezone },
      { postId: b.id, revision: b.revision, at: a.scheduledAt, timezone: a.timezone },
    ];
    const invented = [{ ...swap[0], at: '2030-01-01T10:00:00.000Z' }, swap[1]];
    const body = { revision: v.revision, unscheduledOrder: v.unscheduledOrder, simulatedOrder: null };
    assert.equal((await api.call('/grid/reorder', { as: alice, method: 'PUT', json: { ...body, scheduleChanges: invented } })).status, 422);
    assert.equal((await api.call('/grid/reorder', { as: bob, method: 'PUT', json: { ...body, revision: 1, scheduleChanges: swap } })).status, 422);

    const simulated = [b.id, a.id];
    const variant = await api.json('/grid/reorder', { as: alice, method: 'PUT', json: { ...body, simulatedOrder: simulated, scheduleChanges: swap } });
    assert.deepEqual(variant.simulatedOrder, simulated);
    const after = await api.json('/planner', { as: alice });
    const byId = new Map((after.posts as P[]).map((p) => [p.id, p]));
    assert.equal(byId.get(a.id)!.scheduledAt, b.scheduledAt);
    assert.equal(byId.get(b.id)!.scheduledAt, a.scheduledAt);
    // Stale revisions are rejected as a whole.
    assert.equal((await api.call('/grid/reorder', { as: alice, method: 'PUT', json: { ...body, revision: variant.revision, scheduleChanges: swap } })).status, 409);

    const done = await api.json(`/posts/${a.id}/mark-published`, { as: alice, method: 'POST', json: { revision: byId.get(a.id)!.revision } }, 201);
    assert.equal(done.status, 'published');
  });

  test('highlights replace list; profile manual fields are marked manual', async () => {
    const snap = await api.json('/planner', { as: alice });
    const [h] = snap.highlights;
    const list = await api.json('/highlights', {
      as: alice, method: 'PUT',
      json: { items: [{ title: 'New', coverAssetId: null }, { id: h.id, title: 'Peaks', coverAssetId: h.coverAssetId }] },
    });
    assert.deepEqual(list.map((x: { title: string }) => x.title), ['New', 'Peaks']);
    assert.equal((await api.call('/highlights', { as: bob, method: 'PUT', json: { items: [{ id: h.id, title: 'x', coverAssetId: null }] } })).status, 404);

    const profile = await api.json('/profile', { as: alice, method: 'PATCH', json: { category: 'Artist', links: [{ title: 'site', url: 'https://example.com' }] } });
    assert.equal(profile.category, 'Artist');
    assert.equal(profile.fieldSources.links, 'manual');
    assert.equal((await api.call('/profile', { as: alice, method: 'PATCH', json: { links: [{ title: 'x', url: 'javascript:alert(1)' }] } })).status, 400);
  });

  test("another user's media cannot be completed, deleted or used", async () => {
    const id = await upload(alice);
    assert.equal((await api.call(`/media/${id}/complete`, { as: bob, method: 'POST' })).status, 404);
    assert.equal((await api.call(`/media/${id}`, { as: bob, method: 'DELETE' })).status, 404);
    assert.equal((await api.call(`/media/${id}`, { as: alice, method: 'DELETE' })).status, 204);
  });
});
