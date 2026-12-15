-- Tujuan belajar: Bacaan and Menyimak texts can be for one goal. Existing
-- rows stay NULL = for every goal. Daily content is made per level and goal.
ALTER TABLE "reading_texts" ADD COLUMN "goal" VARCHAR(20);
ALTER TABLE "listening_items" ADD COLUMN "goal" VARCHAR(20);

DROP INDEX "reading_texts_level_day_key";
CREATE UNIQUE INDEX "reading_texts_level_goal_day_key" ON "reading_texts"("level", "goal", "day");

DROP INDEX "listening_items_level_day_type_key";
CREATE UNIQUE INDEX "listening_items_level_goal_day_type_key" ON "listening_items"("level", "goal", "day", "type");
