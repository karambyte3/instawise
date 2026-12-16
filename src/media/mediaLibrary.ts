import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import * as VideoThumbnails from 'expo-video-thumbnails';
import { Platform } from 'react-native';

import limits from '@/config/instagramLimits.json';
import type { MediaAsset } from '@/domain/types';
import { newId } from '@/lib/id';

import { isAppOwnedRef, MEDIA_DIR, mediaFileUri } from './resolveSource';

/**
 * App-owned media storage (SPECS §5, §10). Picked files are copied into the app's document
 * directory, because picker URIs are temporary. Device originals are never modified.
 */

const isWeb = Platform.OS === 'web';
const JPEG_QUALITY = 0.92;

function mediaDir(): Directory {
  const dir = new Directory(Paths.document, MEDIA_DIR);
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

function extensionOf(asset: ImagePicker.ImagePickerAsset): string {
  const fromName = asset.fileName?.split('.').pop();
  const fromUri = asset.uri.split('?')[0]?.split('.').pop();
  const ext = (fromName ?? fromUri ?? '').toLowerCase();
  if (ext && ext.length <= 5) return ext;
  return asset.type === 'video' ? 'mp4' : 'jpg';
}

function isHeic(asset: ImagePicker.ImagePickerAsset): boolean {
  const mime = asset.mimeType?.toLowerCase() ?? '';
  return mime.includes('heic') || mime.includes('heif') || ['heic', 'heif'].includes(extensionOf(asset));
}

function mimeFor(asset: ImagePicker.ImagePickerAsset, ext: string): string | undefined {
  if (asset.mimeType) return asset.mimeType.toLowerCase();
  const byExt: Record<string, string> = {
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', heic: 'image/heic', heif: 'image/heif',
    mp4: 'video/mp4', mov: 'video/quicktime', m4v: 'video/mp4',
  };
  return byExt[ext];
}

/** Moves a temporary file (in the cache) into the media folder, or copies anything else. */
async function adoptFile(uri: string, name: string): Promise<{ ref: string; size: number }> {
  const source = new File(uri);
  const target = new File(mediaDir(), name);
  if (uri.startsWith(Paths.cache.uri)) {
    // Picker and manipulator results live in the cache: move them to avoid a duplicate copy.
    await source.move(target);
  } else {
    await source.copy(target);
  }
  return { ref: `${MEDIA_DIR}/${name}`, size: target.size };
}

/**
 * Opens the system photo picker. On iOS 14+ and Android 13+ the system picker needs no
 * full-library permission, so "limited photo access" works (only the chosen items are shared).
 * Live Photos are returned as still images (SPECS §5).
 */
export async function pickFromDevice(options: {
  multiple: boolean;
  selectionLimit?: number;
  mediaTypes?: ImagePicker.MediaType[];
}): Promise<ImagePicker.ImagePickerAsset[]> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: options.mediaTypes ?? ['images', 'videos'],
    allowsMultipleSelection: options.multiple,
    selectionLimit: options.selectionLimit ?? 0,
    orderedSelection: true,
    quality: 1,
    exif: false,
    preferredAssetRepresentationMode:
      ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Current,
    videoExportPreset: ImagePicker.VideoExportPreset.Passthrough,
  });
  return result.canceled ? [] : result.assets;
}

