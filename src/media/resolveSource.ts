import { Paths } from 'expo-file-system';
import { Platform } from 'react-native';

import type { AssetRef, AssetSource, MediaAsset } from '@/domain/types';
import { bundledImages } from '@/mock/assets';

export const MEDIA_DIR = 'media';

/** Absolute file URI of an app-owned media file (`media/<file>`). */
export function mediaFileUri(ref: AssetRef): string {
  const base = Paths.document.uri;
  return `${base.endsWith('/') ? base : `${base}/`}${ref}`;
}

export function isAppOwnedRef(ref: AssetRef): boolean {
  return ref.startsWith(`${MEDIA_DIR}/`);
}

/** Turns a stored media reference into something <Image> / <VideoView> can render. */
export function resolveRef(ref: AssetRef | undefined): AssetSource | undefined {
  if (!ref) return undefined;
  if (ref.startsWith('bundle:')) return bundledImages[ref.slice('bundle:'.length)];
  if (isAppOwnedRef(ref) && Platform.OS !== 'web') return mediaFileUri(ref);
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
