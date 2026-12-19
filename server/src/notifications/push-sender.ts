import { Inject, Injectable } from '@nestjs/common';
import * as webpush from 'web-push';

import { APP_CONFIG } from '../config/config.module.js';
import type { AppConfig } from '../config/env.js';

export interface PushTarget {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export interface PushResult {
  ok: boolean;
  /** The subscription no longer exists (404/410): delete it. */
  gone: boolean;
}

/**
 * Web Push delivery with VAPID (SPECS §7). Replaceable in tests. Push is a convenience channel:
 * failures are logged by the caller and never affect publishing.
 */
@Injectable()
export class PushSender {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  get enabled() {
    return this.config.vapid !== null;
  }

  get publicKey() {
    return this.config.vapid?.publicKey ?? null;
  }

  async send(target: PushTarget, payload: object): Promise<PushResult> {
    const vapid = this.config.vapid;
    if (!vapid) return { ok: false, gone: false };
    try {
      await webpush.sendNotification(target, JSON.stringify(payload), {
        vapidDetails: { subject: vapid.subject, publicKey: vapid.publicKey, privateKey: vapid.privateKey },
        TTL: 24 * 3600,
        urgency: 'normal',
        timeout: 10_000,
      });
      return { ok: true, gone: false };
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode;
      return { ok: false, gone: status === 404 || status === 410 };
    }
  }
}
