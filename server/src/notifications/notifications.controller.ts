import { Body, Controller, Delete, Get, HttpCode, Post, Query } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';

import { CurrentUserId } from '../auth/decorators.js';
import { SESSION_COOKIE } from '../auth/session.service.js';
import { ZodPipe } from '../common/zod-pipe.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { NotificationsService } from './notifications.service.js';
import { PushSender } from './push-sender.js';

const ReadSchema = z.strictObject({ ids: z.array(z.uuid()).max(500).optional(), all: z.boolean().optional() });

const SubscriptionSchema = z.strictObject({
  endpoint: z.url({ protocol: /^https$/ }).max(2000),
  keys: z.strictObject({ p256dh: z.string().min(10).max(200), auth: z.string().min(10).max(100) }),
  userAgent: z.string().max(300).optional(),
});

const UnsubscribeSchema = z.strictObject({ endpoint: z.string().max(2000) });

/** Notification history and Web Push subscriptions (SPECS §7). Everything is scoped to the session's user. */
@ApiTags('notifications')
@ApiCookieAuth(SESSION_COOKIE)
@Controller('notifications')
export class NotificationsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly push: PushSender,
  ) {}

  @Get()
  async list(@CurrentUserId() ownerId: string, @Query('before') before?: string) {
    const cursor = before && !Number.isNaN(Date.parse(before)) ? new Date(before) : undefined;
    const [items, unread] = await Promise.all([
      this.prisma.notification.findMany({
        where: { ownerId, ...(cursor ? { createdAt: { lt: cursor } } : {}) },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
      this.prisma.notification.count({ where: { ownerId, readAt: null } }),
    ]);
    return {
      unread,
      items: items.map((n) => ({
        id: n.id,
        event: n.event,
        title: NotificationsService.title(n.event),
        message: typeof (n.payload as { message?: unknown }).message === 'string' ? (n.payload as { message: string }).message : '',
        postId: n.postId,
        createdAt: n.createdAt.toISOString(),
        readAt: n.readAt?.toISOString() ?? null,
      })),
    };
  }

  @Post('read')
  @HttpCode(200)
  async markRead(@CurrentUserId() ownerId: string, @Body(new ZodPipe(ReadSchema)) body: z.infer<typeof ReadSchema>) {
    const where = body.all ? { ownerId, readAt: null } : { ownerId, readAt: null, id: { in: body.ids ?? [] } };
    const r = await this.prisma.notification.updateMany({ where, data: { readAt: new Date() } });
    return { updated: r.count };
  }

  /** Feature detection for the app: push is offered only when the server has VAPID keys. */
  @Get('push')
  async pushInfo(@CurrentUserId() ownerId: string) {
    const count = await this.prisma.pushSubscription.count({ where: { ownerId } });
    return { enabled: this.push.enabled, publicKey: this.push.publicKey, subscriptions: count };
  }

  /** Stores the browser's subscription after the user gave consent in the app. */
  @Post('push/subscriptions')
  @HttpCode(200)
  async subscribe(@CurrentUserId() ownerId: string, @Body(new ZodPipe(SubscriptionSchema)) body: z.infer<typeof SubscriptionSchema>) {
    // An endpoint belongs to one browser; if another user signs in there, it moves to them.
    await this.prisma.pushSubscription.upsert({
      where: { endpoint: body.endpoint },
      create: { ownerId, endpoint: body.endpoint, keys: body.keys, userAgent: body.userAgent },
      update: { ownerId, keys: body.keys, userAgent: body.userAgent },
    });
    return { ok: true };
  }

  @Delete('push/subscriptions')
  async unsubscribe(@CurrentUserId() ownerId: string, @Body(new ZodPipe(UnsubscribeSchema)) body: z.infer<typeof UnsubscribeSchema>) {
    const r = await this.prisma.pushSubscription.deleteMany({ where: { ownerId, endpoint: body.endpoint } });
    return { removed: r.count };
  }
}
