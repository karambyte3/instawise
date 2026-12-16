import type { GridVariant, Highlight, MediaAsset, Post, Profile } from '../domain/types';

/** Row <-> domain mapping. Pure functions, unit-tested without SQLite. */

type Nullable<T> = T | null;

export interface PostRow {
  id: string;
  profile_id: string;
  origin: string;
  status: string;
  kind: string;
  media_ids: string;
  cover_asset_id: Nullable<string>;
  cover_frame_ms: Nullable<number>;
  caption: Nullable<string>;
  hashtags: Nullable<string>;
  location: Nullable<string>;
  scheduled_at: Nullable<string>;
  timezone: Nullable<string>;
  published_at: Nullable<string>;
  remote_id: Nullable<string>;
  is_shared_to_feed: Nullable<number>;
  feed_crop: Nullable<string>;
  grid_crop: Nullable<string>;
  created_at: string;
  updated_at: string;
}

export interface MediaAssetRow {
  id: string;
  kind: string;
  ref: string;
  poster_ref: Nullable<string>;
  width: number;
  height: number;
  duration_sec: Nullable<number>;
  file_size_bytes: Nullable<number>;
  mime_type: Nullable<string>;
  created_at: string;
}

export interface GridVariantRow {
  id: string;
  profile_id: string;
  pinned_post_ids: string;
  archived_post_ids: string;
  unscheduled_order: string;
  original_imported_order: Nullable<string>;
}

export interface HighlightRow {
  id: string;
  profile_id: string;
  title: string;
  cover_asset_id: Nullable<string>;
  sort_order: number;
  remote_id: Nullable<string>;
}

export interface ProfileRow {
  id: string;
  instagram_account_id: Nullable<string>;
  data: string;
  updated_at: string;
}

const json = (v: unknown) => (v === undefined ? null : JSON.stringify(v));
const parse = <T>(v: Nullable<string>): T | undefined => (v == null ? undefined : (JSON.parse(v) as T));
const opt = <T>(v: Nullable<T>): T | undefined => (v == null ? undefined : v);

export function postToRow(p: Post, now: string): PostRow {
  return {
    id: p.id,
    profile_id: p.profileId,
    origin: p.origin,
    status: p.status,
    kind: p.kind,
    media_ids: JSON.stringify(p.mediaIds),
    cover_asset_id: p.coverAssetId ?? null,
    cover_frame_ms: p.coverFrameMs ?? null,
    caption: p.caption ?? null,
    hashtags: json(p.hashtags),
    location: p.location ?? null,
    scheduled_at: p.scheduledAt ?? null,
    timezone: p.timezone ?? null,
    published_at: p.publishedAt ?? null,
    remote_id: p.remoteId ?? null,
    is_shared_to_feed: p.isSharedToFeed == null ? null : p.isSharedToFeed ? 1 : 0,
    feed_crop: json(p.feedCrop),
    grid_crop: json(p.gridCrop),
    created_at: p.createdAt ?? now,
    updated_at: p.updatedAt ?? now,
  };
}

export function rowToPost(r: PostRow): Post {
  return {
    id: r.id,
    profileId: r.profile_id,
    origin: r.origin as Post['origin'],
    status: r.status as Post['status'],
    kind: r.kind as Post['kind'],
    mediaIds: JSON.parse(r.media_ids) as string[],
    coverAssetId: opt(r.cover_asset_id),
    coverFrameMs: opt(r.cover_frame_ms),
    caption: opt(r.caption),
    hashtags: parse<string[]>(r.hashtags),
    location: opt(r.location),
    scheduledAt: opt(r.scheduled_at),
    timezone: opt(r.timezone),
    publishedAt: opt(r.published_at),
    remoteId: opt(r.remote_id),
    isSharedToFeed: r.is_shared_to_feed == null ? undefined : r.is_shared_to_feed === 1,
    feedCrop: parse<Post['feedCrop']>(r.feed_crop),
    gridCrop: parse<Post['gridCrop']>(r.grid_crop),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export function assetToRow(a: MediaAsset, now: string): MediaAssetRow {
  return {
    id: a.id,
    kind: a.kind,
    ref: a.ref,
    poster_ref: a.posterRef ?? null,
    width: a.width,
    height: a.height,
    duration_sec: a.durationSec ?? null,
    file_size_bytes: a.fileSizeBytes ?? null,
    mime_type: a.mimeType ?? null,
    created_at: a.createdAt ?? now,
  };
}

export function rowToAsset(r: MediaAssetRow): MediaAsset {
  return {
    id: r.id,
    kind: r.kind as MediaAsset['kind'],
    ref: r.ref,
    posterRef: opt(r.poster_ref),
    width: r.width,
    height: r.height,
    durationSec: opt(r.duration_sec),
    fileSizeBytes: opt(r.file_size_bytes),
    mimeType: opt(r.mime_type),
    createdAt: r.created_at,
  };
}

export function variantToRow(v: GridVariant): GridVariantRow {
  return {
    id: v.id,
    profile_id: v.profileId,
    pinned_post_ids: JSON.stringify(v.pinnedPostIds),
    archived_post_ids: JSON.stringify(v.archivedPostIds),
    unscheduled_order: JSON.stringify(v.unscheduledOrder),
    original_imported_order: json(v.originalImportedOrder ?? undefined),
  };
}

export function rowToVariant(r: GridVariantRow): GridVariant {
  return {
    id: r.id,
    profileId: r.profile_id,
    pinnedPostIds: JSON.parse(r.pinned_post_ids) as string[],
    archivedPostIds: JSON.parse(r.archived_post_ids) as string[],
    unscheduledOrder: JSON.parse(r.unscheduled_order) as string[],
    originalImportedOrder: parse<string[]>(r.original_imported_order) ?? null,
  };
}

export function highlightToRow(h: Highlight & { remoteId?: string }): HighlightRow {
  return {
    id: h.id,
    profile_id: h.profileId,
    title: h.title,
    cover_asset_id: h.coverAssetId,
    sort_order: h.order,
    remote_id: h.remoteId ?? null,
  };
}

export function rowToHighlight(r: HighlightRow): Highlight {
  return { id: r.id, profileId: r.profile_id, title: r.title, coverAssetId: r.cover_asset_id, order: r.sort_order };
}

export function profileToRow(p: Profile, now: string): ProfileRow {
  return { id: p.id, instagram_account_id: p.instagramAccountId, data: JSON.stringify(p), updated_at: now };
}

export function rowToProfile(r: ProfileRow): Profile {
  return { ...(JSON.parse(r.data) as Profile), id: r.id, instagramAccountId: r.instagram_account_id };
}

/**
 * Upsert with bound `$name` parameters. Uses ON CONFLICT ... DO UPDATE, not INSERT OR REPLACE:
 * a REPLACE deletes the old row first, which would cascade to child rows.
 */
export function upsertSql(table: string, row: object): { sql: string; params: Record<string, string | number | null> } {
  const cols = Object.keys(row);
  const params: Record<string, string | number | null> = {};
  for (const [k, v] of Object.entries(row)) params[`$${k}`] = v as string | number | null;
  return {
    sql:
      `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map((c) => `$${c}`).join(', ')}) ` +
      `ON CONFLICT(id) DO UPDATE SET ${cols.filter((c) => c !== 'id').map((c) => `${c} = excluded.${c}`).join(', ')}`,
    params,
  };
}