/** Storage warning for large videos (SPECS §5), or null when there is enough space. */
export function storageWarning(bytes: number | undefined): string | null {
  if (isWeb || !bytes) return null;
  const free = Paths.availableDiskSpace;
  if (free - bytes < limits.lowStorageMarginBytes) {
    return `Low storage: this video needs ${formatBytes(bytes)} and only ${formatBytes(free)} is free.`;
  }
  return null;
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1e3))} KB`;
}

async function posterFor(uri: string, id: string, timeMs = 0) {
  const thumb = await VideoThumbnails.getThumbnailAsync(uri, { time: timeMs, quality: 0.9 });
  const { ref } = await adoptFile(thumb.uri, `${id}-poster-${timeMs}.jpg`);
  return { ref, width: thumb.width, height: thumb.height };
}

/** Copies one picked item into app storage. HEIC is converted to JPEG (SPECS §5, OQ-7). */
export async function importPickedAsset(picked: ImagePicker.ImagePickerAsset): Promise<MediaAsset> {
  const id = newId('m');
  const kind: MediaAsset['kind'] = picked.type === 'video' ? 'video' : 'image';
  const ext = extensionOf(picked);
  const createdAt = new Date().toISOString();
  const durationSec = picked.duration != null ? picked.duration / 1000 : undefined;

  if (isWeb) {
    // Web preview only: no app-owned file system, keep the picker URI.
    return {
      id, kind, ref: picked.uri, width: picked.width, height: picked.height, durationSec,
      fileSizeBytes: picked.fileSize, mimeType: mimeFor(picked, ext), createdAt,
    };
  }

  if (kind === 'image' && isHeic(picked)) {
    const image = await ImageManipulator.manipulate(picked.uri).renderAsync();
    const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: JPEG_QUALITY });
    const { ref, size } = await adoptFile(saved.uri, `${id}.jpg`);
    return { id, kind, ref, width: saved.width, height: saved.height, fileSizeBytes: size, mimeType: 'image/jpeg', createdAt };
  }

  const { ref, size } = await adoptFile(picked.uri, `${id}.${ext}`);
  const asset: MediaAsset = {
    id, kind, ref, width: picked.width, height: picked.height, durationSec,
    fileSizeBytes: size, mimeType: mimeFor(picked, ext), createdAt,
  };
  if (kind === 'video') {
    try {
      const poster = await posterFor(mediaFileUri(ref), id, 0);
      asset.posterRef = poster.ref;
      // Some platforms report rotated video dimensions; the poster frame is authoritative.
      asset.width = poster.width;
      asset.height = poster.height;
    } catch {
      // Without a poster the grid shows a placeholder; the video itself still works.
    }
  }
  return asset;
}

/** Video frame as a cover image (SPECS §5, "choosing a video frame"). */
export async function frameAsCover(video: MediaAsset, timeMs: number): Promise<MediaAsset> {
  const id = newId('m');
  const sourceUri = isAppOwnedRef(video.ref) ? mediaFileUri(video.ref) : video.ref;
  const thumb = await VideoThumbnails.getThumbnailAsync(sourceUri, { time: timeMs, quality: 0.95 });
  const { ref, size } = await adoptFile(thumb.uri, `${id}.jpg`);
  return {
    id, kind: 'image', ref, width: thumb.width, height: thumb.height, fileSizeBytes: size,
    mimeType: 'image/jpeg', createdAt: new Date().toISOString(),
  };
}

/** Temporary preview frames for the cover picker (not stored). */
export async function previewFrames(video: MediaAsset, count: number): Promise<{ timeMs: number; uri: string }[]> {
  if (isWeb || !video.durationSec) return [];
  const sourceUri = isAppOwnedRef(video.ref) ? mediaFileUri(video.ref) : video.ref;
  const total = video.durationSec * 1000;
  const times = Array.from({ length: count }, (_, i) => Math.round((total * i) / count));
  const frames: { timeMs: number; uri: string }[] = [];
  for (const timeMs of times) {
    try {
      const t = await VideoThumbnails.getThumbnailAsync(sourceUri, { time: timeMs, quality: 0.5 });
      frames.push({ timeMs, uri: t.uri });
    } catch {
      // Skip frames that cannot be decoded.
    }
  }
  return frames;
}

/** Deletes the app-owned files of an asset (never device originals or bundled files). */
export function deleteAssetFiles(asset: MediaAsset): void {
  if (isWeb) return;
  for (const ref of [asset.ref, asset.posterRef]) {
    if (!ref || !isAppOwnedRef(ref)) continue;
    try {
      const f = new File(mediaFileUri(ref));
      if (f.exists) f.delete();
    } catch {
      // A missing file is not an error here.
    }
  }
}
