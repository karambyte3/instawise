import { MetaApiError } from '../instagram/instagram-api.js';

/**
 * Pure publishing rules (SPECS §12, OQ-11..OQ-16). No I/O, so they are unit-tested directly.
 * Limits follow the Instagram API docs (read 16 and 19 Dec 2026) and the decided preview-only
 * rules; they are re-checked at publish time even though the planner already validated them.
 */
export const PUBLISH_LIMITS = {
  /** OQ-12 (decided): carousels over 10 items are preview only. The docs now say 20; verify on a real account before raising. */
  carouselMaxItems: 10,
  /** OQ-11: 4:5 to 1.91:1. 3:4 is preview only. */
  minAspect: 4 / 5,
  maxAspect: 1.91,
  publishableAspects: ['4:5', '1:1', '1.91:1'] as const,
  /** OQ-14 (API docs): Reels 3 s – 15 min, MP4/MOV, up to 300 MB. */
  reelMinSec: 3,
  reelMaxSec: 15 * 60,
  reelMaxBytes: 300 * 1024 ** 2,
  videoMimeTypes: ['video/mp4', 'video/quicktime'],
  imageMimeTypes: ['image/jpeg', 'image/png'],
  captionMax: 2200,
  hashtagsMax: 30,
  /** Long edge of the publish-ready JPEG (Instagram stores at most 1440 px wide). */
  maxPublishWidth: 1440,
} as const;

export type ErrorKind = 'transient' | 'permanent' | 'auth' | 'quota' | 'ambiguous';

/** The caption Instagram receives: caption, then the hashtags that are not already in it. */
export function publishCaption(caption: string | null | undefined, hashtags: string[]): string | undefined {
  const text = (caption ?? '').trim();
  const inText = new Set([...text.matchAll(/#([\p{L}\p{N}_]+)/gu)].map((m) => m[1]!.toLowerCase()));
  const extra = hashtags.filter((t) => !inText.has(t.toLowerCase())).map((t) => `#${t}`);
  const full = [text, extra.join(' ')].filter(Boolean).join('\n\n');
  return full || undefined;
}

/**
 * Caption comparison key for matching (SPECS §8 signal 1): case, whitespace, punctuation and
 * invisible characters do not matter; hashtags do.
 */
export function normalizeCaption(caption: string | null | undefined): string {
  return (caption ?? '')
    .normalize('NFKC')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}#@_]+/gu, ' ')
    .trim();
}

export interface PublishablePost {
  kind: 'photo' | 'carousel' | 'reel';
  mediaIds: string[];
  caption: string | null;
  hashtags: string[];
  feedCrop: unknown;
  coverAssetId: string | null;
}

export interface PublishableAsset {
  id: string;
  kind: 'image' | 'video';
  mimeType: string;
  width: number;
  height: number;
  durationSec: number | null;
  sizeBytes: bigint | null;
  uploadState: string;
}

/** Returns a user-facing reason why the post cannot be published, or null. Permanent: needs a change by the user. */
export function publishBlocker(post: PublishablePost, assets: Map<string, PublishableAsset>): string | null {
  if (post.mediaIds.length === 0) return 'The post has no media';
  const items = post.mediaIds.map((id) => assets.get(id));
  if (items.some((a) => !a || a.uploadState !== 'verified')) return 'A media file is missing or not uploaded completely';
  const list = items as PublishableAsset[];
  const caption = publishCaption(post.caption, post.hashtags) ?? '';
  if (caption.length > PUBLISH_LIMITS.captionMax) return `Caption is longer than ${PUBLISH_LIMITS.captionMax} characters`;
  const tagCount = new Set([...caption.matchAll(/#([\p{L}\p{N}_]+)/gu)].map((m) => m[1]!.toLowerCase())).size;
  if (tagCount > PUBLISH_LIMITS.hashtagsMax) return `More than ${PUBLISH_LIMITS.hashtagsMax} hashtags`;

  if (post.kind === 'reel') {
    const v = list[0]!;
    if (list.length !== 1 || v.kind !== 'video') return 'A Reel needs exactly one video';
    if (!(PUBLISH_LIMITS.videoMimeTypes as readonly string[]).includes(v.mimeType)) return 'Reels must be MP4 or MOV';
    if (v.durationSec !== null && (v.durationSec < PUBLISH_LIMITS.reelMinSec || v.durationSec > PUBLISH_LIMITS.reelMaxSec)) {
      return 'Reels must be between 3 seconds and 15 minutes';
    }
    if (v.sizeBytes !== null && v.sizeBytes > BigInt(PUBLISH_LIMITS.reelMaxBytes)) return 'Reels can be at most 300 MB';
    return null;
  }
  if (post.coverAssetId) return 'Only Reels have a cover';
  if (post.kind === 'carousel' && list.length > PUBLISH_LIMITS.carouselMaxItems) {
    return `Carousels over ${PUBLISH_LIMITS.carouselMaxItems} items are preview only`;
  }
  if (post.kind === 'photo' && list.length !== 1) return 'A photo post has one image';
  if (post.kind === 'photo' && list[0]!.kind !== 'image') return 'A photo post needs an image';
  if (post.kind === 'carousel' && list.length < 2) return 'A carousel needs at least two items';
  const aspect = (post.feedCrop as { aspect?: string } | null)?.aspect;
  if (aspect && !(PUBLISH_LIMITS.publishableAspects as readonly string[]).includes(aspect)) {
    return '3:4 posts are preview only; choose 4:5, 1:1 or 1.91:1';
  }
  for (const a of list) {
    if (a.kind === 'image' && !(PUBLISH_LIMITS.imageMimeTypes as readonly string[]).includes(a.mimeType)) return 'Unsupported image format';
    if (a.kind === 'video' && !(PUBLISH_LIMITS.videoMimeTypes as readonly string[]).includes(a.mimeType)) return 'Carousel videos must be MP4 or MOV';
  }
  return null;
}

/** How a failure is handled (SPECS §12 step 5). */
export function classifyError(e: unknown): ErrorKind {
  if (e instanceof MetaApiError) {
    if (e.isAuthError) return 'auth';
    if (e.isQuota) return 'quota';
    if (e.isTransient) return 'transient';
    return 'permanent';
  }
  // Our own infrastructure (storage, database, image processing of a valid file): retry.
  return 'transient';
}

/** Bounded exponential backoff with ±20 % jitter. */
export function backoffMs(base: number, attempt: number, cap = 60 * 60_000, random = Math.random): number {
  const raw = Math.min(cap, base * 2 ** Math.max(0, attempt - 1));
  return Math.round(raw * (0.8 + 0.4 * random()));
}

/** Container polling interval: base, doubling, at most 60 s. */
export function pollDelayMs(base: number, pollNo: number): number {
  return Math.min(60_000, base * 2 ** Math.max(0, pollNo));
}

/** Short, user-facing error text: Meta's message without tokens or URLs. */
export function userMessage(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e);
  return raw
    .replace(/https?:\/\/\S+/g, '[link]')
    .replace(/access_token=[^&\s]+/g, 'access_token=[hidden]')
    .slice(0, 300);
}
