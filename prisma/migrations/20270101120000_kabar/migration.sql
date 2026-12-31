-- "Kirim pesan": messages from the admin, and who each one is for.
-- CreateTable
CREATE TABLE "kabar" (
    "id" TEXT NOT NULL,
    "title" VARCHAR(50) NOT NULL,
    "body" VARCHAR(150) NOT NULL,
    "target" VARCHAR(16) NOT NULL,
    "toLabel" VARCHAR(100),
    "pushSent" INTEGER NOT NULL DEFAULT 0,
    "pushFailed" INTEGER NOT NULL DEFAULT 0,
    "removedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "kabar_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "kabar_penerima" (
    "kabarId" TEXT NOT NULL,
    "accessTokenId" TEXT NOT NULL,
    "seenAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),

    CONSTRAINT "kabar_penerima_pkey" PRIMARY KEY ("kabarId","accessTokenId")
);

-- CreateIndex
CREATE INDEX "kabar_createdAt_idx" ON "kabar"("createdAt");

-- CreateIndex
CREATE INDEX "kabar_penerima_accessTokenId_idx" ON "kabar_penerima"("accessTokenId");

-- AddForeignKey
ALTER TABLE "kabar_penerima" ADD CONSTRAINT "kabar_penerima_kabarId_fkey" FOREIGN KEY ("kabarId") REFERENCES "kabar"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kabar_penerima" ADD CONSTRAINT "kabar_penerima_accessTokenId_fkey" FOREIGN KEY ("accessTokenId") REFERENCES "access_tokens"("id") ON DELETE CASCADE ON UPDATE CASCADE;

