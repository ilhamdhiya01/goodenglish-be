-- Page speed from learners' browsers (Core Web Vitals), kept 30 days.
CREATE TABLE "web_vitals" (
    "id" TEXT NOT NULL,
    "name" VARCHAR(8) NOT NULL,
    "value" DOUBLE PRECISION NOT NULL,
    "path" VARCHAR(60) NOT NULL,
    "memory" DOUBLE PRECISION,
    "cores" INTEGER,
    "net" VARCHAR(8),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "web_vitals_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "web_vitals_createdAt_idx" ON "web_vitals"("createdAt");
