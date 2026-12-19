/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  correctImportedOrder,
  importedGridOrder,
  orderProfileGrid,
  orderReelsTab,
  planReorder,
  resetImportedOrder,
  restoreOriginalOrder,
  setArchived,
  thumbnailAssetId,
  togglePin,
  variantAfterSave,
} from './grid.ts';
import type { GridVariant, Post } from './types';

const variant = (v: Partial<GridVariant> = {}): GridVariant => ({
  id: 'v',
  profileId: 'p',
  pinnedPostIds: [],
  archivedPostIds: [],
  unscheduledOrder: [],
  originalImportedOrder: null,
  ...v,
});

const imported = (id: string, publishedAt: string, extra: Partial<Post> = {}): Post => ({
  id,
  profileId: 'p',
  origin: 'imported',
  status: 'published',
  kind: 'photo',
  mediaIds: [`${id}-m`],
  publishedAt,
  ...extra,
});

const planned = (id: string, scheduledAt?: string, extra: Partial<Post> = {}): Post => ({
  id,
  profileId: 'p',
  origin: 'planned',
  status: scheduledAt ? 'scheduled' : 'draft',
  kind: 'photo',
  mediaIds: [`${id}-m`],
  scheduledAt,
  timezone: scheduledAt ? 'Europe/Sofia' : undefined,
  ...extra,
});

const ids = (posts: Post[]) => posts.map((p) => p.id);

test('pinned → unscheduled → scheduled (newest first) → imported (newest first)', () => {
  const posts = [
    imported('i1', '2026-11-01T10:00:00Z'),
    imported('i2', '2026-11-20T10:00:00Z'),
    planned('s1', '2026-12-10T17:00:00Z'),
    planned('s2', '2026-12-12T17:00:00Z'),
    planned('d1'),
    planned('d2'),
    imported('pin', '2026-01-01T10:00:00Z'),
  ];
  const result = orderProfileGrid(posts, variant({ pinnedPostIds: ['pin'], unscheduledOrder: ['d2', 'd1'] }));
  assert.deepEqual(ids(result), ['pin', 'd2', 'd1', 's2', 's1', 'i2', 'i1']);
});

test('archived, removed, published planned and non-feed Reels are hidden', () => {
  const posts = [
    imported('i1', '2026-11-01T10:00:00Z'),
    imported('arch', '2026-11-02T10:00:00Z'),
    imported('reelOnly', '2026-11-03T10:00:00Z', { kind: 'reel', isSharedToFeed: false }),
    planned('gone', undefined, { status: 'removed' }),
    planned('done', '2026-11-05T10:00:00Z', { status: 'published' }),
  ];
  assert.deepEqual(ids(orderProfileGrid(posts, variant({ archivedPostIds: ['arch'] }))), ['i1']);
});

test('at most 3 pins; a planned post can be pinned', () => {
  const posts = ['a', 'b', 'c', 'd'].map((id, i) => imported(id, `2026-11-0${i + 1}T10:00:00Z`));
  posts.push(planned('p1', '2026-12-10T17:00:00Z'));
  const result = orderProfileGrid(posts, variant({ pinnedPostIds: ['p1', 'a', 'b', 'c'] }));
  assert.deepEqual(ids(result).slice(0, 3), ['p1', 'a', 'b']);
  assert.equal(result.length, 5);
});

test('hand-corrected original order overrides timestamps', () => {
  const posts = [imported('a', '2026-11-01T10:00:00Z'), imported('b', '2026-11-02T10:00:00Z')];
  assert.deepEqual(ids(orderProfileGrid(posts, variant({ originalImportedOrder: ['a', 'b'] }))), ['a', 'b']);
});

test('Reels tab includes non-feed Reels; thumbnails use first slide or cover', () => {
  const reel = imported('r', '2026-11-03T10:00:00Z', { kind: 'reel', isSharedToFeed: false, coverAssetId: 'cov' });
  const carousel = imported('c', '2026-11-04T10:00:00Z', { kind: 'carousel', mediaIds: ['s1', 's2'] });
  assert.deepEqual(ids(orderReelsTab([reel, carousel], variant())), ['r']);
  assert.equal(thumbnailAssetId(reel), 'cov');
  assert.equal(thumbnailAssetId(carousel), 's1');
});

test('saving planned posts keeps the unscheduled order and pins consistent', () => {
  const v = variant({ unscheduledOrder: ['a'], pinnedPostIds: ['b'] });
  const draftB = planned('b');
  const v1 = variantAfterSave(v, draftB);
  assert.deepEqual(v1.unscheduledOrder, ['b', 'a']);
  assert.deepEqual(variantAfterSave(v1, draftB).unscheduledOrder, ['b', 'a']);
  const scheduledB = planned('b', '2026-12-20T17:00:00Z');
  assert.deepEqual(variantAfterSave(v1, scheduledB).unscheduledOrder, ['a']);
  const removedB = { ...draftB, status: 'removed' as const };
  const v2 = variantAfterSave(v1, removedB);
  assert.deepEqual(v2.unscheduledOrder, ['a']);
  assert.deepEqual(v2.pinnedPostIds, []);
});

const sample = () => [
  planned('d1'),
  planned('s1', '2026-12-10T17:00:00Z'),
  planned('s2', '2026-12-12T17:00:00Z'),
  imported('i1', '2026-11-01T10:00:00Z'),
  imported('i2', '2026-11-20T10:00:00Z'),
];

