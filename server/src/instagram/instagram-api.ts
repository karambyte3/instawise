import { createHmac } from 'node:crypto';

import { Inject, Injectable, ServiceUnavailableException } from '@nestjs/common';

import { APP_CONFIG } from '../config/config.module.js';
import type { AppConfig } from '../config/env.js';

/**
 * Instagram API through Meta's Unified login (Facebook Login for Business with a configuration
 * ID), SPECS §8. Since late October 2026 new Meta apps no longer get "Instagram Login", so the
 * sign-in runs through the Facebook login dialog and the Graph API at graph.facebook.com, with
 * the Instagram professional account ID in the path. Permissions come from the configuration in
 * the App Dashboard, not from a `scope` parameter. See docs/META_API_NOTES.md.
 * Tokens and the app secret never leave the server and are never logged: errors carry Meta's
 * error code and message only.
 */

/** Permissions the login configuration must grant (documented for setup; not sent with the login). */
export const REQUIRED_PERMISSIONS = ['instagram_basic', 'instagram_content_publish'] as const;

/**
 * IG User fields from SPECS §3 on the Facebook-login Graph API. `account_type` does not exist
 * there (every reachable account is professional). `biography` and `website` are optional
 * (dropped and retried if refused).
 */
export const PROFILE_FIELDS = [
  'id',
  'username',
  'name',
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

/** Tokens that expire within this many seconds are short-lived user tokens worth exchanging. */
const SHORT_LIVED_MAX_S = 2 * 24 * 3600;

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
    return this.status >= 500 || this.status === 429 || this.code === 4 || this.code === 17 || this.code === 32 || this.code === 2;
  }

  /** The account reached its publishing quota (code 9, or the documented subcode 2207042). */
  get isQuota() {
    return this.code === 9 || this.subcode === 2207042;
  }

  /** Meta error subcode, when it sent one. */
  subcode?: number;

  /**
   * No HTTP answer or a server error: the request may or may not have taken effect at Meta.
   * For media_publish this means the outcome must be checked before anything is repeated.
   */
  get isAmbiguous() {
    return this.status >= 500 || this.status === 0;
  }
}

/** Container processing state (IG Container `status_code`). */
export type ContainerStatus = 'IN_PROGRESS' | 'FINISHED' | 'PUBLISHED' | 'ERROR' | 'EXPIRED';

/** Parameters of `POST /{ig-user-id}/media` the app uses (Content Publishing docs, read 19 Dec 2026). */
export interface ContainerParams {
  image_url?: string;
  video_url?: string;
  media_type?: 'REELS' | 'CAROUSEL' | 'VIDEO';
  is_carousel_item?: boolean;
  children?: string[];
  caption?: string;
  cover_url?: string;
  thumb_offset?: number;
  share_to_feed?: boolean;
}

/** A login token; `expiresIn` 0 means it does not expire (system-user tokens by default). */
export interface AccessToken {
  accessToken: string;
  expiresIn: number;
}
export interface IgAccount {
  id: string;
  username?: string;
}
export interface IgProfile {
  id?: string;
  username?: string;
  name?: string;
  /** Not returned by the Facebook-login Graph API; kept for manual or older data. */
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
  /** Per-request timeout; media_publish can take a while for large Reels. */
  timeoutMs = 60_000;

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  get configured() {
    return this.config.instagram.app !== null;
  }

  private get app() {
    const app = this.config.instagram.app;
    if (!app) throw new ServiceUnavailableException('Instagram sign-in is not configured');
    return app;
  }

  /**
   * Login dialog URL (step 1). `config_id` selects the App Dashboard configuration (token type,
   * assets, permissions); `response_type=code` with `override_default_response_type` makes the
   * dialog return a code for the server even for system-user token configurations.
   * `prompt=login` makes Meta always offer both "Continue with Instagram" and "Continue with
   * Facebook"; without it a browser already signed in to Facebook continues as that Facebook
   * account and the Instagram option is hidden. `state` protects the callback against CSRF.
   */
  authorizeUrl(state: string): string {
    const url = new URL(`/${this.config.instagram.graphVersion}/dialog/oauth`, this.config.instagram.oauthBase);
    url.searchParams.set('client_id', this.app.appId);
    url.searchParams.set('redirect_uri', this.app.redirectUri);
    url.searchParams.set('config_id', this.app.configId);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('override_default_response_type', 'true');
    url.searchParams.set('prompt', 'login');
    url.searchParams.set('state', state);
    return url.toString();
  }

