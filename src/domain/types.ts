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

/** Image source: a bundled asset (number) or a local file / cached URI. */
export type AssetSource = number | string;

export interface MediaAsset {
  id: string;
  kind: 'image' | 'video';
  source: AssetSource;
  width: number;
  height: number;
  durationSec?: number;
}

export type PostOrigin = 'planned' | 'imported';
export type PostStatus = 'draft' | 'scheduled' | 'published_pending_match' | 'published' | 'removed';
export type PostKind = 'photo' | 'carousel' | 'reel';

/** 3:4 grid thumbnail position. 0.5/0.5 = center (default, SPECS §3). */
export interface GridCrop {
  focusX: number;
  focusY: number;
  scale: number;
}

export interface Post {
  id: string;
  profileId: string;
  origin: PostOrigin;
  status: PostStatus;
  kind: PostKind;
  mediaIds: string[];
  /** Reel cover asset (optional; defaults to the first media item). */
  coverAssetId?: string;
  caption?: string;
  /** Planned posts: scheduled time in UTC (ISO 8601) + IANA timezone of creation (SPECS §7). */
  scheduledAt?: string;
  timezone?: string;
  /** Imported posts: Instagram `timestamp`. */
  publishedAt?: string;
  remoteId?: string;
  /** Imported Reels not shared to feed appear only in the Reels tab (SPECS §8). */
  isSharedToFeed?: boolean;
  gridCrop?: GridCrop;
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
