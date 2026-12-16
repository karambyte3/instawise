import type { SQLiteDatabase } from 'expo-sqlite';

import type { GridVariant, Highlight, MediaAsset, Post, Profile } from '@/domain/types';

import {
  assetToRow,
  highlightToRow,
  postToRow,
  profileToRow,
  rowToAsset,
  rowToHighlight,
  rowToPost,
  rowToProfile,
  rowToVariant,
  upsertSql,
  variantToRow,
  type GridVariantRow,
  type HighlightRow,
  type MediaAssetRow,
  type PostRow,
  type ProfileRow,
} from './mappers';

export interface PlannerSnapshot {
  profile: Profile;
  highlights: Highlight[];
  posts: Post[];
  assets: MediaAsset[];
  gridVariant: GridVariant;
}

const now = () => new Date().toISOString();

async function upsert(db: SQLiteDatabase, table: string, row: object) {
  const { sql, params } = upsertSql(table, row);
  await db.runAsync(sql, params);
}

/** Loads the (single, MVP) profile with its plan. Returns null on an empty database. */
export async function loadSnapshot(db: SQLiteDatabase): Promise<PlannerSnapshot | null> {
  const profileRow = await db.getFirstAsync<ProfileRow>('SELECT * FROM profiles ORDER BY rowid LIMIT 1');
  if (!profileRow) return null;
  const profileId = profileRow.id;
  const [posts, assets, highlights, variant] = [
    await db.getAllAsync<PostRow>('SELECT * FROM posts WHERE profile_id = ?', profileId),
    await db.getAllAsync<MediaAssetRow>('SELECT * FROM media_assets'),
    await db.getAllAsync<HighlightRow>('SELECT * FROM highlights WHERE profile_id = ? ORDER BY sort_order', profileId),
    await db.getFirstAsync<GridVariantRow>('SELECT * FROM grid_variants WHERE profile_id = ? ORDER BY rowid LIMIT 1', profileId),
  ];
  return {
    profile: rowToProfile(profileRow),
    posts: posts.map(rowToPost),
    assets: assets.map(rowToAsset),
    highlights: highlights.map(rowToHighlight),
    gridVariant: variant
      ? rowToVariant(variant)
      : {
          id: `variant-${profileId}`,
          profileId,
          pinnedPostIds: [],
          archivedPostIds: [],
          unscheduledOrder: [],
          originalImportedOrder: null,
        },
  };
}

/** Writes a whole snapshot (used to seed the demo profile on first start). */
export async function saveSnapshot(db: SQLiteDatabase, s: PlannerSnapshot): Promise<void> {
  const t = now();
  await db.withTransactionAsync(async () => {
    await upsert(db, 'profiles', profileToRow(s.profile, t));
    for (const a of s.assets) await upsert(db, 'media_assets', assetToRow(a, t));
    for (const p of s.posts) await upsert(db, 'posts', postToRow(p, t));
    for (const h of s.highlights) await upsert(db, 'highlights', highlightToRow(h));
    await upsert(db, 'grid_variants', variantToRow(s.gridVariant));
  });
}

/** Saves a post together with its new media and the updated grid variant, atomically. */
export async function savePost(
  db: SQLiteDatabase,
  post: Post,
  newAssets: MediaAsset[],
  variant: GridVariant,
): Promise<void> {
  const t = now();
  await db.withTransactionAsync(async () => {
    for (const a of newAssets) await upsert(db, 'media_assets', assetToRow(a, t));
    await upsert(db, 'posts', postToRow(post, t));
    await upsert(db, 'grid_variants', variantToRow(variant));
  });
}

/** Asset IDs that no post, highlight or profile references any more. */
export async function findOrphanAssetIds(db: SQLiteDatabase, candidateIds: string[]): Promise<string[]> {
  if (candidateIds.length === 0) return [];
  const used = new Set<string>();
  for (const r of await db.getAllAsync<{ media_ids: string; cover_asset_id: string | null }>(
    'SELECT media_ids, cover_asset_id FROM posts',
  )) {
    for (const id of JSON.parse(r.media_ids) as string[]) used.add(id);
    if (r.cover_asset_id) used.add(r.cover_asset_id);
  }
  for (const r of await db.getAllAsync<{ cover_asset_id: string | null }>('SELECT cover_asset_id FROM highlights')) {
    if (r.cover_asset_id) used.add(r.cover_asset_id);
  }
  for (const r of await db.getAllAsync<{ data: string }>('SELECT data FROM profiles')) {
    const avatar = (JSON.parse(r.data) as Profile).avatarAssetId;
    if (avatar) used.add(avatar);
  }
  return candidateIds.filter((id) => !used.has(id));
}

export async function deleteAssetRows(db: SQLiteDatabase, ids: string[]): Promise<void> {
  for (const id of ids) await db.runAsync('DELETE FROM media_assets WHERE id = ?', id);
}