  /** Code → access token. The code is single-use; `redirect_uri` must match step 1 exactly. */
  async exchangeCode(code: string): Promise<AccessToken> {
    const url = this.graphUrl('/oauth/access_token');
    url.searchParams.set('client_id', this.app.appId);
    url.searchParams.set('client_secret', this.app.appSecret);
    url.searchParams.set('redirect_uri', this.app.redirectUri);
    url.searchParams.set('code', code);
    return this.tokenResponse(await this.request(url));
  }

  /**
   * Short-lived user token (about 1-2 h) → long-lived user token (about 60 days). System-user
   * tokens do not need this: they do not expire unless the configuration says so.
   */
  async exchangeLongLived(token: AccessToken): Promise<AccessToken> {
    if (token.expiresIn <= 0 || token.expiresIn > SHORT_LIVED_MAX_S) return token;
    const url = this.graphUrl('/oauth/access_token');
    url.searchParams.set('grant_type', 'fb_exchange_token');
    url.searchParams.set('client_id', this.app.appId);
    url.searchParams.set('client_secret', this.app.appSecret);
    url.searchParams.set('fb_exchange_token', token.accessToken);
    return this.tokenResponse(await this.request(url));
  }

  /** App-scoped Meta user ID of the token (used by the deauthorize callback). */
  async metaUserId(token: string): Promise<string> {
    const json = await this.get('/me', token, { fields: 'id' });
    if (json.id === undefined) throw new MetaApiError(502, undefined, undefined, 'Unexpected /me response');
    return String(json.id);
  }

  /**
   * Instagram professional accounts the login granted. System-user token configurations list
   * them under `assigned_instagram_accounts` (no Facebook Page needed); user token
   * configurations reach them through the user's Pages.
   */
  async instagramAccounts(token: string): Promise<IgAccount[]> {
    const accounts: IgAccount[] = [];
    try {
      const json = await this.get('/me/assigned_instagram_accounts', token, { fields: 'id,username' });
      for (const row of (json.data as Array<{ id?: unknown; username?: unknown }>) ?? []) {
        if (row.id !== undefined) accounts.push({ id: String(row.id), username: row.username ? String(row.username) : undefined });
      }
    } catch (e) {
      if (!(e instanceof MetaApiError) || e.isAuthError || e.isTransient) throw e;
      // Not a system-user token: fall back to Pages below.
    }
    if (accounts.length > 0) return accounts;
    try {
      const json = await this.get('/me/accounts', token, { fields: 'instagram_business_account{id,username}' });
      for (const row of (json.data as Array<{ instagram_business_account?: { id?: unknown; username?: unknown } }>) ?? []) {
        const ig = row.instagram_business_account;
        if (ig?.id !== undefined) accounts.push({ id: String(ig.id), username: ig.username ? String(ig.username) : undefined });
      }
    } catch (e) {
      if (!(e instanceof MetaApiError) || e.isAuthError || e.isTransient) throw e;
    }
    return accounts;
  }

  /** Granted permissions, when Meta lists them for this token type; empty otherwise. */
  async grantedPermissions(token: string): Promise<string[]> {
    try {
      const json = await this.get('/me/permissions', token, {});
      return ((json.data as Array<{ permission?: string; status?: string }>) ?? [])
        .filter((p) => p.status === 'granted' && p.permission)
        .map((p) => String(p.permission));
    } catch (e) {
      if (e instanceof MetaApiError && e.isAuthError) throw e;
      return [];
    }
  }

  /** The professional account's profile; optional fields are dropped and retried if refused. */
  async profile(token: string, igUserId: string): Promise<IgProfile> {
    return (await this.withFieldFallback([...PROFILE_FIELDS], OPTIONAL_PROFILE_FIELDS, (fields) =>
      this.get(`/${encodeURIComponent(igUserId)}`, token, { fields: fields.join(',') }),
    )) as IgProfile;
  }

