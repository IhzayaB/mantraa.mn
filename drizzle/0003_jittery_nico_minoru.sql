CREATE TYPE "public"."inventory_movement_type" AS ENUM('stock_in', 'stock_out', 'adjustment', 'order', 'return');--> statement-breakpoint
CREATE TABLE "inventory_movements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"product_id" uuid NOT NULL,
	"variant_id" uuid NOT NULL,
	"order_id" uuid,
	"movement_type" "inventory_movement_type" NOT NULL,
	"quantity_delta" integer DEFAULT 0 NOT NULL,
	"weight_delta_grams" numeric(12, 3) DEFAULT '0' NOT NULL,
	"channel" varchar(20) DEFAULT 'manual' NOT NULL,
	"note" text,
	"created_by" uuid,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "product_variants" ADD COLUMN "online_stock" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "product_variants" ADD COLUMN "offline_stock" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "product_variants" ADD COLUMN "total_weight_grams" numeric(12, 3) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "product_variants" ADD COLUMN "purity_value" integer;--> statement-breakpoint
ALTER TABLE "product_variants" ADD COLUMN "purity_label" varchar(30);--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "is_online" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "inventory_type" varchar(30) DEFAULT 'jewelry' NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "track_by_weight" boolean DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE "product_variants" SET "online_stock" = "stock" WHERE "online_stock" = 0;--> statement-breakpoint
UPDATE "products"
SET "inventory_type" = CASE
	WHEN "material" ILIKE 'gold%' THEN 'gold'
	WHEN "material" ILIKE '%coral%' THEN 'coral'
	ELSE 'jewelry'
END
WHERE "inventory_type" = 'jewelry';--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_variant_id_product_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."product_variants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "inventory_movements_product_id_idx" ON "inventory_movements" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "inventory_movements_variant_id_idx" ON "inventory_movements" USING btree ("variant_id");--> statement-breakpoint
CREATE INDEX "inventory_movements_order_id_idx" ON "inventory_movements" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "inventory_movements_type_idx" ON "inventory_movements" USING btree ("movement_type");--> statement-breakpoint
CREATE INDEX "inventory_movements_created_at_idx" ON "inventory_movements" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "product_variants_online_stock_idx" ON "product_variants" USING btree ("online_stock");--> statement-breakpoint
CREATE INDEX "product_variants_offline_stock_idx" ON "product_variants" USING btree ("offline_stock");--> statement-breakpoint
CREATE INDEX "product_variants_purity_value_idx" ON "product_variants" USING btree ("purity_value");--> statement-breakpoint
CREATE INDEX "products_is_online_idx" ON "products" USING btree ("is_online");--> statement-breakpoint
CREATE INDEX "products_inventory_type_idx" ON "products" USING btree ("inventory_type");