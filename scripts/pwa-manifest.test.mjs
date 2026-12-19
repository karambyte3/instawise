import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

import { buildManifest } from './pwa-manifest.mjs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('committed manifest matches brand.json (run scripts/pwa-manifest.mjs after a rename)', () => {
  const brand = JSON.parse(read('../src/config/brand.json'));
  assert.deepEqual(JSON.parse(read('../public/manifest.webmanifest')), buildManifest(brand.displayName));
});

test('manifest icons exist', () => {
  for (const icon of buildManifest('x').icons) {
    assert.ok(existsSync(new URL(`../public${icon.src}`, import.meta.url)), icon.src);
  }
});

test('service worker never handles other origins or non-GET requests', () => {
  const sw = read('../public/sw.js');
  assert.match(sw, /url\.origin !== self\.location\.origin\) return;/);
  assert.match(sw, /request\.method !== 'GET'\) return;/);
});
