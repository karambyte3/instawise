/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { GridVariant, MediaAsset, Post } from '../domain/types';
import { assetToRow, postToRow, rowToAsset, rowToPost, rowToVariant, upsertSql, variantToRow } from './mappers.ts';

const now = '2026-12-16T10:00:00.000Z';

test('post round trip keeps every field', () => {
  const post: Post = {
    id: 'p1', profileId: 'pr', origin: 'planned', status: 'scheduled', kind: 'carousel',
    mediaIds: ['a', 'b'], caption: "It's \"quoted\"", hashtags: ['sea'], location: 'Sofia',
    scheduledAt: '2026-12-20T17:00:00.000Z', timezone: 'Europe/Sofia',
    feedCrop: { aspect: '4:5', rects: { a: { x: 0.1, y: 0, w: 0.8, h: 1 } } },
    gridCrop: { x: 0, y: 0, w: 1, h: 1 }, isSharedToFeed: false, createdAt: now, updatedAt: now,
  };
  assert.deepEqual(rowToPost(postToRow(post, now)), { ...post, coverAssetId: undefined, coverFrameMs: undefined, publishedAt: undefined, remoteId: undefined });
});

test('asset and variant round trip', () => {
  const asset: MediaAsset = { id: 'a', kind: 'video', ref: 'media/a.mp4', posterRef: 'media/a-poster.jpg', width: 1080, height: 1920, durationSec: 12.5, fileSizeBytes: 1000, mimeType: 'video/mp4', createdAt: now };
  assert.deepEqual(rowToAsset(assetToRow(asset, now)), asset);
  const v: GridVariant = { id: 'v', profileId: 'pr', pinnedPostIds: ['x'], archivedPostIds: [], unscheduledOrder: ['p1'], originalImportedOrder: null };
  assert.deepEqual(rowToVariant(variantToRow(v)), v);
});

test('upsert SQL uses bound parameters only', () => {
  const evil = "x'); --";
  const { sql, params } = upsertSql('t', { id: evil, n: 1 });
  assert.equal(sql, 'INSERT INTO t (id, n) VALUES ($id, $n) ON CONFLICT(id) DO UPDATE SET n = excluded.n');
  assert.equal(params.$id, evil);
});
