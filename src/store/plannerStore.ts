import { create } from 'zustand';

import { ApiError, setCsrfToken, setUnauthorizedHandler } from '@/api/client';
import { plannerApi, postContent, type ConnectionState, type PlannerSnapshot } from '@/api/planner';
import type { GridVariant, Highlight, MediaAsset, Post, Profile } from '@/domain/types';
import type { ReorderPlan } from '@/domain/grid';
import { deleteUnusedMedia } from '@/media/mediaLibrary';

/**
 * App state (SPECS v0.4 §10): the server (PostgreSQL) is the source of truth; this store is a
 * per-session cache of it. Online-first: changes go to the API, then the store is refreshed.
 * No offline writes; a lost connection is shown explicitly.
 */

type AuthState = 'checking' | 'signedOut' | 'signedIn';

interface PlannerState {
  auth: AuthState;
  status: 'idle' | 'loading' | 'ready' | 'error';
  error: string | null;
  offline: boolean;
  userId: string | null;
  profile: Profile;
  highlights: Highlight[];
  posts: Post[];
  assets: Record<string, MediaAsset>;
  gridVariant: GridVariant;
  connection: ConnectionState;

  /** Restores the session from the cookie, then loads data. */
  init: () => Promise<void>;
  devLogin: (fixture: string) => Promise<void>;
  /** Ends this session and clears the private cache; scheduled jobs are untouched (SPECS §9). */
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  /** Creates or updates a planned post. Media must already be uploaded. */
  savePost: (post: Post, newAssets: MediaAsset[], replacedAssetIds?: string[]) => Promise<void>;
  /** "Remove from plan" (SPECS §4): status `removed`, media kept. */
  removeFromPlan: (postId: string) => Promise<void>;
  /** Cancel a schedule (OQ-19); the caller confirms first. */
  cancelSchedule: (postId: string) => Promise<void>;
  updateGrid: (next: GridVariant) => Promise<void>;
  /** Reorder mode "Done": order and date swaps in one request (SPECS §4). */
  commitReorder: (plan: ReorderPlan) => Promise<void>;
  markPublished: (postId: string) => Promise<void>;
  /** Publish now (SPECS §7); the caller confirms first. */
  publishNow: (postId: string) => Promise<void>;
  /** Retry after a failure (SPECS §7, §12). */
  retryPublish: (postId: string) => Promise<void>;
  /** Answer a suggested match with a post published outside the app (SPECS §8). */
  resolveMatch: (postId: string, same: boolean) => Promise<void>;
  /** Unread in-app notifications (SPECS §7). */
  unreadNotifications: number;
  replaceHighlights: (items: { id?: string; title: string; coverAssetId: string | null }[]) => Promise<void>;
  updateProfileFields: (fields: { category?: string; links?: Profile['links'] }) => Promise<void>;
  /** Re-import from Instagram in the background, then reload. */
  syncInstagram: () => Promise<void>;
  /** Removes the Instagram token (SPECS §9); plans stay. */
  disconnectInstagram: () => Promise<void>;
  /** Deletes media uploaded in an editor session that was cancelled. */
  discardUnsavedAssets: (assets: MediaAsset[]) => void;
}

const EMPTY_PROFILE: Profile = {
  id: '',
  instagramAccountId: null,
  username: '',
  displayName: '',
  biography: '',
  category: '',
  links: [],
  avatarAssetId: null,
  followersCount: 0,
  followingCount: 0,
  mediaCount: 0,
  accountType: 'CREATOR',
  fieldSources: {},
};
const EMPTY_VARIANT: GridVariant = {
  id: '',
  profileId: '',
  pinnedPostIds: [],
  archivedPostIds: [],
  unscheduledOrder: [],
  originalImportedOrder: null,
};
const EMPTY = {
  status: 'idle' as const,
  error: null,
  userId: null,
  profile: EMPTY_PROFILE,
  highlights: [],
  posts: [],
  assets: {},
  gridVariant: EMPTY_VARIANT,
  connection: 'none' as ConnectionState,
  unreadNotifications: 0,
};

/** While a post is publishing, the app re-checks the server this often to show the outcome. */
const PUBLISHING_POLL_MS = 10_000;
let pollTimer: ReturnType<typeof setTimeout> | null = null;

const byId = (assets: MediaAsset[]) => Object.fromEntries(assets.map((a) => [a.id, a]));
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

function applySnapshot(s: PlannerSnapshot) {
  return {
    status: 'ready' as const,
    error: null,
    offline: false,
    profile: s.profile,
    highlights: s.highlights,
    posts: s.posts,
    assets: byId(s.assets),
    gridVariant: s.gridVariant,
    connection: s.connection?.state ?? 'none',
  };
}

