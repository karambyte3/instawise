/**
 * Backend location. Set EXPO_PUBLIC_API_URL at build time (e.g. https://api.<domain>);
 * the default fits `docker compose up` in server/. Dev fixture login (SPECS OQ-21) is shown
 * only when EXPO_PUBLIC_DEV_LOGIN=true; the server refuses it in production anyway.
 */
export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000').replace(/\/$/, '');
export const DEV_LOGIN = process.env.EXPO_PUBLIC_DEV_LOGIN === 'true';

/** Starts the Meta login for Instagram on the API host; it redirects back to the app (SPECS §8). */
export const INSTAGRAM_LOGIN_URL = `${API_URL}/auth/instagram/start`;
