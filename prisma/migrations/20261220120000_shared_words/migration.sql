-- Words an admin adds from Bacaan for every learner of a level.
CREATE TABLE "shared_words" (
    "id" TEXT NOT NULL,
    "level" "Level" NOT NULL,
    "type" VARCHAR(4) NOT NULL,
    "en" VARCHAR(60) NOT NULL,
    "pron" VARCHAR(80) NOT NULL DEFAULT '',
    "meaningId" VARCHAR(200) NOT NULL,
    "example" VARCHAR(400) NOT NULL DEFAULT '',
    "v2" VARCHAR(60) NOT NULL DEFAULT '',
    "v3" VARCHAR(60) NOT NULL DEFAULT '',
    "source" VARCHAR(200) NOT NULL DEFAULT '',
    "createdBy" VARCHAR(100) NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shared_words_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "shared_words_level_en_meaningId_key" ON "shared_words"("level", "en", "meaningId");
CREATE INDEX "shared_words_level_idx" ON "shared_words"("level");
