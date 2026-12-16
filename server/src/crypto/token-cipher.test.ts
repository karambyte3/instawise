import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';

import { TokenCipher } from './token-cipher.js';

const k1 = randomBytes(32);
const k2 = randomBytes(32);

test('round-trips a token and never stores plaintext', () => {
  const c = new TokenCipher(new Map([['k1', k1]]), 'k1');
  const sealed = c.encrypt('IGAA-secret-token', 'conn-1');
  assert.ok(!sealed.includes('IGAA'));
  assert.equal(c.decrypt(sealed, 'conn-1'), 'IGAA-secret-token');
});

test('uses a fresh IV for every encryption', () => {
  const c = new TokenCipher(new Map([['k1', k1]]), 'k1');
  assert.notEqual(c.encrypt('same', 'a'), c.encrypt('same', 'a'));
});

test('rejects tampered ciphertext', () => {
  const c = new TokenCipher(new Map([['k1', k1]]), 'k1');
  const [id, iv, tag, data] = c.encrypt('token', 'conn-1').split(':');
  const flipped = Buffer.from(data, 'base64');
  flipped[0] ^= 1;
  assert.throws(() => c.decrypt([id, iv, tag, flipped.toString('base64')].join(':'), 'conn-1'));
});

test('binds ciphertext to its associated data (no swapping between connections)', () => {
  const c = new TokenCipher(new Map([['k1', k1]]), 'k1');
  assert.throws(() => c.decrypt(c.encrypt('token', 'conn-1'), 'conn-2'));
});

test('decrypts with an old key after rotation and flags it for re-encryption', () => {
  const old = new TokenCipher(new Map([['k1', k1]]), 'k1');
  const sealed = old.encrypt('token', 'conn-1');
  const rotated = new TokenCipher(new Map([['k1', k1], ['k2', k2]]), 'k2');
  assert.equal(rotated.decrypt(sealed, 'conn-1'), 'token');
  assert.equal(rotated.needsRotation(sealed), true);
  assert.equal(rotated.needsRotation(rotated.encrypt('token', 'conn-1')), false);
});

test('rejects unknown key IDs and wrong key sizes', () => {
  const c = new TokenCipher(new Map([['k1', k1]]), 'k1');
  assert.throws(() => c.decrypt('k9:a:b:c', 'x'), /unknown key/);
  assert.throws(() => new TokenCipher(new Map([['k1', randomBytes(16)]]), 'k1'));
  assert.throws(() => new TokenCipher(new Map([['k1', k1]]), 'k2'));
});
