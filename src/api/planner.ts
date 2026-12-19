import type { GridVariant, Highlight, MediaAsset, Post, Profile } from '@/domain/types';

import { api } from './client';

/** Typed calls for the planner API (server/src/planner). */

export interface PlannerSnapshot {
  profile: Profile;
  highlights: Highlight[];
  posts: Post[];
  assets: MediaAsset[];
  gridVariant: GridVariant;
  connection: { state: ConnectionState };
  serverTime: string;
}

/** Instagram connection (SPECS §8, §9). `none` = development demo account. */
export type ConnectionState = 'none' | 'connected' | 'needs_reconnect' | 'disconnected';

export interface PostContent {
  mediaIds: string[];
  coverAssetId?: string | null;
  coverFrameMs?: number | null;
  caption?: string | null;
  hashtags?: string[];
  location?: string | null;
  schedule?: { at: string; timezone: string } | null;
  feedCrop?: Post['feedCrop'] | null;
  gridCrop?: Post['gridCrop'] | null;
}

/** Converts an editor-built post to the API body. */
export function postContent(post: Post): PostContent {
  return {
    mediaIds: post.mediaIds,
    coverAssetId: post.coverAssetId ?? null,
    coverFrameMs: post.coverFrameMs ?? null,
    caption: post.caption ?? null,
    hashtags: post.hashtags ?? [],
    location: post.location ?? null,
    schedule: post.scheduledAt && post.timezone ? { at: post.scheduledAt, timezone: post.timezone } : null,
    feedCrop: post.feedCrop ?? null,
    gridCrop: post.gridCrop ?? null,
  };
}

export const plannerApi = {
  session: () => api<{ userId: string; csrfToken: string }>('/auth/session'),
  devLogin: (fixture: string) => api<{ userId: string; csrfToken: string }>('/auth/dev-login', { method: 'POST', json: { fixture } }),
  logout: () => api<void>('/auth/logout', { method: 'POST' }),

  snapshot: () => api<PlannerSnapshot>('/planner'),
  createPost: (content: PostContent) => api<Post>('/posts', { method: 'POST', json: content }),
  updatePost: (id: string, revision: number, content: PostContent) =>
    api<Post>(`/posts/${id}`, { method: 'PUT', json: { revision, ...content } }),
  cancelSchedule: (id: string, revision: number) => api<Post>(`/posts/${id}/cancel-schedule`, { method: 'POST', json: { revision } }),
  removePost: (id: string, revision: number) => api<Post>(`/posts/${id}/remove`, { method: 'POST', json: { revision } }),
  updateGrid: (v: GridVariant) =>
    api<GridVariant>('/grid', {
      method: 'PUT',
      json: {
        revision: v.revision,
        pinnedPostIds: v.pinnedPostIds,
        archivedPostIds: v.archivedPostIds,
        unscheduledOrder: v.unscheduledOrder,
        originalImportedOrder: v.originalImportedOrder,
        simulatedOrder: v.simulatedOrder ?? null,
      },
    }),
  reorder: (body: {
    revision: number;
    unscheduledOrder: string[];
    simulatedOrder: string[] | null;
    scheduleChanges: { postId: string; revision: number; at: string; timezone: string }[];
  }) => api<GridVariant>('/grid/reorder', { method: 'PUT', json: body }),
  markPublished: (id: string, revision: number) =>
    api<Post>(`/posts/${id}/mark-published`, { method: 'POST', json: { revision } }),
  replaceHighlights: (items: { id?: string; title: string; coverAssetId: string | null }[]) =>
    api<Highlight[]>('/highlights', { method: 'PUT', json: { items } }),
  updateProfileFields: (fields: { category?: string; links?: Profile['links'] }) =>
    api<Profile>('/profile', { method: 'PATCH', json: fields }),

  syncInstagram: () => api<{ queued: boolean }>('/instagram/sync', { method: 'POST' }),
  disconnectInstagram: () => api<void>('/instagram/disconnect', { method: 'POST' }),

  createUpload: (body: {
    kind: 'image' | 'video';
    mimeType: string;
    sizeBytes: number;
    width: number;
    height: number;
    durationSec?: number;
    posterFor?: string;
  }) => api<{ assetId: string; uploadUrl: string; uploadHeaders: Record<string, string> }>('/media/uploads', { method: 'POST', json: body }),
  completeUpload: (id: string) => api<MediaAsset>(`/media/${id}/complete`, { method: 'POST' }),
  deleteMedia: (id: string) => api<void>(`/media/${id}`, { method: 'DELETE' }),
};
