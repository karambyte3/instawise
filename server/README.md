# Backend (NestJS)

Modular monolith for the feed planner (SPECS v0.4 §10): REST API and worker from one codebase.
PostgreSQL (Prisma) is the authoritative store; Redis/BullMQ is queue infrastructure.

## Modules

| Module | Phase 1 state |
|---|---|
| Health | `GET /health` (database + Redis), `GET /health/live` |
| Auth | Cookie sessions (HttpOnly, SameSite=Lax, hashed in DB), CSRF header on mutations, logout, dev fixture login |
| Users | `GET /me` |
| Profiles | `GET /profile` (one profile per user) |
| Planner | `GET /posts`, `GET /posts/:id`, `PATCH /posts/:id` (text fields, revision check) |
| Instagram | Meta Unified login (OAuth with a login configuration), encrypted tokens, expiry, import (Phase 2) |
| Publishing, Notifications | Empty shells (Phase 4) |

Every user-owned query is scoped by the session's user ID; another user's record returns 404.
Instagram tokens are stored with AES-256-GCM (`src/crypto/token-cipher.ts`), keys from the environment.

## Local development

```
cp .env.example .env          # then put a real 32-byte base64 key in TOKEN_ENCRYPTION_KEYS
docker compose up -d --build  # postgres, redis, migrations, api (port 3000), worker
```

Swagger UI: http://localhost:3000/docs (not served in production).

Dev login (only with `DEV_LOGIN_ENABLED=true`, refused in production):

```
curl -c cookies -X POST localhost:3000/auth/dev-login -H 'content-type: application/json' -d '{"fixture":"alice"}'
```

Each fixture name is a separate demo user with its own profile and posts. Mutating requests must send the
returned `csrfToken` in the `x-csrf-token` header.

Without Docker: run PostgreSQL 16 and Redis 7 locally, then `npm ci`, `npx prisma generate`,
`npx prisma migrate deploy`, `npm run dev`.

## Checks

- `npm test` — unit tests plus API integration tests (need `DATABASE_URL` and `REDIS_URL` with migrations applied)
- `npm run typecheck`, `npm run build`
- Schema change: edit `prisma/schema.prisma`, then `npx prisma migrate dev --name <change>`; never edit an applied migration
