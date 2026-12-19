import type { GridVariant, Highlight, MediaAsset, Post, Profile } from '../generated/prisma/client.js';

/**
 * API shapes match the app's domain types (src/domain/types.ts in the app) so screens and
 * pure domain functions work unchanged. Dates are ISO strings.
 */
const iso = (d: Date | null | undefined) => (d ? d.toISOString() : undefined);
const opt = <T>(v: T | null | undefined) => (v === null ? undefined : v);

/** Fixture assets (dev login) render the app's bundled placeholder images. */
export function fixtureRef(objectKey: string): string | null {
  const m = /^fixtures\/[^/]+\/([a-z0-9]+)\.jpg$/.exec(objectKey);
  return m ? `bundle:${m[1]}` : null;
}

export interface ApiMediaAsset {
  id: string;
  kind: 'image' | 'video';
  ref: string;
  width: number;
  height: number;
  durationSec?: number;
  fileSizeBytes?: number;
  mimeType?: string;
  posterRef?: string;
  posterAssetId?: string;
  uploadState: string;
  createdAt?: string;
}

export function toApiAsset(a: MediaAsset, url: string, poster?: { id: string; url: string }): ApiMediaAsset {
  return {
    id: a.id,
    kind: a.kind,
    ref: url,
    width: a.width,
    height: a.height,
    durationSec: opt(a.durationSec),
    fileSizeBytes: a.sizeBytes === null ? undefined : Number(a.sizeBytes),
    mimeType: a.mimeType,
    posterRef: poster?.url,
    posterAssetId: poster?.id,
    uploadState: a.uploadState,
    createdAt: iso(a.createdAt),
  };
}

export function toApiPost(p: Post) {
  return {
    id: p.id,
    profileId: p.profileId,
    origin: p.origin,
    status: p.status,
    kind: p.kind,
    mediaIds: p.mediaIds,
    coverAssetId: opt(p.coverAssetId),
    coverFrameMs: opt(p.coverFrameMs),
    caption: opt(p.caption),
    hashtags: p.hashtags,
    location: opt(p.location),
    scheduledAt: iso(p.scheduledAt),
    timezone: opt(p.timezone),
    publishedAt: iso(p.publishedAt),
    remoteId: opt(p.remoteId),
    isSharedToFeed: opt(p.isSharedToFeed),
    feedCrop: opt(p.feedCrop) as unknown,
    gridCrop: opt(p.gridCrop) as unknown,
    matchState: p.matchState,
    matchCandidateId: opt(p.matchCandidateId),
    publishError: opt(p.publishError),
    revision: p.revision,
    createdAt: iso(p.createdAt),
    updatedAt: iso(p.updatedAt),
  };
}

export function toApiVariant(v: GridVariant) {
  return {
    id: v.id,
    profileId: v.profileId,
    pinnedPostIds: v.pinnedPostIds,
    archivedPostIds: v.archivedPostIds,
    unscheduledOrder: v.unscheduledOrder,
    originalImportedOrder: v.hasCorrectedOrder ? v.originalImportedOrder : null,
    simulatedOrder: Array.isArray(v.simulatedOrder) ? (v.simulatedOrder as string[]) : null,
    revision: v.revision,
  };
}

export function toApiHighlight(h: Highlight) {
  return { id: h.id, profileId: h.profileId, title: h.title, coverAssetId: h.coverAssetId, order: h.sortOrder };
}

export function toApiProfile(p: Profile) {
  const m = (p.metadata ?? {}) as Record<string, unknown>;
  return {
    id: p.id,
    instagramAccountId: p.remoteAccountId,
    username: (m.username as string) ?? '',
    displayName: (m.displayName as string) ?? '',
    biography: (m.biography as string) ?? '',
    category: (m.category as string) ?? '',
    links: (m.links as { title: string; url: string }[]) ?? [],
    avatarAssetId: (m.avatarAssetId as string | null) ?? null,
    followersCount: (m.followersCount as number) ?? 0,
    followingCount: (m.followingCount as number) ?? 0,
    mediaCount: (m.mediaCount as number) ?? 0,
    accountType: (m.accountType as string) ?? 'CREATOR',
    fieldSources: p.fieldSources as Record<string, 'api' | 'manual'>,
    syncState: p.syncState,
    lastSyncedAt: iso(p.lastSyncedAt),
  };
}
