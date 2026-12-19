import { Injectable, Logger } from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service.js';
import { PushSender } from './push-sender.js';

/** Events shown in the notification history (SPECS §7). */
export type NotificationEvent =
  | 'publish.succeeded'
  | 'publish.failed'
  | 'publish.needs_attention'
  | 'publish.delayed'
  | 'connection.needs_reconnect'
  | 'match.needs_confirmation';

const TITLES: Record<NotificationEvent, string> = {
  'publish.succeeded': 'Published on Instagram',
  'publish.failed': 'Publishing failed',
  'publish.needs_attention': 'Check this post on Instagram',
  'publish.delayed': 'Publishing is delayed',
  'connection.needs_reconnect': 'Reconnect Instagram to keep publishing',
  'match.needs_confirmation': 'Is this your planned post?',
};

/**
 * Persisted notification history plus optional Web Push. The history is written first and is
 * the record; push is best effort and never decides whether publishing runs.
 */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly push: PushSender,
  ) {}

  async notify(ownerId: string, event: NotificationEvent, postId: string | null, payload: Record<string, unknown> = {}) {
    const n = await this.prisma.notification.create({ data: { ownerId, event, postId, payload: payload as object } });
    if (this.push.enabled) await this.deliverPush(ownerId, n.id, event, postId, payload).catch((e) => this.logger.warn(`Push failed: ${(e as Error).message}`));
    return n;
  }

  private async deliverPush(ownerId: string, id: string, event: NotificationEvent, postId: string | null, payload: Record<string, unknown>) {
    const subs = await this.prisma.pushSubscription.findMany({ where: { ownerId } });
    // Only the title, a short message and the in-app path: no captions or other content in push payloads.
    const message = {
      id,
      title: TITLES[event],
      body: typeof payload.message === 'string' ? payload.message.slice(0, 140) : '',
      url: postId ? `/post/${postId}` : '/notifications',
    };
    for (const s of subs) {
      const keys = s.keys as { p256dh?: string; auth?: string };
      if (!keys.p256dh || !keys.auth) continue;
      const r = await this.push.send({ endpoint: s.endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } }, message);
      if (r.gone) await this.prisma.pushSubscription.deleteMany({ where: { id: s.id } });
    }
  }

  static title(event: string) {
    return TITLES[event as NotificationEvent] ?? event;
  }
}
