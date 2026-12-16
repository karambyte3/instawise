# InstaWise

Personal Instagram feed planner (iOS + Android, Expo). Product spec: [docs/SPECS.md](docs/SPECS.md).

## Run

```bash
npm install
npm start          # scan the QR code with Expo Go
npm run web        # quick preview in the browser
```

## Checks

```bash
npm run typecheck
npm test           # grid ordering, crop math, timezones, post validation, DB mapping
```

## Layout

- `src/app/` – screens (Expo Router): profile, `post/[id]` (view), `post/edit` (create/edit)
- `src/components/` – UI components (`media/CropEditor` for pinch/pan crops, `post/PostView`)
- `src/domain/` – data model, grid ordering, crop math, timezones, post drafts (no React Native imports)
- `src/db/` – SQLite (`feedplanner.db`): schema/migrations, row mapping, repository
- `src/media/` – app-owned media copies (`<documents>/media/`), HEIC → JPEG, video frames
- `src/config/instagramLimits.json` – Instagram limits the app enforces (verify in PoC, SPECS OQ-10)
- `src/theme/` – design tokens (light/dark), fonts, text component
- `src/store/` – Zustand state, hydrated from SQLite; the demo profile is seeded on first start
- `src/config/brand.json` – the only place with the display name (SPECS §18)
- `assets/mock/` – generated placeholder photos for the manual-mode mock profile
- `assets/fonts/` – Instagram Sans files (local only, see the README there)

## Data and media

- Plans live in SQLite on the device and survive restarts; nothing is sent anywhere.
- Picked photos/videos are copied into the app's own folder; device originals are never changed.
  Crops (feed crop and 3:4 grid crop) are stored as numbers, the files stay untouched.
- The web preview (`npm run web`) also stores data (SQLite in the browser), but keeps picked
  files only as browser URIs. Use a phone for real tests of media storage.
