/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { checkWallTime, parseWallTime, utcToWallTime, wallTimeToUtc } from './time.ts';

test('19:00 Sofia in winter is 17:00 UTC and fires at 17:00 London time', () => {
  const wall = { year: 2026, month: 12, day: 12, hour: 19, minute: 0 };
  const utc = wallTimeToUtc(wall, 'Europe/Sofia');
  assert.equal(utc, '2026-12-12T17:00:00.000Z');
  assert.deepEqual(utcToWallTime(utc, 'Europe/London'), { ...wall, hour: 17 });
  assert.deepEqual(utcToWallTime(utc, 'Europe/Sofia'), wall);
});

test('summer time (EEST) is handled', () => {
  const utc = wallTimeToUtc({ year: 2026, month: 7, day: 1, hour: 19, minute: 30 }, 'Europe/Sofia');
  assert.equal(utc, '2026-07-01T16:30:00.000Z');
});

test('parse wall time', () => {
  assert.deepEqual(parseWallTime('2026-12-24 09:05'), { year: 2026, month: 12, day: 24, hour: 9, minute: 5 });
  assert.equal(parseWallTime('2026-02-30 10:00'), null);
  assert.equal(parseWallTime('tomorrow'), null);
});

test('nonexistent time in the spring-forward gap is detected', () => {
  // Sofia: 29 Mar 2026 03:00 EET -> 04:00 EEST, so 03:30 does not exist.
  const check = checkWallTime({ year: 2026, month: 3, day: 29, hour: 3, minute: 30 }, 'Europe/Sofia');
  assert.equal(check.kind, 'nonexistent');
});

test('ambiguous time in the fall-back hour uses the earlier instant', () => {
  // Sofia: 25 Oct 2026 04:00 EEST -> 03:00 EET, so 03:30 happens twice.
  const check = checkWallTime({ year: 2026, month: 10, day: 25, hour: 3, minute: 30 }, 'Europe/Sofia');
  assert.equal(check.kind, 'ambiguous');
  assert.equal(check.utc, '2026-10-25T00:30:00.000Z');
  assert.equal(check.kind === 'ambiguous' && check.later, '2026-10-25T01:30:00.000Z');
});

test('ordinary time is ok', () => {
  const check = checkWallTime({ year: 2026, month: 12, day: 12, hour: 19, minute: 0 }, 'Europe/Sofia');
  assert.deepEqual(check, { kind: 'ok', utc: '2026-12-12T17:00:00.000Z' });
});
