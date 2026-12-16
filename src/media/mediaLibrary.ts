import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

import { putFile } from '@/api/client';
import { plannerApi } from '@/api/planner';
import type { MediaAsset } from '@/domain/types';

import { captureFrame } from './videoFrames';

/**
 * Media pipeline (SPECS §5, §10): pick → convert where needed (HEIC/other images → JPEG) →
 * presigned upload to private storage → server verification. Device originals are never
 * modified; the server keeps the uploaded working copy.
 */

const JPEG_QUALITY = 0.92;
const UPLOAD_IMAGE_TYPES = ['image/jpeg', 'image/png'];
const UPLOAD_VIDEO_TYPES = ['video/mp4', 'video/quicktime'];

export type ProgressHandler = (fraction: number) => void;

function extensionOf(asset: ImagePicker.ImagePickerAsset): string {
  const fromName = asset.fileName?.split('.').pop();
  const fromUri = asset.uri.startsWith('data:') ? undefined : asset.uri.split('?')[0]?.split('.').pop();
  return (fromName ?? fromUri ?? '').toLowerCase();
}

function mimeOf(asset: ImagePicker.ImagePickerAsset): string {
  if (asset.mimeType) return asset.mimeType.toLowerCase();
  const dataMime = /^data:([^;,]+)/.exec(asset.uri)?.[1];
  if (dataMime) return dataMime.toLowerCase();
  const byExt: Record<string, string> = {
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', heic: 'image/heic', heif: 'image/heif', webp: 'image/webp',
    mp4: 'video/mp4', mov: 'video/quicktime', m4v: 'video/mp4',
  };
  return byExt[extensionOf(asset)] ?? (asset.type === 'video' ? 'video/mp4' : 'image/jpeg');
}

/**
 * Opens the system photo picker (browser file picker on the web). On iOS 14+ and Android 13+
 * the system picker needs no full-library permission. Live Photos come back as stills (SPECS §5).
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
    preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Current,
    videoExportPreset: ImagePicker.VideoExportPreset.Passthrough,
  });
  return result.canceled ? [] : result.assets;
}

/** Informational note for large videos (the server enforces the quota). */
export function storageWarning(_bytes: number | undefined): string | null {
  return null;
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1e3))} KB`;
}

async function blobOf(uri: string): Promise<Blob> {
  const res = await fetch(uri);
  if (!res.ok && res.status !== 0) throw new Error('Could not read the selected file');
  return res.blob();
}

/** Re-encodes an image as high-quality JPEG (HEIC per OQ-7, and formats storage does not accept). */
async function toJpeg(uri: string): Promise<{ uri: string; width: number; height: number }> {
  const image = await ImageManipulator.manipulate(uri).renderAsync();
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: JPEG_QUALITY });
  return { uri: saved.uri, width: saved.width, height: saved.height };
}

async function uploadBlob(
  blob: Blob,
  meta: { kind: 'image' | 'video'; mimeType: string; width: number; height: number; durationSec?: number; posterFor?: string },
  onProgress?: ProgressHandler,
  beforeComplete?: (assetId: string) => Promise<void>,
): Promise<MediaAsset> {
  const reservation = await plannerApi.createUpload({ ...meta, sizeBytes: blob.size });
  await putFile(reservation.uploadUrl, blob, reservation.uploadHeaders, onProgress);
  if (beforeComplete) await beforeComplete(reservation.assetId);
  return plannerApi.completeUpload(reservation.assetId);
}

/** Uploads one picked item. Videos get a poster frame for grid thumbnails and crops. */
export async function importPickedAsset(picked: ImagePicker.ImagePickerAsset, onProgress?: ProgressHandler): Promise<MediaAsset> {
  const mime = mimeOf(picked);
  if (picked.type === 'video' || mime.startsWith('video/')) {
    if (!UPLOAD_VIDEO_TYPES.includes(mime)) throw new Error(`Unsupported video format (${mime}). Use MP4 or MOV.`);
    const blob = await blobOf(picked.uri);
    const durationSec = picked.duration != null ? picked.duration / 1000 : undefined;
    return uploadBlob(
      blob,
      { kind: 'video', mimeType: mime, width: picked.width, height: picked.height, durationSec },
      onProgress,
      async (videoId) => {
        try {
          const frame = await captureFrame(picked.uri, 0);
          await uploadBlob(await blobOf(frame.uri), { kind: 'image', mimeType: 'image/jpeg', width: frame.width, height: frame.height, posterFor: videoId });
        } catch {
          // Without a poster the grid shows a placeholder; the video itself still works.
        }
      },
    );
  }

  let source = { uri: picked.uri, width: picked.width, height: picked.height, mime };
  if (!UPLOAD_IMAGE_TYPES.includes(mime)) {
    try {
      const jpeg = await toJpeg(picked.uri);
      source = { ...jpeg, mime: 'image/jpeg' };
    } catch {
      throw new Error(
        mime.includes('hei')
          ? 'This browser cannot read HEIC photos. Use Safari, or export the photo as JPEG.'
          : `Unsupported image format (${mime}).`,
      );
    }
  }
  const blob = await blobOf(source.uri);
  return uploadBlob(blob, { kind: 'image', mimeType: source.mime, width: source.width, height: source.height }, onProgress);
}

/** Video frame as a cover image (SPECS §5, "choosing a video frame"). */
export async function frameAsCover(video: MediaAsset, timeMs: number): Promise<MediaAsset> {
  const frame = await captureFrame(video.ref, timeMs, 0.95);
  return uploadBlob(await blobOf(frame.uri), { kind: 'image', mimeType: 'image/jpeg', width: frame.width, height: frame.height });
}

/** Temporary preview frames for the cover picker (not stored). */
export async function previewFrames(video: MediaAsset, count: number): Promise<{ timeMs: number; uri: string }[]> {
  if (!video.durationSec) return [];
  const total = video.durationSec * 1000;
  const frames: { timeMs: number; uri: string }[] = [];
  for (let i = 0; i < count; i++) {
    const timeMs = Math.round((total * i) / count);
    try {
      const f = await captureFrame(video.ref, timeMs, 0.5);
      frames.push({ timeMs, uri: f.uri });
    } catch {
      // Skip frames that cannot be decoded.
    }
  }
  return frames;
}

/** Deletes uploaded media that ended up unused (cancelled editor session). Best effort. */
export async function deleteUnusedMedia(assets: MediaAsset[]): Promise<void> {
  await Promise.all(assets.map((a) => plannerApi.deleteMedia(a.id).catch(() => undefined)));
}
