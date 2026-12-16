/**
 * Upload limits enforced by the server (SPECS §5 media handling, §10 media storage).
 * Publishing limits (JPEG only, 4:5–1.91:1, carousel ≤ 10…) are checked at publish time
 * against src/config/instagramLimits.json in the app; these are storage/upload limits.
 */
export const UPLOAD_LIMITS = {
  image: { mimeTypes: ['image/jpeg', 'image/png'], maxBytes: 30 * 1024 ** 2 },
  video: { mimeTypes: ['video/mp4', 'video/quicktime'], maxBytes: 300 * 1024 ** 2, maxDurationSec: 15 * 60 },
  maxDimension: 12000,
  uploadUrlTtlSec: 15 * 60,
} as const;

export const EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
};

/** Checks the first bytes of an object against its declared type (never trust the client). */
export function sniffMatches(mimeType: string, head: Uint8Array): boolean {
  const at = (i: number, bytes: number[]) => bytes.every((b, j) => head[i + j] === b);
  switch (mimeType) {
    case 'image/jpeg':
      return at(0, [0xff, 0xd8, 0xff]);
    case 'image/png':
      return at(0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case 'video/mp4':
    case 'video/quicktime': {
      const box = String.fromCharCode(...head.slice(4, 8));
      return ['ftyp', 'moov', 'mdat', 'wide', 'free', 'skip'].includes(box);
    }
    default:
      return false;
  }
}
