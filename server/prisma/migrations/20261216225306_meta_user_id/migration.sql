-- AlterTable
ALTER TABLE "instagram_connections" ADD COLUMN     "metaUserId" TEXT;

-- CreateIndex
CREATE INDEX "instagram_connections_metaUserId_idx" ON "instagram_connections"("metaUserId");
