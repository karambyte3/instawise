/**
 * Fake Meta Graph API for content publishing (graph.facebook.com shapes from the Content Publishing
 * and IG Container docs, read 19 Dec 2026). Like Meta, it downloads every image_url / video_url
 * itself, so presigned storage URLs are really exercised. Behaviour switches let tests simulate
 * slow processing, lost responses, crashes and errors.
 */
import { createHmac } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

export const APP_SECRET = 'test-app-secret-0123456789';

export interface Container {
  id: string;
  ig: string;
  params: Record<string, string>;
  status: 'IN_PROGRESS' | 'FINISHED' | 'PUBLISHED' | 'ERROR' | 'EXPIRED';
  /** Status checks left before IN_PROGRESS becomes FINISHED. */
  pollsLeft: number;
  /** Downloaded image: first bytes and size from the JPEG header. */
  fetched?: { bytes: number; jpeg: boolean; width?: number; height?: number };
}

export interface PublishedMedia {
  id: string;
  ig: string;
  containerId: string;
  caption?: string;
  media_type: string;
  timestamp: string;
}

export type PublishMode =
  | 'ok'
  /** Publishes, then answers 500 (lost response). */
  | 'publish-then-500'
  /** Answers 500 without publishing. */
  | '500-no-publish'
  /** Publishes, then holds the response for `hangMs` (a worker can be killed meanwhile). */
  | 'publish-then-hang'
  /** Refuses with a permanent 400. */
  | 'reject';

export interface FakeMeta {
  server: Server;
  base: string;
  containers: Map<string, Container>;
  published: PublishedMedia[];
  publishCalls: number;
  createCalls: number;
  publishMode: PublishMode;
  hangMs: number;
  /** Video containers stay IN_PROGRESS for this many status checks. */
  videoPolls: number;
  /** Fail the next N container creations with a 500. */
  failCreates: number;
  /** Answer every call with an expired-token error. */
  authBroken: boolean;
  /** Hide published media from the media list (simulates delay in Meta's listing). */
  hideListing: boolean;
  quota: { used: number; total: number };
  /** Extra media returned by GET /{ig}/media (posts published outside the app). */
  external: PublishedMedia[];
  onPublishCall?: () => void;
  close(): void;
}

function jpegSize(b: Buffer): { width: number; height: number } | undefined {
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return undefined;
    const marker = b[i + 1]!;
    const len = b.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xc3) return { height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) };
    i += 2 + len;
  }
  return undefined;
}

