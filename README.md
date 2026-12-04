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
npm test           # grid ordering rules (SPECS §4)
```

## Layout

- `src/app/` – screens (Expo Router)
- `src/components/` – UI components
- `src/domain/` – data model and grid ordering (no React Native imports)
- `src/theme/` – design tokens (light/dark), fonts, text component
- `src/store/` – Zustand state (mock data until SQLite in step 3)
- `src/config/brand.json` – the only place with the display name (SPECS §18)
- `assets/mock/` – generated placeholder photos for the manual-mode mock profile
- `assets/fonts/` – Instagram Sans files (local only, see the README there)
