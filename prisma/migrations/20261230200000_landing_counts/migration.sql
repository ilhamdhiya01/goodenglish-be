-- What visitors do on the landing page, as one total per WIB day.
CREATE TABLE "landing_counts" (
    "day" DATE NOT NULL,
    "event" VARCHAR(16) NOT NULL,
    "inApp" BOOLEAN NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "landing_counts_pkey" PRIMARY KEY ("day", "event", "inApp")
);
