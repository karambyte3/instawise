import type { CropRect, FeedAspect, MediaAsset, Post } from './types';

/**
 * Non-destructive crop math (SPECS §3, §5). All rectangles are normalised (0..1) and relative to
 * a base region of the source image, so they work for any image size.
 */

export const GRID_ASPECT = 3 / 4;
export const MAX_ZOOM = 5;
export const FULL_RECT: CropRect = { x: 0, y: 0, w: 1, h: 1 };

export const FEED_ASPECT_RATIOS: Record<FeedAspect, number> = {
  '4:5': 4 / 5,
  '1:1': 1,
  '1.91:1': 1.91,
  '3:4': 3 / 4,
};

export interface Size {
  width: number;
  height: number;
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** Pixel size of a region of an image. */
export function regionSize(image: Size, region: CropRect = FULL_RECT): Size {
  return { width: image.width * region.w, height: image.height * region.h };
}

/** Largest centred rectangle with the given aspect (width / height) inside a base of `base` size. */
export function centeredCrop(base: Size, aspect: number): CropRect {
  const baseAspect = base.width / base.height;
  if (baseAspect > aspect) {
    const w = aspect / baseAspect;
    return { x: (1 - w) / 2, y: 0, w, h: 1 };
  }
  const h = baseAspect / aspect;
  return { x: 0, y: (1 - h) / 2, w: 1, h };
}

/** Keeps the rectangle inside the base (0..1) without changing its aspect. */
export function clampCrop(rect: CropRect): CropRect {
  const over = Math.max(rect.w, rect.h, 1);
  const w = rect.w / over;
  const h = rect.h / over;
  return { x: clamp(rect.x, 0, 1 - w), y: clamp(rect.y, 0, 1 - h), w, h };
}

/** Aspect of a normalised rect in pixels. */
export function rectAspect(base: Size, rect: CropRect): number {
  return (rect.w * base.width) / (rect.h * base.height);
}

/** Returns `rect` if it is valid for `aspect`, otherwise the centred default crop. */
export function ensureCrop(rect: CropRect | undefined, base: Size, aspect: number): CropRect {
  if (!rect) return centeredCrop(base, aspect);
  const valid =
    rect.w > 0 &&
    rect.h > 0 &&
    rect.w <= 1 + 1e-6 &&
    rect.h <= 1 + 1e-6 &&
    Math.abs(rectAspect(base, rect) / aspect - 1) < 0.01;
  return valid ? clampCrop(rect) : centeredCrop(base, aspect);
}

/** Moves the crop by a delta in base-normalised units. */
export function panCrop(rect: CropRect, dx: number, dy: number): CropRect {
  return clampCrop({ ...rect, x: rect.x + dx, y: rect.y + dy });
}

/**
 * Zooms by `factor` (>1 = zoom in) around an anchor point inside the crop (0..1, default centre).
 * Zoom is limited between the largest possible crop and MAX_ZOOM.
 */
export function zoomCrop(
  rect: CropRect,
  base: Size,
  aspect: number,
  factor: number,
  anchor: { x: number; y: number } = { x: 0.5, y: 0.5 },
): CropRect {
  const max = centeredCrop(base, aspect);
  const w = clamp(rect.w / factor, max.w / MAX_ZOOM, max.w);
  const h = (w / max.w) * max.h;
  const ax = rect.x + rect.w * anchor.x;
  const ay = rect.y + rect.h * anchor.y;
  return clampCrop({ x: ax - w * anchor.x, y: ay - h * anchor.y, w, h });
}

/** Current zoom level (1 = largest crop). */
export function zoomLevel(rect: CropRect, base: Size, aspect: number): number {
  return centeredCrop(base, aspect).w / rect.w;
}

/** Converts `inner` (relative to `outer`) into a rect relative to the outer's base. */
export function composeRect(outer: CropRect, inner: CropRect): CropRect {
  return {
    x: outer.x + inner.x * outer.w,
    y: outer.y + inner.y * outer.h,
    w: inner.w * outer.w,
    h: inner.h * outer.h,
  };
}

/** Position of the full source image inside a frame that shows `rect` of it. */
export function imageLayoutForCrop(rect: CropRect, frame: Size) {
  const width = frame.width / rect.w;
  const height = frame.height / rect.h;
  return { width, height, left: -rect.x * width, top: -rect.y * height };
}

/** Closest supported feed aspect for an image of the given size (default for new posts). */
export function closestFeedAspect(size: Size, allowed: FeedAspect[]): FeedAspect {
  const ratio = size.width / size.height;
  let best = allowed[0] ?? '4:5';
  for (const a of allowed) {
    if (Math.abs(Math.log(FEED_ASPECT_RATIOS[a] / ratio)) < Math.abs(Math.log(FEED_ASPECT_RATIOS[best] / ratio))) {
      best = a;
    }
  }
  return best;
}

const ALL_FEED_ASPECTS = Object.keys(FEED_ASPECT_RATIOS) as FeedAspect[];

/**
 * Feed aspect of a post. Posts without a feed crop (imported) use the supported aspect
 * closest to their first item.
 */
export function feedAspectFor(post: Post, first: Size | undefined): FeedAspect {
  if (post.feedCrop) return post.feedCrop.aspect;
  return first ? closestFeedAspect(first, ALL_FEED_ASPECTS) : '4:5';
}

/**
 * Feed crop of one media item, relative to the full source. Without a stored feed crop the
 * full image is used (grid thumbnails) unless `fallbackAspect` asks for a centred crop (feed view).
 */
export function feedRectFor(post: Post, asset: Size & { id: string }, fallbackAspect?: FeedAspect): CropRect {
  const crop = post.feedCrop;
  if (!crop) return fallbackAspect ? centeredCrop(asset, FEED_ASPECT_RATIOS[fallbackAspect]) : FULL_RECT;
  return ensureCrop(crop.rects[asset.id], asset, FEED_ASPECT_RATIOS[crop.aspect]);
}

/**
 * Grid thumbnail rectangle relative to the full thumbnail asset:
 * - photo / carousel: 3:4 crop inside the first slide's feed crop (default centre);
 * - Reel: 3:4 crop of the cover (default centre).
 */
export function gridThumbnailRect(post: Post, asset: Pick<MediaAsset, 'id' | 'width' | 'height'>): CropRect {
  const isCover = post.kind === 'reel';
  const feed = isCover ? FULL_RECT : feedRectFor(post, asset);
  const region = regionSize(asset, feed);
  const grid = ensureCrop(post.gridCrop, region, GRID_ASPECT);
  return composeRect(feed, grid);
}
