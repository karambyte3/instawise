/**
 * Domain model (SPECS §10, proposal). Kept free of React Native imports so it can be
 * unit-tested with plain Node.
 */

export type FieldSource = 'api' | 'manual';

export interface ProfileLink {
  title: string;
  url: string;
}

export interface Profile {
  id: string;
  /** null in manual mode (no Instagram connection). */
  instagramAccountId: string | null;
  username: string;
  displayName: string;
  biography: string;
  category: string;
  links: ProfileLink[];
  avatarAssetId: string | null;
  followersCount: number;
  followingCount: number;
  mediaCount: number;
  accountType: 'CREATOR' | 'BUSINESS' | 'MANUAL';
  fieldSources: Partial<Record<keyof Profile, FieldSource>>;
}

/**
 * Stored media reference:
 * - `bundle:<key>`: placeholder image shipped with the app (demo data);
 * - `media/<file>`: app-owned copy, relative to the app's document directory (SPECS §10);
 * - any other URI (web preview only, where there is no app-owned file system).
 * Resolved to a renderable source by `src/media/resolveSource.ts`.
 */
export type AssetRef = string;

/** Renderable source: a bundled asset (number) or a URI. */
export type AssetSource = number | string;

export interface MediaAsset {
  id: string;
  kind: 'image' | 'video';
  ref: AssetRef;
  width: number;
  height: number;
  durationSec?: number;
  fileSizeBytes?: number;
  mimeType?: string;
  /** Videos: still frame used for thumbnails and crop editing. */
  posterRef?: AssetRef;
  createdAt?: string;
}

export type PostOrigin = 'planned' | 'imported';
export type PostStatus = 'draft' | 'scheduled' | 'published_pending_match' | 'published' | 'removed';
export type PostKind = 'photo' | 'carousel' | 'reel';

/**
 * Normalised crop rectangle (0..1) relative to a base image region.
 * Crops never change the original files (SPECS §5).
 */
export interface CropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Feed aspect ratios supported by Instagram (SPECS §5). */
export type FeedAspect = '4:5' | '1:1' | '1.91:1' | '3:4';

/**
 * Feed crop: one aspect for the whole post (a carousel uses the first slide's aspect),
 * one rectangle per media item, relative to the full source image.
 */
export interface FeedCrop {
  aspect: FeedAspect;
  rects: Record<string, CropRect>;
}

/**
 * 3:4 grid thumbnail crop, relative to the feed-cropped first slide
 * (or to the full Reel cover). Missing = center (SPECS §3, §5).
 */
export type GridCrop = CropRect;

export interface Post {
  id: string;
  profileId: string;
  origin: PostOrigin;
  status: PostStatus;
  kind: PostKind;
  mediaIds: string[];
  /** Reel cover asset: a frame taken from the video or a custom image (SPECS §5). */
  coverAssetId?: string;
  /** Reel cover taken from the video: frame time in ms (informational). */
  coverFrameMs?: number;
  caption?: string;
  hashtags?: string[];
  location?: string;
  /** Planned posts: scheduled time in UTC (ISO 8601) + IANA timezone of creation (SPECS §7). */
  scheduledAt?: string;
  timezone?: string;
  /** Imported posts: Instagram `timestamp`. */
  publishedAt?: string;
  remoteId?: string;
  /** Imported Reels not shared to feed appear only in the Reels tab (SPECS §8). */
  isSharedToFeed?: boolean;
  feedCrop?: FeedCrop;
  gridCrop?: GridCrop;
  createdAt?: string;
  updatedAt?: string;
}

export interface GridVariant {
  id: string;
  profileId: string;
  /** Virtual pins, max 3, in display order. */
  pinnedPostIds: string[];
  archivedPostIds: string[];
  /** Manual order of unscheduled planned posts. */
  unscheduledOrder: string[];
  /** Imported order corrected once by hand; null = derived from timestamps (SPECS §4). */
  originalImportedOrder: string[] | null;
}

export interface Highlight {
  id: string;
  profileId: string;
  title: string;
  coverAssetId: string | null;
  order: number;
}
