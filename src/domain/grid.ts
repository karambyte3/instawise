import type { GridVariant, Post } from './types';

export const MAX_PINNED = 3;

function isVisiblePlanned(p: Post) {
  return p.origin === 'planned' && p.status !== 'removed' && p.status !== 'published';
}

function byTimeDesc(a?: string, b?: string) {
  return (b ? Date.parse(b) : 0) - (a ? Date.parse(a) : 0);
}

function inManualOrder(posts: Post[], order: string[]) {
  const index = new Map(order.map((id, i) => [id, i]));
  return [...posts].sort(
    (a, b) => (index.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (index.get(b.id) ?? Number.MAX_SAFE_INTEGER),
  );
}

/**
 * Profile grid order (SPECS §4):
 * pinned (max 3) → unscheduled planned (manual order) → scheduled planned (newest date first)
 * → imported (original Instagram order). Archived posts and Reels not shared to feed are hidden.
 */
export function orderProfileGrid(posts: Post[], variant: GridVariant): Post[] {
  const archived = new Set(variant.archivedPostIds);
  const visible = posts.filter(
    (p) =>
      !archived.has(p.id) &&
      (p.origin === 'imported' ? p.isSharedToFeed !== false : isVisiblePlanned(p)),
  );

  const byId = new Map(visible.map((p) => [p.id, p]));
  const pinned = variant.pinnedPostIds
    .slice(0, MAX_PINNED)
    .map((id) => byId.get(id))
    .filter((p): p is Post => p !== undefined);
  const pinnedIds = new Set(pinned.map((p) => p.id));
  const rest = visible.filter((p) => !pinnedIds.has(p.id));

  const unscheduled = inManualOrder(
    rest.filter((p) => p.origin === 'planned' && !p.scheduledAt),
    variant.unscheduledOrder,
  );
  const scheduled = rest
    .filter((p) => p.origin === 'planned' && p.scheduledAt)
    .sort((a, b) => byTimeDesc(a.scheduledAt, b.scheduledAt));
  const importedPosts = rest.filter((p) => p.origin === 'imported');
  const imported = variant.originalImportedOrder
    ? inManualOrder(importedPosts, variant.originalImportedOrder)
    : importedPosts.sort((a, b) => byTimeDesc(a.publishedAt, b.publishedAt));

  return [...pinned, ...unscheduled, ...scheduled, ...imported];
}

/** Reels tab: every Reel, including those not shared to feed, newest first. */
export function orderReelsTab(posts: Post[], variant: GridVariant): Post[] {
  const archived = new Set(variant.archivedPostIds);
  return posts
    .filter(
      (p) =>
        p.kind === 'reel' &&
        !archived.has(p.id) &&
        (p.origin === 'imported' || isVisiblePlanned(p)),
    )
    .sort((a, b) => {
      // Planned reels come first, same as in the grid.
      if (a.origin !== b.origin) return a.origin === 'planned' ? -1 : 1;
      return byTimeDesc(a.scheduledAt ?? a.publishedAt, b.scheduledAt ?? b.publishedAt);
    });
}

/** Asset shown in the 3:4 grid cell: carousel = first slide, Reel = cover (SPECS §3). */
export function thumbnailAssetId(post: Post): string | undefined {
  if (post.kind === 'reel' && post.coverAssetId) return post.coverAssetId;
  return post.mediaIds[0];
}

/**
 * Grid variant after a planned post is saved: new unscheduled posts go on top of the manual
 * order (OQ-2); scheduled or removed posts leave it; removed posts lose their virtual pin.
 */
export function variantAfterSave(variant: GridVariant, post: Post): GridVariant {
  const isUnscheduled = post.origin === 'planned' && !post.scheduledAt && isVisiblePlanned(post);
  const others = variant.unscheduledOrder.filter((id) => id !== post.id);
  const unscheduledOrder = !isUnscheduled
    ? others
    : variant.unscheduledOrder.includes(post.id)
      ? variant.unscheduledOrder
      : [post.id, ...others];
  const pinnedPostIds =
    post.status === 'removed' ? variant.pinnedPostIds.filter((id) => id !== post.id) : variant.pinnedPostIds;
  return { ...variant, unscheduledOrder, pinnedPostIds };
}
