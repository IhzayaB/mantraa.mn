import { db, sqlRows } from "@/lib/db";
import { sql } from "drizzle-orm";
import CycleCountClient from "./cycle-count-client";

type VariantRow = {
  variant_id: string;
  product_id: string;
  product_name: string;
  size: string | null;
  color_mn: string | null;
  online_stock: number;
  reserved_online_stock: number;
  offline_stock: number;
  total_weight_grams: string | number;
  purity_value: number | null;
  purity_label: string | null;
};

export default async function InventoryCycleCountPage() {
  const result = await db.execute(sql`
    SELECT
      pv.id AS variant_id,
      pv.product_id,
      p.name_mn AS product_name,
      pv.size,
      pv.color_mn,
      pv.online_stock,
      pv.reserved_online_stock,
      pv.offline_stock,
      pv.total_weight_grams,
      pv.purity_value,
      pv.purity_label
    FROM product_variants pv
    JOIN products p ON p.id = pv.product_id
    WHERE p.active = true
    ORDER BY p.name_mn ASC, pv.size ASC NULLS LAST
    LIMIT 200
  `);

  return (
    <CycleCountClient
      initialVariants={sqlRows<VariantRow>(result)}
    />
  );
}
