-- "Masuk dengan Google": the Google account linked to a token.
ALTER TABLE "access_tokens" ADD COLUMN "googleSub" VARCHAR(255),
ADD COLUMN "googleEmail" VARCHAR(320),
ADD COLUMN "googleLinkedAt" TIMESTAMP(3);

-- CreateIndex
CREATE UNIQUE INDEX "access_tokens_googleSub_key" ON "access_tokens"("googleSub");
