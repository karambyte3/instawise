/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  centeredCrop,
  closestFeedAspect,
  composeRect,
  ensureCrop,
  GRID_ASPECT,
  gridThumbnailRect,
  imageLayoutForCrop,
  MAX_ZOOM,
  panCrop,
  rectAspect,
  zoomCrop,
} from './crop.ts';
import type { Post } from './types';

const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≈ ${b}`);

test('centred crop of a landscape image to 3:4 keeps full height', () => {
  const r = centeredCrop({ width: 4000, height: 3000 }, GRID_ASPECT);
  close(r.h, 1);
  close(r.w, 0.5625);
  close(r.x, (1 - 0.5625) / 2);
  close(rectAspect({ width: 4000, height: 3000 }, r), 0.75);
});

test('centred crop of a tall image to 1.91:1 keeps full width', () => {
  const r = centeredCrop({ width: 1080, height: 1350 }, 1.91);
  close(r.w, 1);
  close(r.y, (1 - r.h) / 2);
});

test('pan is clamped to the image', () => {
  const r = centeredCrop({ width: 4000, height: 3000 }, 1);
  const moved = panCrop(r, 1, 1);
  close(moved.x, 1 - r.w);
  close(moved.y, 0);
});

test('zoom keeps aspect and is limited to MAX_ZOOM', () => {
  const base = { width: 3000, height: 4000 };
  const r = centeredCrop(base, 4 / 5);
  const z = zoomCrop(r, base, 4 / 5, 100);
  close(z.w, r.w / MAX_ZOOM);
  close(rectAspect(base, z), 4 / 5);
  const out = zoomCrop(z, base, 4 / 5, 0.0001);
  close(out.w, r.w);
});

test('invalid or mismatched crops fall back to centre', () => {
  const base = { width: 1000, height: 1000 };
  assert.deepEqual(ensureCrop(undefined, base, 1), centeredCrop(base, 1));
  const square = { x: 0, y: 0, w: 1, h: 1 };
  assert.deepEqual(ensureCrop(square, base, 0.75), centeredCrop(base, 0.75));
  assert.deepEqual(ensureCrop(square, base, 1), square);
});

test('compose and layout', () => {
  const outer = { x: 0.2, y: 0.1, w: 0.5, h: 0.8 };
  const inner = { x: 0.5, y: 0.5, w: 0.5, h: 0.5 };
  assert.deepEqual(composeRect(outer, inner), { x: 0.45, y: 0.5, w: 0.25, h: 0.4 });
  const l = imageLayoutForCrop({ x: 0.25, y: 0, w: 0.5, h: 1 }, { width: 100, height: 200 });
  assert.deepEqual(l, { width: 200, height: 200, left: -50, top: -0 });
});

test('closest feed aspect', () => {
  const all = ['4:5', '1:1', '1.91:1', '3:4'] as const;
  assert.equal(closestFeedAspect({ width: 4000, height: 3000 }, [...all]), '1:1');
  assert.equal(closestFeedAspect({ width: 3000, height: 4000 }, [...all]), '3:4');
  assert.equal(closestFeedAspect({ width: 1080, height: 1350 }, [...all]), '4:5');
  assert.equal(closestFeedAspect({ width: 1920, height: 1080 }, [...all]), '1.91:1');
});

const post = (p: Partial<Post>): Post => ({
  id: 'p', profileId: 'pr', origin: 'planned', status: 'draft', kind: 'photo', mediaIds: ['a'], ...p,
});

test('grid thumbnail: imported post without crops = centre 3:4 of the full image', () => {
  const asset = { id: 'a', width: 1080, height: 1080 };
  const r = gridThumbnailRect(post({ origin: 'imported' }), asset);
  assert.deepEqual(r, centeredCrop(asset, GRID_ASPECT));
});

test('grid thumbnail sits inside the feed crop', () => {
  const asset = { id: 'a', width: 4000, height: 3000 };
  const feed = centeredCrop(asset, 1); // square in the middle
  const r = gridThumbnailRect(
    post({ feedCrop: { aspect: '1:1', rects: { a: feed } }, gridCrop: { x: 0, y: 0, w: 0.75, h: 1 } }),
    asset,
  );
  close(r.x, feed.x);
  close(r.w, feed.w * 0.75);
  close(r.h, 1);
});

test('Reel grid thumbnail is a 3:4 crop of the full cover', () => {
  const cover = { id: 'c', width: 1080, height: 1920 };
  const r = gridThumbnailRect(post({ kind: 'reel', mediaIds: ['v'], coverAssetId: 'c' }), cover);
  close(rectAspect(cover, r), GRID_ASPECT);
  close(r.w, 1);
});
