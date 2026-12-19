import type { GridVariant, Post } from './types';

export const MAX_PINNED = 3;

function isVisiblePlanned(p: Post) {
  return p.origin === 'planned' && p.status !== 'removed' && p.status !== 'published';
}

/**
 * Posts that exist on Instagram: imported ones, and planned posts the app published (or that were
 * matched to a real post), which carry the remote ID and replace the imported duplicate (SPECS §8).
 * They are placed and treated like imported posts.
 */
export function isOnInstagram(p: Post): boolean {
  return p.origin === 'imported' || (p.origin === 'planned' && p.status === 'published' && !!p.remoteId);
}

/** Timestamp used to place a post that is on Instagram. */
const instagramTime = (p: Post) => p.publishedAt ?? p.scheduledAt;

/**
 * Scheduled posts, newest date first. Equal dates follow the server's publishing order (SPECS §12
 * tie-breaking: created first, then lower ID, publishes first and so appears lower in the grid).
 */
function scheduledNewestFirst(a: Post, b: Post) {
  return (
    byTimeDesc(a.scheduledAt, b.scheduledAt) ||
    byTimeDesc(a.createdAt, b.createdAt) ||
    (a.id < b.id ? 1 : a.id > b.id ? -1 : 0)
  );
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
 * Imported posts in their original Instagram order: the order the user corrected by hand when
 * there is one (SPECS §4 fallback), with posts imported after the correction on top (newest
 * first); otherwise newest first by publish time.
 */
function importedInOriginalOrder(imported: Post[], corrected: string[] | null): Post[] {
  const byDate = [...imported].sort((a, b) => byTimeDesc(instagramTime(a), instagramTime(b)));
  if (!corrected) return byDate;
  const listed = new Set(corrected);
  return [...byDate.filter((p) => !listed.has(p.id)), ...inManualOrder(byDate.filter((p) => listed.has(p.id)), corrected)];
}

/** Imported posts shown in the grid, in their current original order (for the correction screen). */
export function importedGridOrder(posts: Post[], variant: GridVariant): Post[] {
  const archived = new Set(variant.archivedPostIds);
  const imported = posts.filter((p) => isOnInstagram(p) && p.isSharedToFeed !== false && !archived.has(p.id));
  return importedInOriginalOrder(imported, variant.originalImportedOrder);
}

/**
 * Saves the user's one-time correction of the imported order (SPECS §4 fallback: the API order
 * differs from the real profile). `arranged` lists the visible imported posts in the real
 * Instagram order; imported posts not shown (archived, Reels not in the feed) keep their place
 * after them. Pins, archive and planned posts are untouched.
 */
export function correctImportedOrder(posts: Post[], variant: GridVariant, arranged: string[]): GridVariant {
  const imported = posts.filter(isOnInstagram);
  const ids = new Set(imported.map((p) => p.id));
  const head = arranged.filter((id) => ids.has(id));
  const seen = new Set(head);
  const tail = importedInOriginalOrder(imported, variant.originalImportedOrder)
    .map((p) => p.id)
    .filter((id) => !seen.has(id));
  return { ...variant, originalImportedOrder: [...head, ...tail] };
}

/** Back to the API order (newest first), dropping the manual correction. */
export function resetImportedOrder(variant: GridVariant): GridVariant {
  return { ...variant, originalImportedOrder: null };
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
      (isOnInstagram(p) ? p.isSharedToFeed !== false : isVisiblePlanned(p)),
  );

  const byId = new Map(visible.map((p) => [p.id, p]));
  const pinned = variant.pinnedPostIds
    .slice(0, MAX_PINNED)
    .map((id) => byId.get(id))
    .filter((p): p is Post => p !== undefined);
  const pinnedIds = new Set(pinned.map((p) => p.id));
  const rest = visible.filter((p) => !pinnedIds.has(p.id));

  const unscheduled = inManualOrder(
    rest.filter((p) => p.origin === 'planned' && !p.scheduledAt && !isOnInstagram(p)),
    variant.unscheduledOrder,
  );
  const scheduled = rest
    .filter((p) => p.origin === 'planned' && p.scheduledAt && !isOnInstagram(p))
    .sort(scheduledNewestFirst);
  const importedPosts = rest.filter(isOnInstagram);
  const imported = importedInOriginalOrder(importedPosts, variant.originalImportedOrder);

  const derived = [...unscheduled, ...scheduled, ...imported];
  return [...pinned, ...applySimulatedOrder(derived, variant.simulatedOrder ?? null)];
}

/**
 * Applies a simulated order: posts it lists take the positions those posts have in the derived
 * order, in the simulated sequence. Posts it does not list (new ones) keep their derived place.
 */
function applySimulatedOrder(derived: Post[], simulated: string[] | null): Post[] {
  if (!simulated || simulated.length === 0) return derived;
  const rank = new Map(simulated.map((id, i) => [id, i]));
  const listed = derived.filter((p) => rank.has(p.id)).sort((a, b) => rank.get(a.id)! - rank.get(b.id)!);
  let next = 0;
  return derived.map((p) => (rank.has(p.id) ? listed[next++]! : p));
}

/** True when the preview shows an order that publishing alone cannot produce (SPECS §4). */
export function isSimulated(variant: GridVariant): boolean {
  return (variant.simulatedOrder?.length ?? 0) > 0;
}

export interface ScheduleSlot {
  at: string;
  timezone: string;
}

