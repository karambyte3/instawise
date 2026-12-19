import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/**
 * Authenticated encryption for Instagram tokens at rest (SPECS §15): AES-256-GCM,
 * keys outside the database, key ID stored with each ciphertext so keys can rotate.
 * Format: "<keyId>:<iv b64>:<tag b64>:<ciphertext b64>".
 */
export class TokenCipher {
  constructor(
    private readonly keys: Map<string, Buffer>,
    private readonly activeKeyId: string,
  ) {
    if (!keys.has(activeKeyId)) throw new Error('active key missing');
    for (const [id, key] of keys) if (key.length !== 32) throw new Error(`key ${id} must be 32 bytes`);
  }

  encrypt(plaintext: string, associatedData: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.keys.get(this.activeKeyId)!, iv);
    cipher.setAAD(Buffer.from(associatedData, 'utf8'));
    const data = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    return [this.activeKeyId, iv.toString('base64'), cipher.getAuthTag().toString('base64'), data.toString('base64')].join(':');
  }

  decrypt(payload: string, associatedData: string): string {
    const parts = payload.split(':');
    if (parts.length !== 4) throw new Error('malformed ciphertext');
    const [keyId, iv, tag, data] = parts;
    const key = this.keys.get(keyId);
    if (!key) throw new Error('unknown key id');
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'));
    decipher.setAAD(Buffer.from(associatedData, 'utf8'));
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8');
  }

  /** True when the payload was written with an older key and should be re-encrypted. */
  needsRotation(payload: string): boolean {
    return payload.split(':')[0] !== this.activeKeyId;
  }
}