export async function startFakeMetaPublish(): Promise<FakeMeta> {
  let seq = 0;
  const fake: FakeMeta = {
    server: null as unknown as Server,
    base: '',
    containers: new Map(),
    published: [],
    publishCalls: 0,
    createCalls: 0,
    publishMode: 'ok',
    hangMs: 5000,
    videoPolls: 0,
    failCreates: 0,
    authBroken: false,
    hideListing: false,
    quota: { used: 0, total: 100 },
    external: [],
    close() {
      fake.server.closeAllConnections();
      fake.server.close();
    },
  };

  fake.server = createServer(async (req, res) => {
    const url = new URL(req.url!, 'http://x');
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const q = req.method === 'POST' ? new URLSearchParams(raw) : url.searchParams;
    const send = (status: number, json: unknown) => {
      if (res.writableEnded) return;
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(json));
    };
    const token = q.get('access_token') ?? '';
    if (fake.authBroken) return send(400, { error: { message: 'Error validating access token: Session has expired', type: 'OAuthException', code: 190 } });
    if (!token || q.get('appsecret_proof') !== createHmac('sha256', APP_SECRET).update(token).digest('hex')) {
      return send(400, { error: { message: 'Invalid appsecret_proof provided in the API argument', type: 'GraphMethodException', code: 100 } });
    }
    const path = url.pathname.replace(/^\/v26\.0/, '');
    const parts = path.split('/').filter(Boolean);

    // POST /{ig}/media — create a container.
    if (req.method === 'POST' && parts.length === 2 && parts[1] === 'media') {
      fake.createCalls++;
      if (fake.failCreates > 0) {
        fake.failCreates--;
        return send(500, { error: { message: 'An unexpected error has occurred. Please retry your request later.', type: 'OAuthException', code: 2 } });
      }
      const params = Object.fromEntries([...q.entries()].filter(([k]) => k !== 'access_token' && k !== 'appsecret_proof'));
      const c: Container = { id: `cont${++seq}${Date.now()}`, ig: parts[0]!, params, status: 'FINISHED', pollsLeft: 0 };
      if (params.media_type === 'CAROUSEL') {
        const kids = (params.children ?? '').split(',').filter(Boolean);
        if (kids.length < 2 || kids.some((k) => fake.containers.get(k)?.status !== 'FINISHED' || fake.containers.get(k)?.params.is_carousel_item !== 'true')) {
          return send(400, { error: { message: 'Invalid carousel children', code: 100 } });
        }
        if (kids.some((k) => fake.containers.get(k)?.params.caption)) return send(400, { error: { message: 'Caption is not supported on carousel items', code: 100 } });
      } else {
        const mediaUrl = params.image_url ?? params.video_url;
        if (!mediaUrl) return send(400, { error: { message: 'Missing image_url or video_url', code: 100 } });
        const r = await fetch(mediaUrl).catch(() => null);
        if (!r || !r.ok) return send(400, { error: { message: 'Media download has failed. The media URI doesn\'t meet our requirements.', code: 9004, error_subcode: 2207052 } });
        const bytes = Buffer.from(await r.arrayBuffer());
        const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8;
        c.fetched = { bytes: bytes.length, jpeg, ...(jpeg ? jpegSize(bytes) : {}) };
        if (params.image_url && !jpeg) return send(400, { error: { message: 'Only JPEG images are supported', code: 9004 } });
        if (params.cover_url) {
          const cr = await fetch(params.cover_url).catch(() => null);
          if (!cr || !cr.ok) return send(400, { error: { message: 'Cover download failed', code: 9004 } });
        }
        if (params.video_url) {
          c.status = fake.videoPolls > 0 ? 'IN_PROGRESS' : 'FINISHED';
          c.pollsLeft = fake.videoPolls;
        }
      }
      fake.containers.set(c.id, c);
      return send(200, { id: c.id });
    }

    // POST /{ig}/media_publish
    if (req.method === 'POST' && parts.length === 2 && parts[1] === 'media_publish') {
      fake.publishCalls++;
      fake.onPublishCall?.();
      const c = fake.containers.get(q.get('creation_id') ?? '');
      if (!c) return send(400, { error: { message: 'Invalid creation_id', code: 100 } });
      if (c.status === 'PUBLISHED') return send(400, { error: { message: 'The media has already been published', code: 9007, error_subcode: 2207008 } });
      if (c.status !== 'FINISHED') return send(400, { error: { message: 'Media is not ready for publishing', code: 9007, error_subcode: 2207027 } });
      if (fake.publishMode === 'reject') return send(400, { error: { message: 'The aspect ratio is not supported.', code: 36003, error_subcode: 2207009 } });
      if (fake.publishMode === '500-no-publish') return send(500, { error: { message: 'Service temporarily unavailable', code: 2 } });
      const media: PublishedMedia = {
        id: `media${++seq}${Date.now()}`,
        ig: c.ig,
        containerId: c.id,
        caption: c.params.caption,
        media_type: c.params.media_type === 'CAROUSEL' ? 'CAROUSEL_ALBUM' : c.params.media_type === 'REELS' ? 'VIDEO' : 'IMAGE',
        timestamp: new Date().toISOString().replace('Z', '+0000'),
      };
      c.status = 'PUBLISHED';
      fake.published.push(media);
      if (fake.publishMode === 'publish-then-500') return send(500, { error: { message: 'Service temporarily unavailable', code: 2 } });
      if (fake.publishMode === 'publish-then-hang') {
        setTimeout(() => send(200, { id: media.id }), fake.hangMs).unref();
        return;
      }
      return send(200, { id: media.id });
    }

    // GET /{ig}/content_publishing_limit
    if (req.method === 'GET' && parts[1] === 'content_publishing_limit') {
      return send(200, { data: [{ quota_usage: fake.quota.used, config: { quota_total: fake.quota.total, quota_duration: 86400 } }] });
    }

    // GET /{ig}/media — newest first.
    if (req.method === 'GET' && parts.length === 2 && parts[1] === 'media') {
      const list = [...(fake.hideListing ? [] : fake.published.filter((m) => m.ig === parts[0])), ...fake.external.filter((m) => m.ig === parts[0])]
        .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
        .map((m) => ({ id: m.id, media_type: m.media_type, caption: m.caption, timestamp: m.timestamp, media_url: `${fake.base}/img/${m.id}.jpg` }));
      return send(200, { data: list, paging: { cursors: { before: 'a', after: 'b' } } });
    }

    // GET /{container}?fields=status_code
    if (req.method === 'GET' && parts.length === 1) {
      const c = fake.containers.get(parts[0]!);
      if (c) {
        if (c.status === 'IN_PROGRESS' && --c.pollsLeft <= 0) c.status = 'FINISHED';
        return send(200, { id: c.id, status_code: c.status, status: c.status === 'ERROR' ? 'Error: 2207026' : c.status });
      }
      // IG user profile (import).
      return send(200, { id: parts[0], username: 'creator', name: 'Creator', followers_count: 1, follows_count: 1, media_count: fake.published.length });
    }
    return send(404, { error: { message: `Unsupported ${req.method} ${path}`, code: 100 } });
  });

  // Images for the import cache.
  const original = fake.server.listeners('request')[0] as (...a: unknown[]) => void;
  fake.server.removeAllListeners('request');
  fake.server.on('request', (req, res) => {
    if (req.url?.startsWith('/img/')) {
      res.writeHead(200, { 'content-type': 'image/jpeg' });
      res.end(TINY_JPEG);
      return;
    }
    original(req, res);
  });

  await new Promise<void>((resolve) => fake.server.listen(0, '127.0.0.1', resolve));
  fake.base = `http://127.0.0.1:${(fake.server.address() as AddressInfo).port}`;
  return fake;
}

/** 1080×1350 JPEG header (enough for the import's size parser). */
const TINY_JPEG = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00,
  0xff, 0xc0, 0x00, 0x11, 0x08, 1350 >> 8, 1350 & 0xff, 1080 >> 8, 1080 & 0xff, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01,
  0xff, 0xd9,
]);
