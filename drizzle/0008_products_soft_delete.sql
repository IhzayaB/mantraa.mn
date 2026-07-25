ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "deleted_at" timestamp;

CREATE INDEX IF NOT EXISTS "products_deleted_at_idx" ON "products" ("deleted_at");
