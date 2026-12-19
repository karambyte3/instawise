import { Injectable, Logger } from '@nestjs/common';

import { TokenCipher } from '../crypto/token-cipher.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { InstagramApi, MetaApiError, type IgProfile } from './instagram-api.js';

/**
 * The login granted no Instagram professional account: a personal account, a professional
 * account not chosen in the login dialog, or (user token configurations) one not linked to a Page.
 */
export class NoInstagramAccountError extends Error {}

export const PAUSED_BY_DISCONNECT = 'Instagram was disconnected, so publishing is paused. Reconnect, then retry or reschedule.';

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
    const token = await this.api.exchangeLongLived(await this.api.exchangeCode(code));
    const accounts = await this.api.instagramAccounts(token.accessToken);
    // One Instagram profile per user for now (SPECS §1): the first account granted.
    const account = accounts[0];
    if (!account) throw new NoInstagramAccountError('no Instagram account granted');
    const remoteAccountId = account.id;
    const metaUserId = await this.api.metaUserId(token.accessToken).catch(() => null);
    const scopes = await this.api.grantedPermissions(token.accessToken);
    const me = await this.api.profile(token.accessToken, remoteAccountId);
    const expiresAt = token.expiresIn > 0 ? new Date(Date.now() + token.expiresIn * 1000) : null;

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.instagramConnection.findUnique({ where: { remoteAccountId } });
      const userId = existing?.userId ?? (await tx.user.create({ data: {} })).id;
      const connection =
        existing ??
        (await tx.instagramConnection.create({
          data: { userId, remoteAccountId, encryptedToken: 'pending', scopes },
        }));
      await tx.instagramConnection.update({
        where: { id: connection.id },
        data: {
          encryptedToken: this.cipher.encrypt(token.accessToken, connection.id),
          tokenExpiresAt: expiresAt,
          tokenIssuedAt: new Date(),
          metaUserId,
          scopes,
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

  /** Decrypted token and Instagram account ID for API calls, or null when the user must reconnect. */
  async tokenFor(userId: string): Promise<{ token: string; connectionId: string; igUserId: string } | null> {
    const c = await this.prisma.instagramConnection.findFirst({ where: { userId, state: 'connected' } });
    if (!c) return null;
    if (c.tokenExpiresAt && c.tokenExpiresAt.getTime() <= Date.now()) {
      await this.markNeedsReconnect(c.id);
      return null;
    }
    let token: string;
    try {
      token = this.cipher.decrypt(c.encryptedToken, c.id);
    } catch {
      // Unreadable token (key removed or data corrupted): the user must sign in again.
      this.logger.error(`Connection ${c.id}: stored token cannot be decrypted; reconnect needed`);
      await this.markNeedsReconnect(c.id);
      return null;
    }
    return { token, connectionId: c.id, igUserId: c.remoteAccountId };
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

  /**
   * Marks connections whose token has expired as needing reconnect, so the app asks the user to
   * sign in again before publishing fails (SPECS §8). Long-lived user tokens (about 60 days)
   * cannot be refreshed without the user; system-user tokens do not expire by default.
   */
  async expireTokens(now = Date.now()): Promise<{ expired: number }> {
    const r = await this.prisma.instagramConnection.updateMany({
      where: { state: 'connected', tokenExpiresAt: { lte: new Date(now) } },
      data: { state: 'needs_reconnect' },
    });
    return { expired: r.count };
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
    await this.pauseScheduled([userId]);
  }

  /**
   * Disconnect pauses future publishing explicitly (SPECS §9): scheduled posts become failed with
   * a reason and keep their dates. Reconnecting does not resume them; the user retries or
   * reschedules each one.
   */
  private async pauseScheduled(userIds: string[]) {
    if (userIds.length === 0) return;
    await this.prisma.post.updateMany({
      where: { ownerId: { in: userIds }, origin: 'planned', status: 'scheduled' },
      data: { status: 'failed', publishError: PAUSED_BY_DISCONNECT, revision: { increment: 1 } },
    });
  }

  /** Meta deauthorize callback: the user removed the app (the ID is the app-scoped Meta user ID). */
  async deauthorizeRemote(metaUserId: string) {
    const where = { OR: [{ metaUserId }, { remoteAccountId: metaUserId }] };
    const affected = await this.prisma.instagramConnection.findMany({ where, select: { userId: true } });
    const r = await this.prisma.instagramConnection.updateMany({
      where,
      data: { state: 'disconnected', encryptedToken: 'removed', tokenExpiresAt: null },
    });
    await this.pauseScheduled([...new Set(affected.map((c) => c.userId))]);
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
  if (me.account_type) set('accountType', me.account_type.toUpperCase() === 'BUSINESS' ? 'BUSINESS' : 'CREATOR');
  set('profilePictureUrl', me.profile_picture_url);
  if (me.website !== undefined) {
    next.website = me.website;
    if (sources.links !== 'manual') {
      next.links = me.website ? [{ title: me.website.replace(/^https?:\/\//, '').replace(/\/$/, ''), url: me.website }] : [];
    }
  }
  return next as object;
}
