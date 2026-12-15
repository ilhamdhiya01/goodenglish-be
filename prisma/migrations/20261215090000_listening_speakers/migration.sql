-- Who speaks in a Menyimak item (name + gender); null on older items.
ALTER TABLE "listening_items" ADD COLUMN "speakers" JSONB;