test('reorder swaps date slots of scheduled posts', () => {
  const plan = planReorder(sample(), variant({ unscheduledOrder: ['d1'] }), ['d1', 's1', 's2', 'i2', 'i1']);
  assert.deepEqual(plan.order, ['d1', 's1', 's2', 'i2', 'i1']);
  assert.deepEqual(
    plan.scheduleChanges.map((c) => [c.postId, c.to.at]),
    [
      ['s1', '2026-12-12T17:00:00Z'],
      ['s2', '2026-12-10T17:00:00Z'],
    ],
  );
  assert.equal(plan.simulatedOrder, null);
  assert.equal(plan.keptDateGroups, false);
});

test('reorder never moves an undated post among dated ones', () => {
  const plan = planReorder(sample(), variant({ unscheduledOrder: ['d1'] }), ['s2', 's1', 'd1', 'i2', 'i1']);
  assert.deepEqual(plan.order, ['d1', 's2', 's1', 'i2', 'i1']);
  assert.equal(plan.keptDateGroups, true);
  assert.deepEqual(plan.scheduleChanges, []);
});

test('moving an imported post is stored as a simulation and can be restored', () => {
  const v = variant({ unscheduledOrder: ['d1'] });
  const plan = planReorder(sample(), v, ['i1', 'd1', 's2', 's1', 'i2']);
  assert.deepEqual(plan.simulatedOrder, ['i1', 'd1', 's2', 's1', 'i2']);
  const simulated = { ...v, simulatedOrder: plan.simulatedOrder };
  assert.deepEqual(ids(orderProfileGrid(sample(), simulated)), ['i1', 'd1', 's2', 's1', 'i2']);
  // A new post keeps its derived place inside a simulated layout.
  const withNew = [...sample(), planned('d0')];
  assert.deepEqual(ids(orderProfileGrid(withNew, { ...simulated, unscheduledOrder: ['d0', 'd1'] })), [
    'd0', 'i1', 'd1', 's2', 's1', 'i2',
  ]);
  assert.deepEqual(ids(orderProfileGrid(sample(), restoreOriginalOrder(simulated))), ['d1', 's2', 's1', 'i2', 'i1']);
});

test('pins: max 3, newest pin first; archiving unpins', () => {
  let v = variant();
  for (const id of ['a', 'b', 'c']) {
    const r = togglePin(v, id);
    assert.ok(r.ok);
    v = r.variant;
  }
  assert.deepEqual(v.pinnedPostIds, ['c', 'b', 'a']);
  assert.deepEqual(togglePin(v, 'd'), { ok: false, reason: 'max' });
  const archived = setArchived(v, 'b', true);
  assert.deepEqual(archived.pinnedPostIds, ['c', 'a']);
  assert.deepEqual(archived.archivedPostIds, ['b']);
  assert.deepEqual(setArchived(archived, 'b', false).archivedPostIds, []);
});

test('corrected Instagram order: saved once, new imports on top, hidden posts kept, reset', () => {
  const posts = [
    imported('a', '2026-12-03T10:00:00Z'),
    imported('b', '2026-12-02T10:00:00Z'),
    imported('c', '2026-12-01T10:00:00Z'),
    imported('r', '2026-11-30T10:00:00Z', { kind: 'reel', isSharedToFeed: false }),
    planned('p1'),
  ];
  const base = variant({ archivedPostIds: ['c'] });
  assert.deepEqual(ids(importedGridOrder(posts, base)), ['a', 'b']);

  const corrected = correctImportedOrder(posts, base, ['b', 'a']);
  assert.deepEqual(corrected.originalImportedOrder, ['b', 'a', 'c', 'r']);
  assert.deepEqual(ids(orderProfileGrid(posts, corrected)), ['p1', 'b', 'a']);

  const later = [...posts, imported('n', '2026-12-05T10:00:00Z')];
  assert.deepEqual(ids(importedGridOrder(later, corrected)), ['n', 'b', 'a'], 'new imports go on top');

  assert.deepEqual(ids(orderProfileGrid(posts, resetImportedOrder(corrected))), ['p1', 'a', 'b']);
});

test('a planned post published by the app takes the place of its Instagram post (one cell, no marker)', () => {
  const live: Post = {
    ...planned('live', '2026-12-10T10:00:00Z'),
    status: 'published',
    remoteId: 'ig-live',
    publishedAt: '2026-12-10T10:00:05Z',
  };
  const marked: Post = { ...planned('marked', '2026-12-09T10:00:00Z'), status: 'published' };
  const posts = [imported('old', '2026-12-01T10:00:00Z'), imported('new', '2026-12-12T10:00:00Z'), live, marked, planned('next', '2026-12-20T10:00:00Z')];
  const order = orderProfileGrid(posts, variant()).map((p) => p.id);
  assert.deepEqual(order, ['next', 'new', 'live', 'old'], 'published planned post sits among Instagram posts by time; manual "mark as published" without remote ID stays hidden');
  const plan = planReorder(posts, variant(), ['live', 'next', 'new', 'old']);
  assert.equal(plan.scheduleChanges.length, 0, 'a published post never gets a date swap');
});

test('equal scheduled times: shown in the order the server publishes them (created first = lower)', () => {
  const at = '2026-12-20T10:00:00Z';
  const a = { ...planned('a', at), createdAt: '2026-12-01T00:00:00Z' };
  const b = { ...planned('b', at), createdAt: '2026-12-02T00:00:00Z' };
  const c = { ...planned('c', at), createdAt: '2026-12-02T00:00:00Z' };
  assert.deepEqual(orderProfileGrid([a, c, b], variant()).map((p) => p.id), ['c', 'b', 'a']);
});
