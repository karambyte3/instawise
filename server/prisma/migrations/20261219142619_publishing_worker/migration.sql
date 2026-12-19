/*
  Warnings:

  - Added the required column `ownerId` to the `publish_attempts` table without a default value. This is not possible if the table is not empty.

*/
-- AlterTable
ALTER TABLE "posts" ADD COLUMN     "matchCandidateId" UUID,
ADD COLUMN     "overdueNotifiedAt" TIMESTAMP(3),
ADD COLUMN     "publishError" TEXT,
ADD COLUMN     "rejectedMatchIds" UUID[];

-- AlterTable
ALTER TABLE "publish_attempts" ADD COLUMN     "errorKind" TEXT,
ADD COLUMN     "leaseUntil" TIMESTAMP(3),
ADD COLUMN     "ownerId" UUID NOT NULL,
ADD COLUMN     "parentContainerId" TEXT,
ADD COLUMN     "pollCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "publishRequestedAt" TIMESTAMP(3),
ADD COLUMN     "waitStartedAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "publish_attempts_state_leaseUntil_idx" ON "publish_attempts"("state", "leaseUntil");
