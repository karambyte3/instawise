import { createParamDecorator, SetMetadata, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';

import type { ActiveSession } from './session.service.js';

export const IS_PUBLIC = 'isPublic';
/** Route is reachable without a session (health, login). */
export const Public = () => SetMetadata(IS_PUBLIC, true);

export type AuthedRequest = Request & { session?: ActiveSession };

/** The signed-in user's ID. Every owner-scoped query must use this, never a client-supplied ID. */
export const CurrentUserId = createParamDecorator((_: unknown, ctx: ExecutionContext): string => {
  const req = ctx.switchToHttp().getRequest<AuthedRequest>();
  if (!req.session) throw new Error('CurrentUserId used on a public route');
  return req.session.userId;
});

export const CurrentSession = createParamDecorator((_: unknown, ctx: ExecutionContext): ActiveSession => {
  const req = ctx.switchToHttp().getRequest<AuthedRequest>();
  if (!req.session) throw new Error('CurrentSession used on a public route');
  return req.session;
});
