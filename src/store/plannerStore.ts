import { create } from 'zustand';

import { getDatabase } from '@/db/database';
import {
  deleteAssetRows,
  findOrphanAssetIds,
  loadSnapshot,
  savePost as savePostRow,
  saveSnapshot,
  type PlannerSnapshot,
} from '@/db/repository';
import { variantAfterSave } from '@/domain/grid';
import type { GridVariant, Highlight, MediaAsset, Post, Profile } from '@/domain/types';
import { deleteAssetFiles } from '@/media/mediaLibrary';
import { mockAssets } from '@/mock/assets';
import { mockGridVariant, mockHighlights, mockPosts, mockProfile } from '@/mock/profile';

/**
 * App state, hydrated from SQLite (SPECS §10). Local data is authoritative for plans (§8);
 * every change is written to the database before the UI state is updated.
 */
interface PlannerState {
  status: 'loading' | 'ready' | 'error';
  error: string | null;
  profile: Profile;
  highlights: Highlight[];
  posts: Post[];
  assets: Record<string, MediaAsset>;
  gridVariant: GridVariant;

  hydrate: () => Promise<void>;
  /** Creates or updates a planned post with its newly imported media. */
  savePost: (post: Post, newAssets: MediaAsset[], replacedAssetIds?: string[]) => Promise<void>;
  /** "Remove from plan" (SPECS §4): status `removed`, media kept. */
  removeFromPlan: (postId: string) => Promise<void>;
  /** Deletes files of media imported in an editor session that was cancelled. */
  discardUnsavedAssets: (assets: MediaAsset[]) => void;
}

/** First start: the manual-mode demo profile from step 2, so the app is never empty. */
function demoSnapshot(): PlannerSnapshot {
  return {
    profile: mockProfile,
    highlights: mockHighlights,
    posts: mockPosts,
    assets: mockAssets,
    gridVariant: mockGridVariant,
  };
}

const byId = (assets: MediaAsset[]) => Object.fromEntries(assets.map((a) => [a.id, a]));

export const usePlannerStore = create<PlannerState>((set, get) => ({
  status: 'loading',
  error: null,
  // Placeholders until hydrate() finishes; screens render only when status === 'ready'.
  profile: mockProfile,
  highlights: [],
  posts: [],
  assets: {},
  gridVariant: mockGridVariant,

  hydrate: async () => {
    try {
      const db = await getDatabase();
      let snapshot = await loadSnapshot(db);
      if (!snapshot) {
        snapshot = demoSnapshot();
        await saveSnapshot(db, snapshot);
      }
      set({
        status: 'ready',
        error: null,
        profile: snapshot.profile,
        highlights: snapshot.highlights,
        posts: snapshot.posts,
        assets: byId(snapshot.assets),
        gridVariant: snapshot.gridVariant,
      });
    } catch (e) {
      set({ status: 'error', error: e instanceof Error ? e.message : String(e) });
    }
  },

  savePost: async (post, newAssets, replacedAssetIds = []) => {
    const db = await getDatabase();
    const variant = variantAfterSave(get().gridVariant, post);
    await savePostRow(db, post, newAssets, variant);
    set((s) => {
      const exists = s.posts.some((p) => p.id === post.id);
      return {
        posts: exists ? s.posts.map((p) => (p.id === post.id ? post : p)) : [post, ...s.posts],
        assets: { ...s.assets, ...byId(newAssets) },
        gridVariant: variant,
      };
    });
    // Media dropped from the post during editing: delete only if nothing else uses it.
    const orphans = await findOrphanAssetIds(db, replacedAssetIds);
    if (orphans.length > 0) {
      const assets = get().assets;
      for (const id of orphans) {
        const a = assets[id];
        if (a) deleteAssetFiles(a);
      }
      await deleteAssetRows(db, orphans);
      set((s) => {
        const next = { ...s.assets };
        for (const id of orphans) delete next[id];
        return { assets: next };
      });
    }
  },

  removeFromPlan: async (postId) => {
    const post = get().posts.find((p) => p.id === postId);
    if (!post || post.origin !== 'planned') return;
    await get().savePost({ ...post, status: 'removed', updatedAt: new Date().toISOString() }, []);
  },

  discardUnsavedAssets: (assets) => {
    for (const a of assets) deleteAssetFiles(a);
  },
}));
