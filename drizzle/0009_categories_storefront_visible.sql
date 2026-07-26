ALTER TABLE "categories"
ADD COLUMN IF NOT EXISTS "storefront_visible" boolean NOT NULL DEFAULT true;

UPDATE "categories"
SET "storefront_visible" = true
WHERE "storefront_visible" IS NULL;
