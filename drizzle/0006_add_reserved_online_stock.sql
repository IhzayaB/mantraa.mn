ALTER TABLE "product_variants"
ADD COLUMN IF NOT EXISTS "reserved_online_stock" integer DEFAULT 0 NOT NULL;--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "product_variants_reserved_online_stock_idx"
ON "product_variants" USING btree ("reserved_online_stock");--> statement-breakpoint
