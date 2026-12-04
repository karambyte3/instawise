import { create } from 'zustand';

import type { GridVariant, Highlight, MediaAsset, Post, Profile } from '@/domain/types';
import { mockAssets } from '@/mock/assets';
import { mockGridVariant, mockHighlights, mockPosts, mockProfile } from '@/mock/profile';

/**
 * In-memory state for the static profile (PoC step 2). SQLite persistence comes in step 3;
 * this store will then be hydrated from the database instead of mock data.
 */
interface PlannerState {
  profile: Profile;
  highlights: Highlight[];
  posts: Post[];
  assets: Record<string, MediaAsset>;
  gridVariant: GridVariant;
}

export const usePlannerStore = create<PlannerState>(() => ({
  profile: mockProfile,
  highlights: mockHighlights,
  posts: mockPosts,
  assets: Object.fromEntries(mockAssets.map((a) => [a.id, a])),
  gridVariant: mockGridVariant,
}));
