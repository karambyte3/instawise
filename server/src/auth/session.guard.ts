import { timingSafeEqual } from 'node:crypto';

import { ForbiddenException, Injectable, UnauthorizedException, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Response } from 'express';

import { IS_PUBLIC, type AuthedRequest } from './decorators.js';
import { CSRF_HEADER, SESSION_COOKIE, SessionService } from './session.service.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function sameToken(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Global guard: every route needs a valid session unless marked @Public().
 * Mutating requests must also echo the session's CSRF token in a header (SPECS §15).
 */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [ctx.getHandler(), ctx.getClass()]);
    if (isPublic) return true;

    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const session = await this.sessions.resolve(req.cookies?.[SESSION_COOKIE]);
    if (!session) throw new UnauthorizedException();
    // Sliding expiry: the browser keeps the cookie only until the date it was last sent with.
    if (session.renewedUntil) {
      ctx
        .switchToHttp()
        .getResponse<Response>()
        .cookie(SESSION_COOKIE, req.cookies[SESSION_COOKIE], this.sessions.cookieOptions(session.renewedUntil));
    }

    if (!SAFE_METHODS.has(req.method)) {
      const header = req.header(CSRF_HEADER);
      if (!header || !sameToken(header, session.csrfToken)) throw new ForbiddenException('CSRF token missing or invalid');
    }
    req.session = session;
    return true;
  }
}
