import { db } from "@/lib/db";
import { categories } from "@/lib/db/schema";
import { desc } from "drizzle-orm";
import CategoriesClient from "./categories-client";

export default async function AdminCategoriesPage() {
  const initialCategories = await db.query.categories.findMany({
    orderBy: [desc(categories.priority)],
  });

  return <CategoriesClient initialCategories={initialCategories} />;
}
