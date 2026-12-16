/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildPost, deriveKind, draftFromPost, parseHashtags, validateDraft, type PostDraft } from './draft.ts';
import type { MediaAsset } from './types';

import limits from '../config/instagramLimits.json' with { type: 'json' };

const assets: Record<string, MediaAsset> = {
  img: { id: 'img', kind: 'image', ref: 'media/img.jpg', width: 4000, height: 3000, mimeType: 'image/jpeg' },
  img2: { id: 'img2', kind: 'image', ref: 'media/img2.jpg', width: 1080, height: 1350, mimeType: 'image/jpeg' },
  vid: { id: 'vid', kind: 'video', ref: 'media/vid.mp4', width: 1080, height: 1920, durationSec: 30, mimeType: 'video/mp4' },
  long: { id: 'long', kind: 'video', ref: 'media/long.mp4', width: 1080, height: 1920, durationSec: 600, mimeType: 'video/mp4' },
};

const draft = (d: Partial<PostDraft>): PostDraft => ({
  id: 'p1', mediaIds: ['img'], feedAspect: '4:5', feedRects: {}, caption: '', hashtagsText: '', location: '', schedule: null, ...d,
});

const L = limits as Parameters<typeof validateDraft>[2];

test('kind is derived from media', () => {
  assert.equal(deriveKind([], assets), null);
  assert.equal(deriveKind(['img'], assets), 'photo');
  assert.equal(deriveKind(['vid'], assets), 'reel');
  assert.equal(deriveKind(['img', 'vid'], assets), 'carousel');
});

test('hashtags are normalised', () => {
  assert.deepEqual(parseHashtags('#sea, sunset  #Sofia #sea ##x bad-tag'), ['sea', 'sunset', 'Sofia', 'x']);
});

test('validation follows Instagram limits', () => {
  assert.deepEqual(validateDraft(draft({}), assets, L), []);
  assert.ok(validateDraft(draft({ mediaIds: [] }), assets, L).length > 0);
  assert.ok(validateDraft(draft({ mediaIds: ['long'] }), assets, L).some((e) => e.includes('Reel')));
  const many = Array.from({ length: L.carouselMaxItems + 1 }, () => 'img');
  assert.ok(validateDraft(draft({ mediaIds: many }), assets, L).some((e) => e.includes('carousel')));
  const tags = Array.from({ length: 31 }, (_, i) => `#t${i}`).join(' ');
  assert.ok(validateDraft(draft({ hashtagsText: tags }), assets, L).some((e) => e.includes('hashtags')));
});

test('build post: status from date, crops normalised, round trip', () => {
  const now = '2026-12-16T10:00:00.000Z';
  const scheduled = buildPost(
    draft({
      mediaIds: ['img', 'img2'],
      caption: ' Hello ',
      hashtagsText: '#a b',
      schedule: { wall: { year: 2026, month: 12, day: 20, hour: 19, minute: 0 }, timeZone: 'Europe/Sofia' },
    }),
    assets,
    { profileId: 'pr', now },
  );
  assert.equal(scheduled.kind, 'carousel');
  assert.equal(scheduled.status, 'scheduled');
  assert.equal(scheduled.scheduledAt, '2026-12-20T17:00:00.000Z');
  assert.equal(scheduled.caption, 'Hello');
  assert.deepEqual(scheduled.hashtags, ['a', 'b']);
  assert.deepEqual(Object.keys(scheduled.feedCrop!.rects), ['img', 'img2']);

  const back = draftFromPost(scheduled, '4:5');
  assert.deepEqual(back.schedule, {
    wall: { year: 2026, month: 12, day: 20, hour: 19, minute: 0 },
    timeZone: 'Europe/Sofia',
  });
  const unscheduled = buildPost({ ...back, schedule: null }, assets, { profileId: 'pr', existing: scheduled, now });
  assert.equal(unscheduled.status, 'draft');
  assert.equal(unscheduled.createdAt, now);
});
