# InstaWise

Product specification (source of truth, v0.4):

@docs/SPECS.md

Current state and plan: `PROJECT_STATUS.md`, `docs/IMPLEMENTATION_PLAN.md`.

## Rules

- Follow the spec. Do not add deferred features or Non-goals without asking. Ask Stefan before any significant change that diverges from the spec.
- When a decision changes, update docs/SPECS.md: the relevant section, the open questions (§19) and the decision log (§17 / §19.3).
- Update `PROJECT_STATUS.md` after each phase: what changed, tests run, open issues.
- Keep existing working code; adapt incrementally. Do not rewrite working UI or upgrade dependencies without reason.
- Never commit secrets (Meta app secret, tokens, encryption keys, `.env` files). Do not publish to Instagram, deploy paid resources or invite testers without Stefan's explicit approval.
- Stefan is the only author: commit as `Stefan Kalenderov <stefankalenderov@gmail.com>`. No Co-Authored-By, session links or any AI attribution in commits, PRs or files.
- Keep brand-neutral identifiers (`com.kalenderov.feedplanner`, `feedplanner://`, neutral data names); the brand name lives only in `src/config/brand.json`.

## Commands (Expo app at the repository root)

- `npm test` — domain and mapper unit tests (Node built-in test runner, Node >= 22.6)
- `npm run typecheck`
- `npm run build:web` — PWA web build (writes the manifest from brand.json, then `expo export`)
- `npm run web` — dev server

## Commands (backend in `server/`)

- `cd server && docker compose up -d --build` — PostgreSQL, Redis, migrations, API, worker (needs `server/.env` from `.env.example`)
- `npm test` — unit + API integration tests (need `DATABASE_URL`, `REDIS_URL`, migrations applied)
- `npm run typecheck`, `npm run build`
- Schema change: `npx prisma migrate dev --name <change>`; never edit an applied migration
