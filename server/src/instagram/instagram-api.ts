import { Inject, Injectable, ServiceUnavailableException } from '@nestjs/common';

import { APP_CONFIG } from '../config/config.module.js';
import type { AppConfig } from '../config/env.js';

/**
 * Instagram API with Instagram Login (SPECS §8). Endpoints and parameters follow the Meta docs
 * read on 16 Dec 2026 ("Business Login for Instagram", "Get started", "Refresh access token");
 * see docs/META_API_NOTES.md. Tokens and the app secret never leave the server and are never
 * logged: errors carry Meta's error code and message only.
 */

export const SCOPES = ['instagram_business_basic', 'instagram_business_content_publish'] as const;

/** Profile fields from SPECS §3. `biography` and `website` are optional (dropped and retried if refused). */
export const PROFILE_FIELDS = [
  'user_id',
  'username',
  'name',
  'account_type',
  'profile_picture_url',
  'followers_count',
  'follows_count',
  'media_count',
  'biography',
  'website',
] as const;
export const OPTIONAL_PROFILE_FIELDS = new Set(['biography', 'website']);

export const MEDIA_FIELDS = [
  'id',
  'media_type',
  'media_product_type',
  'media_url',
  'thumbnail_url',
  'permalink',
  'timestamp',
  'caption',
  'is_shared_to_feed',
] as const;
export const OPTIONAL_MEDIA_FIELDS = new Set(['media_product_type', 'is_shared_to_feed']);
export const CHILD_FIELDS = ['id', 'media_type', 'media_url', 'thumbnail_url'] as const;

export class MetaApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: number | undefined,
    readonly type: string | undefined,
    message: string,
  ) {
    super(message);
    this.name = 'MetaApiError';
  }

  /** Invalid, expired or revoked token (OAuthException code 190): the user must reconnect. */
  get isAuthError() {
    return this.code === 190 || (this.status === 401 && this.type === 'OAuthException');
  }

  /** The request named a field Meta does not accept (code 100, "nonexisting field"). */
  get isUnknownField() {
    return this.code === 100 && /field/i.test(this.message);
  }

  get isTransient() {
    return this.status >= 500 || this.status === 429 || this.code === 4 || this.code === 17 || this.code === 32;
  }
}

export interface ShortLivedToken {
  accessToken: string;
  userId: string;
  permissions: string[];
}
export interface LongLivedToken {
  accessToken: string;
  expiresIn: number;
}
export interface IgProfile {
  user_id?: string;
  id?: string;
  username?: string;
  name?: string;
  account_type?: string;
  profile_picture_url?: string;
  followers_count?: number;
  follows_count?: number;
  media_count?: number;
  biography?: string;
  website?: string;
}
export interface IgMedia {
  id: string;
  media_type?: 'IMAGE' | 'VIDEO' | 'CAROUSEL_ALBUM' | string;
  media_product_type?: string;
  media_url?: string;
  thumbnail_url?: string;
  permalink?: string;
  timestamp?: string;
  caption?: string;
  is_shared_to_feed?: boolean;
}
export interface Page<T> {
  data: T[];
  after: string | null;
}

type Fetch = typeof fetch;

@Injectable()
export class InstagramApi {
  /** Replaceable in tests. */
  fetchImpl: Fetch = (...args) => fetch(...args);

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  get configured() {
    return this.config.instagram.app !== null;
  }

  private get app() {
    const app = this.config.instagram.app;
    if (!app) throw new ServiceUnavailableException('Instagram sign-in is not configured');
    return app;
  }

