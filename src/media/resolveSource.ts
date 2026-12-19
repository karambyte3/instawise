import type { AssetRef, AssetSource, MediaAsset } from '@/domain/types';
import { bundledImages } from '@/mock/assets';

/** Turns a media reference into something <Image> / <VideoView> can render. */
export function resolveRef(ref: AssetRef | undefined): AssetSource | undefined {
  if (!ref) return undefined;
  if (ref.startsWith('bundle:')) return bundledImages[ref.slice('bundle:'.length)];
  return ref;
}

/** Still image of an asset: the image itself, or a video's poster frame. */
export function stillSource(asset: MediaAsset | undefined): AssetSource | undefined {
  if (!asset) return undefined;
  return resolveRef(asset.kind === 'video' ? (asset.posterRef ?? asset.ref) : asset.ref);
}

/**
 * expo-image source. URIs are wrapped as { uri }; bundled assets are passed through unchanged
 * (a number on native, an asset object on web).
 */
export function imageSource(source: AssetSource | undefined) {
  if (source === undefined) return undefined;
  return typeof source === 'string' ? { uri: source } : source;
}
