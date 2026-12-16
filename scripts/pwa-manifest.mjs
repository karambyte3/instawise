// Writes public/manifest.webmanifest from src/config/brand.json, so the brand name stays in one
// place (SPECS §18). Runs before `expo export` and `expo start --web` (see package.json).
import { readFileSync, writeFileSync } from 'node:fs';

const brand = JSON.parse(readFileSync(new URL('../src/config/brand.json', import.meta.url), 'utf8'));

export function buildManifest(displayName) {
  return {
    name: displayName,
    short_name: displayName,
    description: 'Plan and schedule your Instagram feed.',
    id: '/',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#ffffff',
    theme_color: '#ffffff',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
      { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  writeFileSync(
    new URL('../public/manifest.webmanifest', import.meta.url),
    `${JSON.stringify(buildManifest(brand.displayName), null, 2)}\n`,
  );
}
