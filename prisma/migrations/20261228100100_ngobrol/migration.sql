-- AlterTable
ALTER TABLE "access_tokens" ADD COLUMN     "ngobrolWeeklyLimit" INTEGER DEFAULT 3;

-- The owner's own tokens have no cap, as with Tanya AI and Main peran.
UPDATE "access_tokens" SET "ngobrolWeeklyLimit" = NULL WHERE "role" = 'ADMIN';

-- CreateTable
CREATE TABLE "ngobrol_sessions" (
    "id" TEXT NOT NULL,
    "accessTokenId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "topic" VARCHAR(20) NOT NULL,
    "level" VARCHAR(10) NOT NULL,
    "usedSec" INTEGER NOT NULL DEFAULT 0,
    "connectedAt" TIMESTAMP(3),
    "connects" INTEGER NOT NULL DEFAULT 1,
    "pausedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ngobrol_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ngobrol_sessions_accessTokenId_day_idx" ON "ngobrol_sessions"("accessTokenId", "day");

-- AddForeignKey
ALTER TABLE "ngobrol_sessions" ADD CONSTRAINT "ngobrol_sessions_accessTokenId_fkey" FOREIGN KEY ("accessTokenId") REFERENCES "access_tokens"("id") ON DELETE CASCADE ON UPDATE CASCADE;
