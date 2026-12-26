-- "Coba gratis": the Google account a trial token was made for. Kept when the
-- account is unlinked, so one account gets one trial.
ALTER TABLE "access_tokens" ADD COLUMN "trialGoogleSub" VARCHAR(255);

-- CreateIndex
CREATE UNIQUE INDEX "access_tokens_trialGoogleSub_key" ON "access_tokens"("trialGoogleSub");
