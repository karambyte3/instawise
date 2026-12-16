import { FEED_ASPECT_RATIOS, ensureCrop } from './crop.ts';
import { utcToWallTime, wallTimeToUtc, type WallTime } from './time.ts';
import type { CropRect, FeedAspect, MediaAsset, Post, PostKind } from './types';

/** Instagram limits the app enforces (src/config/instagramLimits.json, SPECS §5 / OQ-10). */
export interface InstagramLimits {
  carouselMaxItems: number;
  reelMinDurationSec: number;
  reelMaxDurationSec: number;
  carouselVideoMaxDurationSec: number;
  captionMaxLength: number;
  hashtagsMax: number;
  imageMimeTypes: string[];
  videoMimeTypes: string[];
  feedAspects: FeedAspect[];
}

/** Editable state of the create/edit post screen (SPECS §5). */
export interface PostDraft {
  id: string;
  mediaIds: string[];
  feedAspect: FeedAspect;
  feedRects: Record<string, CropRect>;
  gridCrop?: CropRect;
  coverAssetId?: string;
  coverFrameMs?: number;
  caption: string;
  hashtagsText: string;
  location: string;
  /** null = no date (draft). Wall time in the post's own timezone (SPECS §7). */
  schedule: { wall: WallTime; timeZone: string } | null;
}

type AssetLookup = Record<string, Pick<MediaAsset, 'id' | 'kind' | 'width' | 'height' | 'durationSec' | 'mimeType'>>;

/** Single image = photo, single video = Reel, several items = carousel. */
export function deriveKind(mediaIds: string[], assets: AssetLookup): PostKind | null {
  if (mediaIds.length === 0) return null;
  if (mediaIds.length > 1) return 'carousel';
  return assets[mediaIds[0]!]?.kind === 'video' ? 'reel' : 'photo';
}

/** "#sea, sunset #Sofia" → ["sea", "sunset", "Sofia"] (no #, no duplicates, order kept). */
export function parseHashtags(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of text.split(/[\s,]+/)) {
    const tag = raw.replace(/^#+/, '').trim();
    if (!tag || !/^[\p{L}\p{N}_]+$/u.test(tag)) continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
  }
  return out;
}

export function formatHashtags(tags: string[] | undefined): string {
  return (tags ?? []).map((t) => `#${t}`).join(' ');
}

/** Problems that would make Instagram reject the post. Empty = valid. */
export function validateDraft(draft: PostDraft, assets: AssetLookup, limits: InstagramLimits): string[] {
  const errors: string[] = [];
  const kind = deriveKind(draft.mediaIds, assets);
  if (!kind) errors.push('Add at least one photo or video.');
  if (draft.mediaIds.some((id) => !assets[id])) errors.push('Some media files are missing.');

  if (kind === 'carousel' && draft.mediaIds.length > limits.carouselMaxItems) {
    errors.push(`A carousel can have at most ${limits.carouselMaxItems} items.`);
  }
  for (const id of draft.mediaIds) {
    const a = assets[id];
    if (!a || a.kind !== 'video' || a.durationSec == null) continue;
    if (kind === 'reel') {
      if (a.durationSec < limits.reelMinDurationSec) {
        errors.push(`A Reel must be at least ${limits.reelMinDurationSec} seconds long.`);
      }
      if (a.durationSec > limits.reelMaxDurationSec) {
        errors.push(`A Reel can be at most ${Math.round(limits.reelMaxDurationSec / 60)} minutes long.`);
      }
    } else if (a.durationSec > limits.carouselVideoMaxDurationSec) {
      errors.push(`Videos in a carousel can be at most ${limits.carouselVideoMaxDurationSec} seconds long.`);
    }
  }
  for (const id of draft.mediaIds) {
    const mime = assets[id]?.mimeType;
    if (mime && ![...limits.imageMimeTypes, ...limits.videoMimeTypes].includes(mime)) {
      errors.push(`Unsupported file format: ${mime}.`);
    }
  }
  if (!limits.feedAspects.includes(draft.feedAspect)) errors.push('Unsupported aspect ratio.');
  if (draft.caption.length > limits.captionMaxLength) {
    errors.push(`The caption can be at most ${limits.captionMaxLength} characters.`);
  }
  const tagCount = new Set([
    ...parseHashtags(draft.hashtagsText).map((t) => t.toLowerCase()),
    ...[...draft.caption.matchAll(/#([\p{L}\p{N}_]+)/gu)].map((m) => m[1]!.toLowerCase()),
  ]).size;
  if (tagCount > limits.hashtagsMax) errors.push(`Instagram allows at most ${limits.hashtagsMax} hashtags.`);
  return [...new Set(errors)];
}

/** Builds the post that is stored. Crops are normalised so they are always valid. */
export function buildPost(
  draft: PostDraft,
  assets: AssetLookup,
  base: { profileId: string; existing?: Post; now: string },
): Post {
  const kind = deriveKind(draft.mediaIds, assets) ?? 'photo';
  const aspect = FEED_ASPECT_RATIOS[draft.feedAspect];
  const rects: Record<string, CropRect> = {};
  for (const id of draft.mediaIds) {
    const a = assets[id];
    if (a) rects[id] = ensureCrop(draft.feedRects[id], a, aspect);
  }
  const scheduledAt = draft.schedule ? wallTimeToUtc(draft.schedule.wall, draft.schedule.timeZone) : undefined;
  const hashtags = parseHashtags(draft.hashtagsText);
  const existing = base.existing;
  const status = existing && (existing.status === 'published' || existing.status === 'publishing')
    ? existing.status
    : scheduledAt
      ? 'scheduled'
      : 'draft';

  return {
    id: draft.id,
    profileId: base.profileId,
    origin: 'planned',
    status,
    kind,
    mediaIds: [...draft.mediaIds],
    coverAssetId: kind === 'reel' ? draft.coverAssetId : undefined,
    coverFrameMs: kind === 'reel' ? draft.coverFrameMs : undefined,
    caption: draft.caption.trim() || undefined,
    hashtags: hashtags.length ? hashtags : undefined,
    location: draft.location.trim() || undefined,
    scheduledAt,
    timezone: draft.schedule?.timeZone,
    remoteId: existing?.remoteId,
    revision: existing?.revision,
    feedCrop: kind === 'reel' ? undefined : { aspect: draft.feedAspect, rects },
    gridCrop: draft.gridCrop,
    createdAt: existing?.createdAt ?? base.now,
    updatedAt: base.now,
  };
}

export function draftFromPost(post: Post, defaultAspect: FeedAspect): PostDraft {
  return {
    id: post.id,
    mediaIds: [...post.mediaIds],
    feedAspect: post.feedCrop?.aspect ?? defaultAspect,
    feedRects: { ...(post.feedCrop?.rects ?? {}) },
    gridCrop: post.gridCrop,
    coverAssetId: post.coverAssetId,
    coverFrameMs: post.coverFrameMs,
    caption: post.caption ?? '',
    hashtagsText: formatHashtags(post.hashtags),
    location: post.location ?? '',
    schedule:
      post.scheduledAt && post.timezone
        ? { wall: utcToWallTime(post.scheduledAt, post.timezone), timeZone: post.timezone }
        : null,
  };
}