  /** Authorization URL (step 1). `state` protects the callback against CSRF. */
  authorizeUrl(state: string): string {
    const url = new URL('/oauth/authorize', this.config.instagram.oauthBase);
    url.searchParams.set('client_id', this.app.appId);
    url.searchParams.set('redirect_uri', this.app.redirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', SCOPES.join(','));
    url.searchParams.set('state', state);
    return url.toString();
  }

  /** Code → short-lived token (1 h). The code is single-use and valid for 1 hour. */
  async exchangeCode(code: string): Promise<ShortLivedToken> {
    const body = new URLSearchParams({
      client_id: this.app.appId,
      client_secret: this.app.appSecret,
      grant_type: 'authorization_code',
      redirect_uri: this.app.redirectUri,
      code,
    });
    const json = await this.request(new URL('/oauth/access_token', this.config.instagram.apiBase), { method: 'POST', body });
    // Documented shape: { data: [{ access_token, user_id, permissions }] }; older responses are flat.
    const row = (Array.isArray(json.data) ? json.data[0] : json) as Record<string, unknown>;
    if (!row?.access_token || row.user_id === undefined) throw new MetaApiError(502, undefined, undefined, 'Unexpected token response');
    const permissions = Array.isArray(row.permissions) ? row.permissions : String(row.permissions ?? '').split(',');
    return {
      accessToken: String(row.access_token),
      userId: String(row.user_id),
      permissions: permissions.map((p) => String(p).trim()).filter(Boolean),
    };
  }

  /** Short-lived → long-lived token (about 60 days). */
  async exchangeLongLived(shortLived: string): Promise<LongLivedToken> {
    const url = this.graphUrl('/access_token', false);
    url.searchParams.set('grant_type', 'ig_exchange_token');
    url.searchParams.set('client_secret', this.app.appSecret);
    url.searchParams.set('access_token', shortLived);
    return this.tokenResponse(await this.request(url));
  }

  /** Refresh a long-lived token: it must be at least 24 h old and not expired. */
  async refresh(longLived: string): Promise<LongLivedToken> {
    const url = this.graphUrl('/refresh_access_token', false);
    url.searchParams.set('grant_type', 'ig_refresh_token');
    url.searchParams.set('access_token', longLived);
    return this.tokenResponse(await this.request(url));
  }

  /** The professional account's profile; optional fields are dropped and retried if refused. */
  async me(token: string): Promise<IgProfile> {
    return (await this.withFieldFallback([...PROFILE_FIELDS], OPTIONAL_PROFILE_FIELDS, (fields) =>
      this.get('/me', token, { fields: fields.join(',') }),
    )) as IgProfile;
  }

  async mediaPage(token: string, after: string | null, limit = 50): Promise<Page<IgMedia>> {
    const json = await this.withFieldFallback([...MEDIA_FIELDS], OPTIONAL_MEDIA_FIELDS, (fields) =>
      this.get('/me/media', token, { fields: fields.join(','), limit: String(limit), ...(after ? { after } : {}) }),
    );
    const paging = json.paging as { cursors?: { after?: string }; next?: string } | undefined;
    const data = (json.data as IgMedia[]) ?? [];
    // Meta returns a `next` link only when there is another page.
    return { data, after: paging?.next && paging.cursors?.after ? paging.cursors.after : null };
  }

  async children(token: string, mediaId: string): Promise<IgMedia[]> {
    const json = await this.get(`/${encodeURIComponent(mediaId)}/children`, token, { fields: CHILD_FIELDS.join(',') });
    return (json.data as IgMedia[]) ?? [];
  }

  /** Downloads a CDN file (images for the grid cache). */
  async download(url: string, maxBytes: number): Promise<{ bytes: Uint8Array; contentType: string }> {
    const res = await this.fetchImpl(url, { redirect: 'follow' });
    if (!res.ok) throw new MetaApiError(res.status, undefined, undefined, `Media download failed (${res.status})`);
    const length = Number(res.headers.get('content-length') ?? 0);
    if (length > maxBytes) throw new MetaApiError(413, undefined, undefined, 'Media file too large to cache');
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.length > maxBytes) throw new MetaApiError(413, undefined, undefined, 'Media file too large to cache');
    return { bytes, contentType: res.headers.get('content-type') ?? 'application/octet-stream' };
  }

  // ---- internals ------------------------------------------------------------------------

  private graphUrl(path: string, versioned = true) {
    const base = this.config.instagram.graphBase.replace(/\/$/, '');
    return new URL(`${base}${versioned ? `/${this.config.instagram.graphVersion}` : ''}${path}`);
  }

  private get(path: string, token: string, params: Record<string, string>) {
    const url = this.graphUrl(path);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    url.searchParams.set('access_token', token);
    return this.request(url);
  }

  private async withFieldFallback(
    fields: string[],
    optional: Set<string>,
    call: (fields: string[]) => Promise<Record<string, unknown>>,
  ): Promise<Record<string, unknown>> {
    try {
      return await call(fields);
    } catch (e) {
      // Retry once without optional fields, only when Meta says a field is not accepted.
      if (e instanceof MetaApiError && e.isUnknownField) return call(fields.filter((f) => !optional.has(f)));
      throw e;
    }
  }

  private tokenResponse(json: Record<string, unknown>): LongLivedToken {
    if (!json.access_token) throw new MetaApiError(502, undefined, undefined, 'Unexpected token response');
    return { accessToken: String(json.access_token), expiresIn: Number(json.expires_in ?? 0) };
  }

  private async request(url: URL, init: RequestInit = {}): Promise<Record<string, unknown>> {
    let res: Response;
    try {
      res = await this.fetchImpl(url, { ...init, signal: AbortSignal.timeout(20_000) });
    } catch {
      throw new MetaApiError(503, undefined, undefined, 'Instagram could not be reached');
    }
    const text = await res.text();
    let json: Record<string, unknown> = {};
    try {
      json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
      /* non-JSON error page */
    }
    if (!res.ok || json.error) {
      const err = (json.error ?? {}) as { message?: string; type?: string; code?: number };
      const message = err.message ?? (typeof json.error_message === 'string' ? json.error_message : `HTTP ${res.status}`);
      const code = err.code ?? (typeof json.code === 'number' ? json.code : undefined);
      throw new MetaApiError(res.status, code, err.type ?? (json.error_type as string | undefined), message);
    }
    return json;
  }
}
