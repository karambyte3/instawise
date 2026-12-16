import { Body, Controller, ForbiddenException, Get, HttpCode, Inject, Post, Res } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from 'zod';

import { ZodPipe } from '../common/zod-pipe.js';
import { APP_CONFIG } from '../config/config.module.js';
import type { AppConfig } from '../config/env.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CurrentSession, Public } from './decorators.js';
import { ensureDevFixtureUser } from './dev-fixtures.js';
import { SESSION_COOKIE, SessionService, type ActiveSession } from './session.service.js';

const DevLoginSchema = z.strictObject({ fixture: z.string().regex(/^[a-z0-9-]{1,32}$/) });
type DevLoginBody = z.infer<typeof DevLoginSchema>;

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly sessions: SessionService,
    private readonly prisma: PrismaService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** Dev-only fixture login (SPECS OQ-21). Disabled unless DEV_LOGIN_ENABLED and never in production. */
  @Public()
  @Post('dev-login')
  @HttpCode(200)
  @ApiOperation({ summary: 'Development only: sign in as a demo user with fixture data' })
  async devLogin(@Body(new ZodPipe(DevLoginSchema)) body: DevLoginBody, @Res({ passthrough: true }) res: Response) {
    if (!this.config.devLoginEnabled || this.config.nodeEnv === 'production') throw new ForbiddenException('Dev login is disabled');
    const userId = await ensureDevFixtureUser(this.prisma, body.fixture);
    const { token, csrfToken, expiresAt } = await this.sessions.create(userId);
    res.cookie(SESSION_COOKIE, token, this.sessions.cookieOptions(expiresAt));
    return { userId, csrfToken };
  }

  /** Current session: the client reads its CSRF token here after a reload. */
  @Get('session')
  @ApiCookieAuth(SESSION_COOKIE)
  session(@CurrentSession() s: ActiveSession) {
    return { userId: s.userId, csrfToken: s.csrfToken };
  }

  /** Logout ends this session only; scheduled jobs are untouched (SPECS §9). */
  @Post('logout')
  @HttpCode(204)
  @ApiCookieAuth(SESSION_COOKIE)
  async logout(@CurrentSession() s: ActiveSession, @Res({ passthrough: true }) res: Response) {
    await this.sessions.revoke(s.sessionId);
    res.clearCookie(SESSION_COOKIE, this.sessions.cookieOptions());
  }
}
