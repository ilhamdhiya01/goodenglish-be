-- Profile photo of the linked Google account: the app's avatar.
ALTER TABLE "access_tokens" ADD COLUMN "googlePicture" VARCHAR(2048);
