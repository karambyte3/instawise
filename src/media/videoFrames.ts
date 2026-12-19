import * as VideoThumbnails from 'expo-video-thumbnails';

/** A still frame of a video as a local image URI (native). Web: videoFrames.web.ts. */
export async function captureFrame(videoUri: string, timeMs: number, quality = 0.92): Promise<{ uri: string; width: number; height: number }> {
  return VideoThumbnails.getThumbnailAsync(videoUri, { time: timeMs, quality });
}
