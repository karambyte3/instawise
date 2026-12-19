import { API_URL } from '@/config/api';

/**
 * HTTP client for the backend (SPECS §10). The session lives in an HttpOnly cookie the app
 * cannot read; mutating requests echo the session's CSRF token in a header (SPECS §15).
 */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: unknown,
  ) {
    super(ApiError.describe(status, body));
  }

  static describe(status: number, body: unknown): string {
    const message = (body as { message?: unknown } | null)?.message;
    if (typeof message === 'string') return message;
    if (status === 0) return 'No connection to the server';
    return `Request failed (${status})`;
  }

  get isConflict() {
    return this.status === 409;
  }
}

let csrfToken: string | null = null;
let onUnauthorized: (() => void) | null = null;

export function setCsrfToken(token: string | null) {
  csrfToken = token;
}

/** Called when the server answers 401 (session expired or revoked). */
export function setUnauthorizedHandler(handler: (() => void) | null) {
  onUnauthorized = handler;
}

export async function api<T>(path: string, init: { method?: string; json?: unknown } = {}): Promise<T> {
  const method = init.method ?? 'GET';
  const headers: Record<string, string> = { accept: 'application/json' };
  if (init.json !== undefined) headers['content-type'] = 'application/json';
  if (method !== 'GET' && csrfToken) headers['x-csrf-token'] = csrfToken;

  let res: Response;
  try {
    res = await fetch(API_URL + path, {
      method,
      headers,
      credentials: 'include',
      body: init.json === undefined ? undefined : JSON.stringify(init.json),
    });
  } catch {
    throw new ApiError(0, null);
  }
  const text = await res.text();
  const body = text ? safeJson(text) : undefined;
  if (res.status === 401 && onUnauthorized) onUnauthorized();
  if (!res.ok) throw new ApiError(res.status, body);
  return body as T;
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return { message: text.slice(0, 200) };
  }
}

/** PUT a file to a presigned URL with progress (XHR: fetch has no upload progress). */
export function putFile(url: string, body: Blob, headers: Record<string, string>, onProgress?: (fraction: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new ApiError(xhr.status, { message: 'Upload failed' })));
    xhr.onerror = () => reject(new ApiError(0, { message: 'Upload interrupted' }));
    xhr.send(body);
  });
}
