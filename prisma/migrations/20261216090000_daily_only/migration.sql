-- Bacaan and Menyimak are daily content only: drop the weekly items and
-- texts (no day) and keep any from coming back. Back up both tables first.
DELETE FROM "listening_items" WHERE "day" IS NULL;
DELETE FROM "reading_texts" WHERE "day" IS NULL;
ALTER TABLE "listening_items" ALTER COLUMN "day" SET NOT NULL;
ALTER TABLE "reading_texts" ALTER COLUMN "day" SET NOT NULL;
