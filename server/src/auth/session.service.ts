import { createHash, randomBytes } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';

import { APP_CONFIG } from '../config/config.module.js';
import type { AppConfig } from '../config/env.js';
import { PrismaService } from '../prisma/prisma.service.js';

export const SESSION_COOKIE = 'fp_session';
export const CSRF_HEADER = 'x-csrf-token';

export interface ActiveSession {
  sessionId: string;
  userId: string;
  csrfToken: string;
  /** Set when this request extended the session: the cookie must be sent again with this expiry. */
  renewedUntil?: Date;
}

const hash = (token: string) => createHash('sha256').update(token).digest('hex');
/** Refresh lastSeenAt / extend expiry at most this often, to keep reads cheap. */
const TOUCH_INTERVAL_MS = 15 * 60 * 1000;

@Injectable()
export class SessionService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** Creates a new session (call on every login: never reuse an earlier token). */
  async create(userId: string): Promise<{ token: string; csrfToken: string; expiresAt: Date }> {
    const token = randomBytes(32).toString('base64url');
    const csrfToken = randomBytes(24).toString('base64url');
    const expiresAt = new Date(Date.now() + this.config.sessionTtlHours * 3600_000);
    await this.prisma.session.create({ data: { userId, tokenHash: hash(token), csrfToken, expiresAt } });
    return { token, csrfToken, expiresAt };
  }

  async resolve(token: string | undefined): Promise<ActiveSession | null> {
    if (!token || token.length > 200) return null;
    const session = await this.prisma.session.findUnique({
      where: { tokenHash: hash(token) },
      include: { user: { select: { state: true } } },
    });
    const now = Date.now();
    if (!session || session.revokedAt || session.expiresAt.getTime() <= now || session.user.state !== 'active') return null;
    const active: ActiveSession = { sessionId: session.id, userId: session.userId, csrfToken: session.csrfToken };
    if (now - session.lastSeenAt.getTime() > TOUCH_INTERVAL_MS) {
      const expiresAt = new Date(now + this.config.sessionTtlHours * 3600_000);
      await this.prisma.session.update({ where: { id: session.id }, data: { lastSeenAt: new Date(now), expiresAt } });
      active.renewedUntil = expiresAt;
    }
    return active;
  }

  async revoke(sessionId: string): Promise<void> {
    await this.prisma.session.updateMany({ where: { id: sessionId, revokedAt: null }, data: { revokedAt: new Date() } });
  }

  async revokeAllForUser(userId: string): Promise<void> {
    await this.prisma.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
  }

  cookieOptions(expiresAt?: Date) {
    return {
      httpOnly: true,
      secure: this.config.cookieSecure,
      sameSite: 'lax' as const,
      path: '/',
      ...(expiresAt ? { expires: expiresAt } : {}),
    };
  }
}