export const usePlannerStore = create<PlannerState>((set, get) => {
  const signedOut = () => {
    setCsrfToken(null);
    if (pollTimer) clearTimeout(pollTimer);
    pollTimer = null;
    set({ ...EMPTY, auth: 'signedOut', offline: false });
  };
  setUnauthorizedHandler(() => {
    if (get().auth === 'signedIn') signedOut();
  });

  /** Runs a mutation; on a conflict or failure the store re-syncs with the server. */
  const mutate = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (e) {
      if (e instanceof ApiError && e.status === 0) set({ offline: true });
      await get().refresh().catch(() => undefined);
      throw e;
    }
    await get().refresh();
  };

  return {
    ...EMPTY,
    auth: 'checking',
    offline: false,

    init: async () => {
      try {
        const s = await plannerApi.session();
        setCsrfToken(s.csrfToken);
        set({ auth: 'signedIn', userId: s.userId });
        await get().refresh();
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return signedOut();
        set({ auth: 'signedOut', status: 'error', error: message(e), offline: e instanceof ApiError && e.status === 0 });
      }
    },

    devLogin: async (fixture) => {
      const s = await plannerApi.devLogin(fixture);
      setCsrfToken(s.csrfToken);
      set({ auth: 'signedIn', userId: s.userId });
      await get().refresh();
    },

    logout: async () => {
      try {
        await plannerApi.logout();
      } finally {
        signedOut();
      }
    },

    refresh: async () => {
      if (get().status !== 'ready') set({ status: 'loading' });
      try {
        const [snapshot, notes] = await Promise.all([plannerApi.snapshot(), plannerApi.notifications().catch(() => null)]);
        set({ ...applySnapshot(snapshot), ...(notes ? { unreadNotifications: notes.unread } : {}) });
        // Follow posts that are being published until they finish (the worker runs on the server).
        if (pollTimer) clearTimeout(pollTimer);
        pollTimer = null;
        if (snapshot.posts.some((p) => p.status === 'publishing')) {
          pollTimer = setTimeout(() => {
            if (get().auth === 'signedIn') void get().refresh();
          }, PUBLISHING_POLL_MS);
        }
      } catch (e) {
        if (e instanceof ApiError && e.status === 0) {
          // Keep showing the last data, but make the lost connection explicit.
          set((s) => ({ offline: true, status: s.status === 'ready' ? 'ready' : 'error', error: message(e) }));
          return;
        }
        if (e instanceof ApiError && e.status === 401) return;
        set({ status: 'error', error: message(e) });
      }
    },

    savePost: async (post, newAssets, replacedAssetIds = []) => {
      const existing = get().posts.find((p) => p.id === post.id);
      set((s) => ({ assets: { ...s.assets, ...byId(newAssets) } }));
      await mutate(() =>
        existing?.revision !== undefined
          ? plannerApi.updatePost(post.id, existing.revision, postContent(post))
          : plannerApi.createPost(postContent(post)),
      );
      // Media dropped while editing: the server refuses to delete anything still referenced.
      if (replacedAssetIds.length) void deleteUnusedMedia(replacedAssetIds.map((id) => ({ id }) as MediaAsset));
    },

    removeFromPlan: async (postId) => {
      const post = get().posts.find((p) => p.id === postId);
      if (!post || post.origin !== 'planned' || post.revision === undefined) return;
      await mutate(() => plannerApi.removePost(postId, post.revision!));
    },

    cancelSchedule: async (postId) => {
      const post = get().posts.find((p) => p.id === postId);
      if (!post || post.revision === undefined) return;
      await mutate(() => plannerApi.cancelSchedule(postId, post.revision!));
    },

    updateGrid: async (next) => {
      const previous = get().gridVariant;
      set({ gridVariant: next }); // optimistic; reverted by refresh() on failure
      try {
        set({ gridVariant: await plannerApi.updateGrid({ ...next, revision: previous.revision }) });
      } catch (e) {
        await get().refresh();
        throw e;
      }
    },

    commitReorder: async (plan) => {
      const { gridVariant, posts } = get();
      const revisions = new Map(posts.map((p) => [p.id, p.revision]));
      try {
        set({
          gridVariant: await plannerApi.reorder({
            revision: gridVariant.revision ?? 1,
            unscheduledOrder: plan.unscheduledOrder,
            simulatedOrder: plan.simulatedOrder,
            scheduleChanges: plan.scheduleChanges.map((c) => ({
              postId: c.postId,
              revision: revisions.get(c.postId) ?? 1,
              at: c.to.at,
              timezone: c.to.timezone,
            })),
          }),
        });
      } finally {
        await get().refresh();
      }
    },

    markPublished: async (postId) => {
      const post = get().posts.find((p) => p.id === postId);
      if (!post || post.revision === undefined) return;
      await mutate(() => plannerApi.markPublished(postId, post.revision!));
    },

    publishNow: async (postId) => {
      const post = get().posts.find((p) => p.id === postId);
      if (!post || post.revision === undefined) return;
      const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
      await mutate(() => plannerApi.publishNow(postId, post.revision!, timezone));
    },

    retryPublish: async (postId) => {
      const post = get().posts.find((p) => p.id === postId);
      if (!post || post.revision === undefined) return;
      await mutate(() => plannerApi.retryPublish(postId, post.revision!));
    },

    resolveMatch: async (postId, same) => {
      const post = get().posts.find((p) => p.id === postId);
      if (!post || post.revision === undefined) return;
      await mutate(() => (same ? plannerApi.confirmMatch(postId, post.revision!) : plannerApi.rejectMatch(postId, post.revision!)));
    },

    replaceHighlights: async (items) => {
      await mutate(() => plannerApi.replaceHighlights(items));
    },

    updateProfileFields: async (fields) => {
      await mutate(() => plannerApi.updateProfileFields(fields));
    },

    syncInstagram: async () => {
      await plannerApi.syncInstagram();
      // The import runs in the worker; reload a few times while it finishes.
      for (const delay of [3000, 8000, 20000]) {
        await new Promise((r) => setTimeout(r, delay));
        await get().refresh();
        if (get().profile.syncState === 'ok' || get().profile.syncState === 'failed') break;
      }
    },

    disconnectInstagram: async () => {
      await mutate(() => plannerApi.disconnectInstagram());
    },

    discardUnsavedAssets: (assets) => {
      void deleteUnusedMedia(assets);
    },
  };
});
