-- AlterTable
ALTER TABLE "ngobrol_sessions" ADD COLUMN     "transcript" JSONB,
ADD COLUMN     "turns" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "notes" JSONB,
ADD COLUMN     "removed" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
ADD COLUMN     "mistakesTaken" BOOLEAN NOT NULL DEFAULT false;
