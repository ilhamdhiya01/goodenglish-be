-- "Ngobrol Live" talks are now counted per day, 2 by default. The column keeps
-- its old name (see @map in schema.prisma), so the server that is still running
-- during the release keeps working.
ALTER TABLE "access_tokens" ALTER COLUMN "ngobrolWeeklyLimit" SET DEFAULT 2;

-- The old numbers were per week. No cap, 0, and 1 (a free trial) stay as they are.
UPDATE "access_tokens" SET "ngobrolWeeklyLimit" = 2 WHERE "ngobrolWeeklyLimit" > 2;
