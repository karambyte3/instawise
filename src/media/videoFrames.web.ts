/**
 * A still frame of a video as an object URL (browser). Draws the frame on a canvas; remote
 * videos need CORS (storage allows GET from the app origin) so the canvas is not tainted.
 */
export function captureFrame(videoUri: string, timeMs: number, quality = 0.92): Promise<{ uri: string; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.crossOrigin = 'anonymous';
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    const fail = () => reject(new Error('This video cannot be decoded in this browser'));
    const timer = setTimeout(fail, 20000);
    video.onerror = () => {
      clearTimeout(timer);
      fail();
    };
    video.onloadedmetadata = () => {
      const t = Math.min(timeMs / 1000, Math.max(0, video.duration - 0.05));
      // Seeking to 0 may not fire "seeked" in some browsers; nudge slightly.
      video.currentTime = t > 0 ? t : 0.001;
    };
    video.onseeked = () => {
      clearTimeout(timer);
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx || !canvas.width) return fail();
      ctx.drawImage(video, 0, 0);
      canvas.toBlob(
        (blob) => {
          video.removeAttribute('src');
          video.load();
          if (!blob) return fail();
          resolve({ uri: URL.createObjectURL(blob), width: canvas.width, height: canvas.height });
        },
        'image/jpeg',
        quality,
      );
    };
    video.src = videoUri;
  });
}
