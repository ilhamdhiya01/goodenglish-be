-- Explanations of words saved from Bacaan (Gemini, shared by every learner).
CREATE TABLE "word_notes" (
    "id" TEXT NOT NULL,
    "lemma" VARCHAR(60) NOT NULL,
    "meaningId" VARCHAR(200) NOT NULL,
    "level" "Level" NOT NULL,
    "needsNote" BOOLEAN NOT NULL,
    "note" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "word_notes_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "word_notes_lemma_meaningId_level_key" ON "word_notes"("lemma", "meaningId", "level");
