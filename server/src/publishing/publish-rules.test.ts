import assert from 'node:assert/strict';
import { test } from 'node:test';

import { MetaApiError } from '../instagram/instagram-api.js';
import { backoffMs, classifyError, normalizeCaption, pollDelayMs, publishBlocker, publishCaption, userMessage, type PublishableAsset } from './publish-rules.js';

const img = (id: string, extra: Partial<PublishableAsset> = {}): PublishableAsset => ({
  id, kind: 'image', mimeType: 'image/jpeg', width: 1080, height: 1350, durationSec: null, sizeBytes: 1000n, uploadState: 'verified', ...extra,
});
const vid = (id: string, extra: Partial<PublishableAsset> = {}): PublishableAsset => ({
  id, kind: 'video', mimeType: 'video/mp4', width: 1080, height: 1920, durationSec: 30, sizeBytes: 1000n, uploadState: 'verified', ...extra,
});
const map = (...a: PublishableAsset[]) => new Map(a.map((x) => [x.id, x]));
const post = (o: Partial<Parameters<typeof publishBlocker>[0]>) => ({ kind: 'photo' as const, mediaIds: ['a'], caption: null, hashtags: [], feedCrop: null, coverAssetId: null, ...o });

test('caption: hashtags appended once, not duplicated', () => {
  assert.equal(publishCaption('Hello #Sea', ['sea', 'sky']), 'Hello #Sea\n\n#sky');
  assert.equal(publishCaption(null, ['a']), '#a');
  assert.equal(publishCaption('  ', []), undefined);
});

test('normalised captions ignore case, spacing, punctuation and invisible characters', () => {
  assert.equal(normalizeCaption('Morning  light!\n\n#Sofia'), normalizeCaption('morning light #sofia\u200B'));
  assert.notEqual(normalizeCaption('#sofia'), normalizeCaption('#plovdiv'));
});

test('publish blockers follow the decided limits (OQ-11, OQ-12, OQ-14)', () => {
  assert.equal(publishBlocker(post({}), map(img('a'))), null);
  assert.match(publishBlocker(post({ feedCrop: { aspect: '3:4' } }), map(img('a')))!, /preview only/);
  const ids = Array.from({ length: 11 }, (_, i) => `c${i}`);
  assert.match(publishBlocker(post({ kind: 'carousel', mediaIds: ids }), map(...ids.map((i) => img(i))))!, /over 10/);
  assert.equal(publishBlocker(post({ kind: 'carousel', mediaIds: ids.slice(0, 10) }), map(...ids.map((i) => img(i)))), null);
  assert.match(publishBlocker(post({ kind: 'reel', mediaIds: ['v'] }), map(vid('v', { durationSec: 2 })))!, /3 seconds/);
  assert.match(publishBlocker(post({ kind: 'reel', mediaIds: ['v'] }), map(vid('v', { sizeBytes: 400n * 1024n ** 2n })))!, /300 MB/);
  assert.match(publishBlocker(post({}), map(img('a', { uploadState: 'pending' })))!, /not uploaded/);
  assert.match(publishBlocker(post({ caption: 'x'.repeat(2201) }), map(img('a')))!, /2200/);
  const tags = Array.from({ length: 31 }, (_, i) => `t${i}`);
  assert.match(publishBlocker(post({ hashtags: tags }), map(img('a')))!, /hashtags/);
});

test('error classes: auth, quota, transient, permanent', () => {
  assert.equal(classifyError(new MetaApiError(400, 190, 'OAuthException', 'expired')), 'auth');
  const quota = new MetaApiError(400, 9, undefined, 'limit');
  assert.equal(classifyError(quota), 'quota');
  assert.equal(classifyError(new MetaApiError(500, 2, undefined, 'x')), 'transient');
  assert.equal(classifyError(new MetaApiError(429, 4, undefined, 'x')), 'transient');
  assert.equal(classifyError(new MetaApiError(400, 36003, undefined, 'aspect')), 'permanent');
  assert.equal(classifyError(new Error('db down')), 'transient');
  assert.equal(new MetaApiError(0, undefined, undefined, 'lost').isAmbiguous, true);
  assert.equal(new MetaApiError(400, 100, undefined, 'bad').isAmbiguous, false);
});

test('backoff is exponential, jittered and bounded', () => {
  assert.equal(backoffMs(1000, 1, 60_000, () => 0.5), 1000);
  assert.equal(backoffMs(1000, 3, 60_000, () => 0.5), 4000);
  assert.equal(backoffMs(1000, 20, 60_000, () => 0.5), 60_000);
  assert.equal(pollDelayMs(5000, 0), 5000);
  assert.equal(pollDelayMs(5000, 10), 60_000);
});

test('user messages never carry tokens or URLs', () => {
  assert.equal(userMessage(new Error('failed https://graph.example/x?access_token=abc')), 'failed [link]');
  assert.equal(userMessage(new Error('access_token=secret123 bad')), 'access_token=[hidden] bad');
});
