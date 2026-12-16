import { defineConfig } from 'prisma/config';

// DATABASE_URL comes from the environment (docker compose, CI or a local .env loaded by the shell).
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: { url: process.env.DATABASE_URL ?? 'postgresql://invalid' },
});
