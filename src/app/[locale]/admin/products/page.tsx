import { db } from "@/lib/db";
import { products, categories } from "@/lib/db/schema";
import { desc } from "drizzle-orm";
import { ProductsClient } from "./products-client";
import { auth } from "@/lib/auth";
import { hasAdminPermission } from "@/lib/admin-permissions";
import { redirect } from "next/navigation";

export default async function AdminProductsPage() {
  const session = await auth();
  if (!hasAdminPermission(session, "products.read")) {
    redirect("/admin");
  }

  const canManageProducts = hasAdminPermission(session, "products.write");
  const canDeleteProducts = hasAdminPermission(session, "products.delete");
  const canWriteStock = hasAdminPermission(session, "stock.write");

  const [allProducts, allCategories] = await Promise.all([
    db.query.products.findMany({
      columns: {
        id: true,
        name: true,
        nameMn: true,
        price: true,
        costPrice: true,
        active: true,
        isOnline: true,
        inventoryType: true,
        images: true,
        createdAt: true,
      },
      with: {
        category: {
          columns: {
            nameMn: true,
          },
        },
        variants: {
          columns: {
            id: true,
            size: true,
            color: true,
            colorMn: true,
            stock: true,
            onlineStock: true,
            offlineStock: true,
            totalWeightGrams: true,
          },
        },
      },
      orderBy: [desc(products.createdAt)],
    }),
    db.select({ id: categories.id, nameMn: categories.nameMn }).from(categories).orderBy(categories.nameMn),
  ]);

  const serializedProducts = allProducts.map((p) => {
    const colorOptions = Array.from(
      new Set(
        (p.variants || [])
          .map((v) => v.colorMn || v.color)
          .filter((c): c is string => Boolean(c && c.trim()))
      )
    );

    return {
    id: p.id,
    name: p.name,
    nameMn: p.nameMn,
    price: p.price,
    costPrice: p.costPrice,
    active: Boolean(p.active),
    isOnline: Boolean(p.isOnline),
    inventoryType: p.inventoryType,
    hasColorCategory: colorOptions.length > 0,
    colorOptions,
    images: p.images,
    createdAt: p.createdAt ? p.createdAt.toISOString() : new Date(0).toISOString(),
    category: p.category ? { nameMn: p.category.nameMn } : null,
    variants: (p.variants || []).map((v) => ({
      id: v.id,
      size: v.size ?? undefined,
      color: v.color ?? undefined,
      colorMn: v.colorMn ?? undefined,
      stock: v.stock ?? undefined,
      onlineStock: v.onlineStock ?? undefined,
      offlineStock: v.offlineStock ?? undefined,
      totalWeightGrams: v.totalWeightGrams ?? undefined,
    })),
  };
  });

  return (
    <ProductsClient
      products={serializedProducts}
      categories={allCategories}
      canManageProducts={canManageProducts}
      canDeleteProducts={canDeleteProducts}
      canWriteStock={canWriteStock}
    />
  );
}
