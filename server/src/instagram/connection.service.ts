import { Injectable, Logger } from '@nestjs/common';

import { TokenCipher } from '../crypto/token-cipher.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { InstagramApi, MetaApiError, type IgProfile } from './instagram-api.js';

/** Professional account types the publishing API serves (SPECS §1, §8). */
const PROFESSIONAL = new Set(['BUSINESS', 'MEDIA_CREATOR', 'CREATOR']);
/** Refresh tokens that expire within this window (they last about 60 days). */
const REFRESH_WINDOW_MS = 20 * 24 * 3600_000;
/** Meta refuses refreshes of tokens younger than 24 hours. */
const MIN_TOKEN_AGE_MS = 24 * 3600_000;

export class PersonalAccountError extends Error {}

/**
 * Instagram connection lifecycle (SPECS §8, §9): login, encrypted token storage, refresh,
 * revocation and disconnect. The token is bound to the connection ID as associated data, so a
 * ciphertext copied to another row does not decrypt.
 */
@Injectable()
export class ConnectionService {
  private readonly logger = new Logger(ConnectionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly cipher: TokenCipher,
    private readonly api: InstagramApi,
  ) {}

  /**
   * Completes a login: exchanges the code, checks the account, stores the token and returns the
   * user to sign in. The same Instagram account always maps to the same user.
   */
  async completeLogin(code: string): Promise<{ userId: string; isNew: boolean }> {
    const short = await this.api.exchangeCode(code);
    const long = await this.api.exchangeLongLived(short.accessToken);
    const me = await this.api.me(long.accessToken);
    const accountType = (me.account_type ?? '').toUpperCase();
    if (accountType && !PROFESSIONAL.has(accountType)) throw new PersonalAccountError(accountType);
    const remoteAccountId = String(me.user_id ?? short.userId);
    const expiresAt = long.expiresIn > 0 ? new Date(Date.now() + long.expiresIn * 1000) : null;

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.instagramConnection.findUnique({ where: { remoteAccountId } });
      const userId = existing?.userId ?? (await tx.user.create({ data: {} })).id;
      const connection =
        existing ??
        (await tx.instagramConnection.create({
          data: { userId, remoteAccountId, encryptedToken: 'pending', scopes: short.permissions },
        }));
      await tx.instagramConnection.update({
        where: { id: connection.id },
        data: {
          encryptedToken: this.cipher.encrypt(long.accessToken, connection.id),
          tokenExpiresAt: expiresAt,
          tokenIssuedAt: new Date(),
          scopes: short.permissions,
          state: 'connected',
        },
      });
      // A reconnect revives the account if it had been disconnected; it never resumes cancelled jobs (§9).
      await tx.user.update({ where: { id: userId }, data: { state: 'active' } });

      const profile = await tx.profile.findFirst({ where: { ownerId: userId } });
      const metadata = profileMetadata(me, (profile?.metadata as Record<string, unknown>) ?? {}, (profile?.fieldSources as Record<string, string>) ?? {});
      if (profile) {
        await tx.profile.update({ where: { id: profile.id }, data: { remoteAccountId, metadata } });
      } else {
        const created = await tx.profile.create({
          data: { ownerId: userId, remoteAccountId, metadata, fieldSources: {}, syncState: 'never' },
        });
        await tx.gridVariant.create({ data: { ownerId: userId, profileId: created.id } });
      }
      return { userId, isNew: !existing };
    });
  }

  /** Decrypted token for API calls, or null when the user must reconnect. */
  async tokenFor(userId: string): Promise<{ token: string; connectionId: string } | null> {
    const c = await this.prisma.instagramConnection.findFirst({ where: { userId, state: 'connected' } });
    if (!c) return null;
    if (c.tokenExpiresAt && c.tokenExpiresAt.getTime() <= Date.now()) {
      await this.markNeedsReconnect(c.id);
      return null;
    }
    return { token: this.cipher.decrypt(c.encryptedToken, c.id), connectionId: c.id };
  }

  /** Token rejected by Meta (expired or access removed): publishing stops until reconnect (§8). */
  async markNeedsReconnect(connectionId: string) {
    await this.prisma.instagramConnection.update({ where: { id: connectionId }, data: { state: 'needs_reconnect' } });
  }

  /** Handles an API error during a user's job; returns true if the connection was invalidated. */
  async handleApiError(connectionId: string, e: unknown): Promise<boolean> {
    if (e instanceof MetaApiError && e.isAuthError) {
      await this.markNeedsReconnect(connectionId);
      return true;
    }
    return false;
  }

  /** Refreshes tokens that are old enough and close to expiry. Returns counts for logging. */
  async refreshDueTokens(now = Date.now()): Promise<{ refreshed: number; failed: number }> {
    const due = await this.prisma.instagramConnection.findMany({
      where: {
        state: 'connected',
        tokenExpiresAt: { gt: new Date(now), lt: new Date(now + REFRESH_WINDOW_MS) },
        tokenIssuedAt: { lt: new Date(now - MIN_TOKEN_AGE_MS) },
      },
    });
    let refreshed = 0;
    let failed = 0;
    for (const c of due) {
      try {
        const next = await this.api.refresh(this.cipher.decrypt(c.encryptedToken, c.id));
        await this.prisma.instagramConnection.update({
          where: { id: c.id },
          data: {
            encryptedToken: this.cipher.encrypt(next.accessToken, c.id),
            tokenExpiresAt: next.expiresIn > 0 ? new Date(now + next.expiresIn * 1000) : c.tokenExpiresAt,
            tokenIssuedAt: new Date(now),
          },
        });
        refreshed++;
      } catch (e) {
        failed++;
        if (!(await this.handleApiError(c.id, e))) {
          this.logger.warn(`Token refresh failed for connection ${c.id}: ${(e as Error).message}`);
        }
      }
    }
    return { refreshed, failed };
  }

  /**
   * Disconnect (SPECS §9): removes the stored token. Future publishing stops because there is no
   * token; Phase 4 also pauses the jobs explicitly. Plans and media stay.
   */
  async disconnect(userId: string) {
    await this.prisma.instagramConnection.updateMany({
      where: { userId },
      data: { state: 'disconnected', encryptedToken: 'removed', tokenExpiresAt: null },
    });
  }

  /** Meta deauthorize callback: the user removed the app on Instagram. */
  async deauthorizeRemote(remoteAccountId: string) {
    const r = await this.prisma.instagramConnection.updateMany({
      where: { remoteAccountId },
      data: { state: 'disconnected', encryptedToken: 'removed', tokenExpiresAt: null },
    });
    return r.count;
  }

  async status(userId: string) {
    const c = await this.prisma.instagramConnection.findFirst({ where: { userId }, orderBy: { updatedAt: 'desc' } });
    if (!c) return { state: 'none' as const, scopes: [], tokenExpiresAt: null };
    return { state: c.state, scopes: c.scopes, tokenExpiresAt: c.tokenExpiresAt?.toISOString() ?? null };
  }
}

/**
 * Profile metadata from the API (SPECS §3). Fields the user set by hand (fieldSources = manual)
 * are kept; the API website becomes the single link unless links are manual.
 */
export function profileMetadata(me: IgProfile, current: Record<string, unknown>, sources: Record<string, string>) {
  const next: Record<string, unknown> = { ...current };
  const set = (key: string, value: unknown) => {
    if (value !== undefined && value !== null && sources[key] !== 'manual') next[key] = value;
  };
  set('username', me.username);
  set('displayName', me.name);
  set('biography', me.biography);
  set('followersCount', me.followers_count);
  set('followingCount', me.follows_count);
  set('mediaCount', me.media_count);
  set('accountType', me.account_type?.toUpperCase() === 'BUSINESS' ? 'BUSINESS' : 'CREATOR');
  set('profilePictureUrl', me.profile_picture_url);
  if (me.website !== undefined) {
    next.website = me.website;
    if (sources.links !== 'manual') {
      next.links = me.website ? [{ title: me.website.replace(/^https?:\/\//, '').replace(/\/$/, ''), url: me.website }] : [];
    }
  }
  return next as object;
}
