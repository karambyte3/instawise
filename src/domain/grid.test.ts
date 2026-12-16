/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { orderProfileGrid, orderReelsTab, thumbnailAssetId, variantAfterSave } from './grid.ts';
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