  async mediaPage(token: string, igUserId: string, after: string | null, limit = 50): Promise<Page<IgMedia>> {
    const json = await this.withFieldFallback([...MEDIA_FIELDS], OPTIONAL_MEDIA_FIELDS, (fields) =>
      this.get(`/${encodeURIComponent(igUserId)}/media`, token, {
        fields: fields.join(','),
        limit: String(limit),
        ...(after ? { after } : {}),
      }),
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

  // ---- Publishing (SPECS §12, Phase 4) -----------------------------------------------------

  /** Creates a media container; Meta fetches `image_url` / `video_url` itself. Returns the container ID. */
  async createContainer(token: string, igUserId: string, params: ContainerParams): Promise<string> {
    const body: Record<string, string> = {};
    for (const [k, v] of Object.entries(params)) {
      if (v === undefined) continue;
      body[k] = Array.isArray(v) ? v.join(',') : String(v);
    }
    const json = await this.post(`/${encodeURIComponent(igUserId)}/media`, token, body);
    if (json.id === undefined) throw new MetaApiError(502, undefined, undefined, 'Container response without ID');
    return String(json.id);
  }

  async containerStatus(token: string, containerId: string): Promise<{ statusCode: ContainerStatus; status?: string }> {
    const json = await this.get(`/${encodeURIComponent(containerId)}`, token, { fields: 'status_code,status' });
    return { statusCode: String(json.status_code ?? 'IN_PROGRESS') as ContainerStatus, status: json.status ? String(json.status) : undefined };
  }

  /**
   * Publishes a finished container. Returns the Instagram media ID. A network failure is
   * reported with status 0 (ambiguous): the caller must check what happened before retrying.
   */
  async publishContainer(token: string, igUserId: string, creationId: string): Promise<string> {
    const json = await this.post(`/${encodeURIComponent(igUserId)}/media_publish`, token, { creation_id: creationId }, true);
    if (json.id === undefined) throw new MetaApiError(0, undefined, undefined, 'Publish response without media ID');
    return String(json.id);
  }

  /** Current publishing quota (`content_publishing_limit`); null if Meta does not answer it. */
  async publishingLimit(token: string, igUserId: string): Promise<{ used: number; total: number; windowSec: number } | null> {
    const json = await this.get(`/${encodeURIComponent(igUserId)}/content_publishing_limit`, token, { fields: 'quota_usage,config' });
    const row = ((json.data as Array<{ quota_usage?: number; config?: { quota_total?: number; quota_duration?: number } }>) ?? [])[0];
    if (!row || typeof row.quota_usage !== 'number' || typeof row.config?.quota_total !== 'number') return null;
    return { used: row.quota_usage, total: row.config.quota_total, windowSec: row.config.quota_duration ?? 86400 };
  }

  // ---- internals ------------------------------------------------------------------------

  private graphUrl(path: string) {
    const base = this.config.instagram.graphBase.replace(/\/$/, '');
    return new URL(`${base}/${this.config.instagram.graphVersion}${path}`);
  }

  /** Graph GET with the token and `appsecret_proof` (proves the call comes from our server). */
  private get(path: string, token: string, params: Record<string, string>) {
    const url = this.graphUrl(path);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    url.searchParams.set('access_token', token);
    url.searchParams.set('appsecret_proof', createHmac('sha256', this.app.appSecret).update(token).digest('hex'));
    return this.request(url);
  }

  /**
   * Graph POST (form body). `ambiguousOnNetworkError` makes a lost connection a status-0 error,
   * because the request may have reached Meta (used for media_publish).
   */
  private post(path: string, token: string, params: Record<string, string>, ambiguousOnNetworkError = false) {
    const url = this.graphUrl(path);
    const body = new URLSearchParams(params);
    body.set('access_token', token);
    body.set('appsecret_proof', createHmac('sha256', this.app.appSecret).update(token).digest('hex'));
    return this.request(url, { method: 'POST', body, headers: { 'content-type': 'application/x-www-form-urlencoded' } }, ambiguousOnNetworkError);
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

  private tokenResponse(json: Record<string, unknown>): AccessToken {
    if (!json.access_token) throw new MetaApiError(502, undefined, undefined, 'Unexpected token response');
    return { accessToken: String(json.access_token), expiresIn: Number(json.expires_in ?? 0) };
  }

  private async request(url: URL, init: RequestInit = {}, ambiguousOnNetworkError = false): Promise<Record<string, unknown>> {
    let res: Response;
    let text: string;
    try {
      res = await this.fetchImpl(url, { ...init, signal: AbortSignal.timeout(this.timeoutMs) });
      text = await res.text();
    } catch {
      // Status 0: no answer. The request may still have reached Meta.
      throw new MetaApiError(ambiguousOnNetworkError ? 0 : 503, undefined, undefined, 'Meta could not be reached');
    }
    let json: Record<string, unknown> = {};
    try {
      json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
      /* non-JSON error page */
    }
    if (!res.ok || json.error) {
      const err = (json.error ?? {}) as { message?: string; type?: string; code?: number; error_subcode?: number; error_user_msg?: string };
      const message = err.error_user_msg ?? err.message ?? (typeof json.error_message === 'string' ? json.error_message : `HTTP ${res.status}`);
      const code = err.code ?? (typeof json.code === 'number' ? json.code : undefined);
      const e = new MetaApiError(res.status, code, err.type ?? (json.error_type as string | undefined), message);
      e.subcode = err.error_subcode;
      throw e;
    }
    return json;
  }
}
