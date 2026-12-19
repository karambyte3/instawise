-- CreateEnum
CREATE TYPE "UserState" AS ENUM ('active', 'deletion_requested', 'deleted');

-- CreateEnum
CREATE TYPE "ConnectionState" AS ENUM ('connected', 'needs_reconnect', 'disconnected');

-- CreateEnum
CREATE TYPE "PostOrigin" AS ENUM ('planned', 'imported');

-- CreateEnum
CREATE TYPE "PostStatus" AS ENUM ('draft', 'scheduled', 'publishing', 'published', 'failed', 'removed');

-- CreateEnum
CREATE TYPE "PostKind" AS ENUM ('photo', 'carousel', 'reel');

-- CreateEnum
CREATE TYPE "MatchState" AS ENUM ('none', 'pending', 'confirmed');

-- CreateEnum
CREATE TYPE "MediaKind" AS ENUM ('image', 'video');

-- CreateEnum
CREATE TYPE "MediaRole" AS ENUM ('source', 'derivative', 'imported_cache');

-- CreateEnum
CREATE TYPE "UploadState" AS ENUM ('pending', 'uploaded', 'verified', 'failed');

-- CreateEnum
CREATE TYPE "PublishAttemptState" AS ENUM ('queued', 'creating_container', 'processing', 'publishing', 'succeeded', 'failed', 'needs_manual_resolution');

