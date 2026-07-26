import { db } from "@/lib/db";
import { products, categories } from "@/lib/db/schema";
import { eq, desc, and, isNull } from "drizzle-orm";
import { notFound } from "next/navigation";
import EditProductForm from "./edit-product-form";

interface PageProps {
  params: Promise<{ id: string; locale: string }>;
}

export default async function EditProductPage({ params }: PageProps) {
  const { id } = await params;

  const [initialProduct, allCategories] = await Promise.all([
    db.query.products.findFirst({
      where: and(eq(products.id, id), isNull(products.deletedAt)),
      with: { variants: true },
    }),
    db.query.categories.findMany({
      columns: { id: true, name: true, nameMn: true },
      orderBy: [desc(categories.priority)],
    }),
  ]);

  if (!initialProduct) notFound();

  return (
    <EditProductForm
      productId={id}
      initialProduct={initialProduct}
      initialCategories={allCategories}
    />
  );
}
