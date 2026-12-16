import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

import { Body, Controller, Get, HttpCode, Inject, Logger, Post, Query, Req, Res } from '@nestjs/common';
import { ApiExcludeEndpoint, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';

import { Public } from '../auth/decorators.js';
import { SESSION_COOKIE, SessionService } from '../auth/session.service.js';
import { APP_CONFIG } from '../config/config.module.js';
import type { AppConfig } from '../config/env.js';
import { ConnectionService, NoInstagramAccountError } from './connection.service.js';
import { InstagramApi } from './instagram-api.js';
import { SyncQueue } from './sync-queue.service.js';

export const OAUTH_STATE_COOKIE = 'fp_oauth_state';
const STATE_TTL_MS = 10 * 60_000;

const sameString = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/**
 * Instagram sign-in through Meta's Unified login (SPECS §8, §15): authorization redirect with a one-time `state` in an
 * HttpOnly cookie, server-side code exchange, encrypted long-lived token, new session.
 * The browser only ever sees the session cookie.
 */
@ApiTags('auth')
@Controller('auth/instagram')
export class OAuthController {
  private readonly logger = new Logger(OAuthController.name);

  constructor(
    private readonly api: InstagramApi,
    private readonly connections: ConnectionService,
    private readonly sessions: SessionService,
    private readonly syncQueue: SyncQueue,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Public()
  @Get('start')
  @ApiOperation({ summary: 'Redirects to the Meta login dialog to connect Instagram (also used to reconnect)' })
  start(@Res() res: Response) {
    if (!this.api.configured) return res.redirect(303, this.appUrl('not_configured'));
    const state = randomBytes(24).toString('base64url');
    res.cookie(OAUTH_STATE_COOKIE, state, { ...this.stateCookie(), maxAge: STATE_TTL_MS });
    return res.redirect(303, this.api.authorizeUrl(state));
  }

  @Public()
  @Get('callback')
  @ApiExcludeEndpoint()
  async callback(
    @Req() req: Request,
    @Res() res: Response,
    @Query('code') code?: string,
    @Query('state') state?: string,
    @Query('error') error?: string,
  ) {
    const expected = req.cookies?.[OAUTH_STATE_COOKIE] as string | undefined;
    res.clearCookie(OAUTH_STATE_COOKIE, this.stateCookie());
    if (!expected || !state || !sameString(expected, state)) return res.redirect(303, this.appUrl('invalid_state'));
    if (error) return res.redirect(303, this.appUrl(error === 'access_denied' ? 'cancelled' : 'error'));
    if (!code || code.length > 2048) return res.redirect(303, this.appUrl('error'));

    try {
      const { userId } = await this.connections.completeLogin(code);
      const session = await this.sessions.create(userId);
      res.cookie(SESSION_COOKIE, session.token, this.sessions.cookieOptions(session.expiresAt));
      await this.syncQueue.requestSync(userId).catch((e: Error) => this.logger.warn(`Sync not queued: ${e.message}`));
      return res.redirect(303, this.appUrl());
    } catch (e) {
      if (e instanceof NoInstagramAccountError) return res.redirect(303, this.appUrl('no_instagram_account'));
      this.logger.warn(`Instagram login failed: ${(e as Error).message}`);
      return res.redirect(303, this.appUrl('error'));
    }
  }

  /**
   * Meta "Deauthorize callback URL": the user removed the app in their Meta settings. The request is
   * verified with the app secret (signed_request, HMAC-SHA256); the token is deleted at once.
   */
  @Public()
  @Post('deauthorize')
  @HttpCode(200)
  @ApiExcludeEndpoint()
  async deauthorize(@Body() body: { signed_request?: string }) {
    const payload = this.verifySignedRequest(body?.signed_request);
    if (!payload?.user_id) return { ok: false };
    await this.connections.deauthorizeRemote(String(payload.user_id));
    return { ok: true };
  }

  /** Parses a Meta signed_request; null unless the signature matches the app secret. */
  verifySignedRequest(signed: string | undefined): { user_id?: string | number; algorithm?: string } | null {
    const secret = this.config.instagram.app?.appSecret;
    if (!secret || !signed || signed.length > 4096) return null;
    const [sig, payload] = signed.split('.');
    if (!sig || !payload) return null;
    const expected = createHmac('sha256', secret).update(payload).digest('base64url');
    if (!sameString(sig.replace(/=+$/, ''), expected)) return null;
    try {
      const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { algorithm?: string; user_id?: string | number };
      return data.algorithm?.toUpperCase() === 'HMAC-SHA256' ? data : null;
    } catch {
      return null;
    }
  }

  private stateCookie() {
    // Path "/": behind a gateway the public path may carry a prefix (e.g. /api).
    return { httpOnly: true, secure: this.config.cookieSecure, sameSite: 'lax' as const, path: '/' };
  }

  /** Back to the PWA; `login` carries a short reason code only, never a token. */
  private appUrl(reason?: string) {
    const url = new URL('/', this.config.appOrigin);
    if (reason) url.searchParams.set('login', reason);
    return url.toString();
  }
}
