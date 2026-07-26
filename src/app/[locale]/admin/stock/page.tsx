import { db } from "@/lib/db";
import { products } from "@/lib/db/schema";
import { isNull } from "drizzle-orm";
import StockClient from "./stock-client";

export default async function AdminStockPage() {
  const allProducts = await db.query.products.findMany({
    where: isNull(products.deletedAt),
    with: { category: true, variants: true },
    orderBy: (table, { desc }) => [desc(table.createdAt)],
  });

  const initialProducts = allProducts.filter((p) => p.variants?.length > 0);

  return <StockClient initialProducts={initialProducts} />;
}
