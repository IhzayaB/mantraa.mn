import { db } from "@/lib/db";
import { categories } from "@/lib/db/schema";
import { desc } from "drizzle-orm";
import NewProductForm from "./new-product-form";

export default async function NewProductPage() {
  const allCategories = await db.query.categories.findMany({
    columns: { id: true, name: true, nameMn: true },
    orderBy: [desc(categories.priority)],
  });

  return <NewProductForm initialCategories={allCategories} />;
}