-- CreateEnum
CREATE TYPE "OutboxState" AS ENUM ('pending', 'dispatched', 'failed');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "state" "UserState" NOT NULL DEFAULT 'active',
    "devFixtureKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sessions" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "csrfToken" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "instagram_connections" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "remoteAccountId" TEXT NOT NULL,
    "encryptedToken" TEXT NOT NULL,
    "tokenExpiresAt" TIMESTAMP(3),
    "scopes" TEXT[],
    "state" "ConnectionState" NOT NULL DEFAULT 'connected',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "instagram_connections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "profiles" (
    "id" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "remoteAccountId" TEXT,
    "metadata" JSONB NOT NULL,
    "fieldSources" JSONB NOT NULL DEFAULT '{}',
    "syncState" TEXT NOT NULL DEFAULT 'never',
    "lastSyncedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "media_assets" (
    "id" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "kind" "MediaKind" NOT NULL,
    "role" "MediaRole" NOT NULL DEFAULT 'source',
    "sourceId" UUID,
    "objectKey" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "durationSec" DOUBLE PRECISION,
    "sizeBytes" BIGINT,
    "checksum" TEXT,
    "uploadState" "UploadState" NOT NULL DEFAULT 'pending',
    "remoteUrl" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "media_assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "posts" (
    "id" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "profileId" UUID NOT NULL,
    "origin" "PostOrigin" NOT NULL,
    "status" "PostStatus" NOT NULL DEFAULT 'draft',
    "kind" "PostKind" NOT NULL,
    "mediaIds" UUID[],
    "coverAssetId" UUID,
    "coverFrameMs" INTEGER,
    "caption" TEXT,
    "hashtags" TEXT[],
    "location" TEXT,
    "scheduledAt" TIMESTAMP(3),
    "timezone" TEXT,
    "publishedAt" TIMESTAMP(3),
    "remoteId" TEXT,
    "isSharedToFeed" BOOLEAN,
    "feedCrop" JSONB,
    "gridCrop" JSONB,
    "matchState" "MatchState" NOT NULL DEFAULT 'none',
    "revision" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "posts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "grid_variants" (
    "id" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "profileId" UUID NOT NULL,
    "pinnedPostIds" UUID[],
    "archivedPostIds" UUID[],
    "unscheduledOrder" UUID[],
    "originalImportedOrder" UUID[],
    "hasCorrectedOrder" BOOLEAN NOT NULL DEFAULT false,
    "simulatedOrder" JSONB,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "grid_variants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "highlights" (
    "id" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "profileId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "coverAssetId" UUID,
    "sortOrder" INTEGER NOT NULL,

    CONSTRAINT "highlights_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "publish_attempts" (
    "id" UUID NOT NULL,
    "postId" UUID NOT NULL,
    "postRevision" INTEGER NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "state" "PublishAttemptState" NOT NULL DEFAULT 'queued',
    "containerIds" TEXT[],
    "remoteMediaId" TEXT,
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "nextRetryAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "publish_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "event" TEXT NOT NULL,
    "postId" UUID,
    "payload" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readAt" TIMESTAMP(3),

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "push_subscriptions" (
    "id" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "endpoint" TEXT NOT NULL,
    "keys" JSONB NOT NULL,
    "userAgent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "push_subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "outbox_events" (
    "id" UUID NOT NULL,
    "topic" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "state" "OutboxState" NOT NULL DEFAULT 'pending',
    "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dispatchedAt" TIMESTAMP(3),

    CONSTRAINT "outbox_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_devFixtureKey_key" ON "users"("devFixtureKey");

-- CreateIndex
CREATE UNIQUE INDEX "sessions_tokenHash_key" ON "sessions"("tokenHash");

-- CreateIndex
CREATE INDEX "sessions_userId_idx" ON "sessions"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "instagram_connections_remoteAccountId_key" ON "instagram_connections"("remoteAccountId");

-- CreateIndex
CREATE INDEX "instagram_connections_userId_idx" ON "instagram_connections"("userId");

-- CreateIndex
CREATE INDEX "profiles_ownerId_idx" ON "profiles"("ownerId");

-- CreateIndex
CREATE UNIQUE INDEX "profiles_ownerId_remoteAccountId_key" ON "profiles"("ownerId", "remoteAccountId");

-- CreateIndex
CREATE UNIQUE INDEX "media_assets_objectKey_key" ON "media_assets"("objectKey");

-- CreateIndex
CREATE INDEX "media_assets_ownerId_idx" ON "media_assets"("ownerId");

-- CreateIndex
CREATE INDEX "posts_ownerId_status_idx" ON "posts"("ownerId", "status");

-- CreateIndex
CREATE INDEX "posts_status_scheduledAt_idx" ON "posts"("status", "scheduledAt");

-- CreateIndex
CREATE UNIQUE INDEX "posts_profileId_remoteId_key" ON "posts"("profileId", "remoteId");

-- CreateIndex
CREATE UNIQUE INDEX "grid_variants_profileId_key" ON "grid_variants"("profileId");

-- CreateIndex
CREATE INDEX "grid_variants_ownerId_idx" ON "grid_variants"("ownerId");

-- CreateIndex
CREATE INDEX "highlights_ownerId_idx" ON "highlights"("ownerId");

-- CreateIndex
CREATE UNIQUE INDEX "publish_attempts_idempotencyKey_key" ON "publish_attempts"("idempotencyKey");

-- CreateIndex
CREATE INDEX "publish_attempts_postId_idx" ON "publish_attempts"("postId");

-- CreateIndex
CREATE INDEX "notifications_ownerId_createdAt_idx" ON "notifications"("ownerId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "push_subscriptions_endpoint_key" ON "push_subscriptions"("endpoint");

-- CreateIndex
CREATE INDEX "push_subscriptions_ownerId_idx" ON "push_subscriptions"("ownerId");

-- CreateIndex
CREATE INDEX "outbox_events_state_availableAt_idx" ON "outbox_events"("state", "availableAt");

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "instagram_connections" ADD CONSTRAINT "instagram_connections_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "profiles" ADD CONSTRAINT "profiles_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "media_assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "posts" ADD CONSTRAINT "posts_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "posts" ADD CONSTRAINT "posts_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "grid_variants" ADD CONSTRAINT "grid_variants_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "highlights" ADD CONSTRAINT "highlights_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "publish_attempts" ADD CONSTRAINT "publish_attempts_postId_fkey" FOREIGN KEY ("postId") REFERENCES "posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "push_subscriptions" ADD CONSTRAINT "push_subscriptions_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