export interface ReorderPlan {
  /** Manual order of undated planned posts after the change. */
  unscheduledOrder: string[];
  /** Simulated order, or null when the result is the normal derived order. */
  simulatedOrder: string[] | null;
  /** Date swaps: each scheduled post that gets another post's date slot (SPECS §4). */
  scheduleChanges: { postId: string; from: ScheduleSlot; to: ScheduleSlot }[];
  /** An undated post was dropped among dated ones (or the reverse) and was kept in its group. */
  keptDateGroups: boolean;
  /** Final grid order below the pins, as it will be shown. */
  order: string[];
}

/**
 * Turns the order the user arranged in Reorder mode (posts below the pins) into stored changes
 * (SPECS §4):
 * - Planned posts keep their group: undated posts stay above dated ones, dates are never
 *   assigned or removed. Within each group the new relative order is used.
 * - Scheduled posts swap date slots: the slots are reassigned newest-first in the new order,
 *   so the visual order still follows the dates.
 * - Imported posts may be moved anywhere; if the result differs from the derived order it is
 *   stored as a simulated order.
 */
export function planReorder(posts: Post[], variant: GridVariant, arranged: string[]): ReorderPlan {
  const byId = new Map(posts.map((p) => [p.id, p]));
  const pinned = new Set(variant.pinnedPostIds);
  const ids = arranged.filter((id) => byId.has(id) && !pinned.has(id));
  const isPlanned = (id: string) => !isOnInstagram(byId.get(id)!);
  const isDated = (id: string) => !!byId.get(id)!.scheduledAt;

  const plannedArranged = ids.filter(isPlanned);
  const plannedNormalized = [...plannedArranged.filter((id) => !isDated(id)), ...plannedArranged.filter(isDated)];
  let k = 0;
  const order = ids.map((id) => (isPlanned(id) ? plannedNormalized[k++]! : id));
  const keptDateGroups = order.some((id, i) => id !== ids[i]);

  const scheduledIds = plannedNormalized.filter(isDated);
  const slots = scheduledIds
    .map((id) => ({ at: byId.get(id)!.scheduledAt!, timezone: byId.get(id)!.timezone ?? 'UTC' }))
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const scheduleChanges = scheduledIds.flatMap((postId, i) => {
    const post = byId.get(postId)!;
    const to = slots[i]!;
    if (to.at === post.scheduledAt && to.timezone === (post.timezone ?? 'UTC')) return [];
    return [{ postId, from: { at: post.scheduledAt!, timezone: post.timezone ?? 'UTC' }, to }];
  });

  const unscheduledOrder = [
    ...plannedNormalized.filter((id) => !isDated(id)),
    ...variant.unscheduledOrder.filter((id) => !plannedNormalized.includes(id)),
  ];

  // Derived order after the swaps, without any simulation.
  const swapped = posts.map((p) => {
    const change = scheduleChanges.find((c) => c.postId === p.id);
    return change ? { ...p, scheduledAt: change.to.at, timezone: change.to.timezone } : p;
  });
  const derived = orderProfileGrid(swapped, { ...variant, unscheduledOrder, simulatedOrder: null })
    .map((p) => p.id)
    .filter((id) => !pinned.has(id));
  const visible = new Set(order);
  const same = derived.filter((id) => visible.has(id)).every((id, i) => id === order[i]);
  return { unscheduledOrder, simulatedOrder: same ? null : order, scheduleChanges, keptDateGroups, order };
}

export type PinResult = { ok: true; variant: GridVariant } | { ok: false; reason: 'max' };

/** Virtual pin/unpin (SPECS §4): max 3; a new pin goes first, as on Instagram. */
export function togglePin(variant: GridVariant, postId: string): PinResult {
  if (variant.pinnedPostIds.includes(postId)) {
    return { ok: true, variant: { ...variant, pinnedPostIds: variant.pinnedPostIds.filter((id) => id !== postId) } };
  }
  if (variant.pinnedPostIds.length >= MAX_PINNED) return { ok: false, reason: 'max' };
  return { ok: true, variant: { ...variant, pinnedPostIds: [postId, ...variant.pinnedPostIds] } };
}

/** Virtual archive/restore (SPECS §4). Archiving also removes the virtual pin. */
export function setArchived(variant: GridVariant, postId: string, archived: boolean): GridVariant {
  const without = variant.archivedPostIds.filter((id) => id !== postId);
  return {
    ...variant,
    archivedPostIds: archived ? [postId, ...without] : without,
    pinnedPostIds: archived ? variant.pinnedPostIds.filter((id) => id !== postId) : variant.pinnedPostIds,
  };
}

/** "Restore original order" (SPECS §4): drops the simulation; planned content is untouched. */
export function restoreOriginalOrder(variant: GridVariant): GridVariant {
  return { ...variant, simulatedOrder: null };
}

/** Reels tab: every Reel, including those not shared to feed, newest first. */
export function orderReelsTab(posts: Post[], variant: GridVariant): Post[] {
  const archived = new Set(variant.archivedPostIds);
  return posts
    .filter(
      (p) =>
        p.kind === 'reel' &&
        !archived.has(p.id) &&
        (isOnInstagram(p) || isVisiblePlanned(p)),
    )
    .sort((a, b) => {
      // Planned reels come first, same as in the grid.
      if (isOnInstagram(a) !== isOnInstagram(b)) return isOnInstagram(a) ? 1 : -1;
      return byTimeDesc(a.publishedAt ?? a.scheduledAt, b.publishedAt ?? b.scheduledAt);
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
