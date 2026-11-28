import { db } from "@/lib/db";
import { products, categories } from "@/lib/db/schema";
import { eq, desc } from "drizzle-orm";
import { ProductsClient } from "./products-client";
import type { Metadata } from "next";
import { unstable_cache } from "next/cache";

export const revalidate = 60;

const getProductsPageData = unstable_cache(
  async () => {
    const allProductsRaw = await db.query.products.findMany({
      where: eq(products.active, true),
      columns: {
        id: true,
        name: true,
        nameMn: true,
        slug: true,
        price: true,
        compareAtPrice: true,
        images: true,
        featured: true,
        materialMn: true,
        categoryId: true,
        createdAt: true,
      },
      with: {
        category: {
          columns: {
            id: true,
            name: true,
            nameMn: true,
            storefrontVisible: true,
          },
        },
        variants: {
          columns: {
            stock: true,
          },
        },
      },
      orderBy: [desc(products.createdAt)],
    });

    const allProducts = allProductsRaw.filter((p) => {
      if (!p.variants || p.variants.length === 0) return true;
      return p.variants.some((v) => v.stock > 0);
    });

    const allCategories = await db.query.categories.findMany({
      where: eq(categories.storefrontVisible, true),
      columns: {
        id: true,
        nameMn: true,
      },
      orderBy: [desc(categories.priority)],
    });

    const serializedProducts = allProducts.map((p) => ({
      id: p.id,
      name: p.name,
      nameMn: p.nameMn,
      slug: p.slug,
      price: p.price,
      compareAtPrice: p.compareAtPrice,
      images: p.images || [],
      featured: Boolean(p.featured),
      materialMn: p.materialMn,
      categoryId: p.categoryId,
      category: p.category && p.category.storefrontVisible
        ? {
            id: p.category.id,
            name: p.category.name,
            nameMn: p.category.nameMn,
          }
        : null,
    }));

    return { serializedProducts, allCategories };
  },
  ["products-page-data"],
  { revalidate: 60, tags: ["products", "categories"] }
);

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: "Бүтээгдэхүүн — Mantraa.mn",
    description: "Алт, мөнгө, гоёл чимэглэлийн онлайн дэлгүүр",
    openGraph: {
      title: "Бүтээгдэхүүн — Mantraa.mn",
      description: "Алт, мөнгө, гоёл чимэглэлийн онлайн дэлгүүр",
      siteName: "Mantraa.mn",
      locale: "mn_MN",
      type: "website",
    },
    twitter: {
      card: "summary_large_image",
      title: "Бүтээгдэхүүн — Mantraa.mn",
      description: "Алт, мөнгө, гоёл чимэглэлийн онлайн дэлгүүр",
    },
  };
}

export default async function ProductsPage({
  searchParams,
}: {
  searchParams?: Promise<{ q?: string; category?: string }>;
}) {
  const params = searchParams ? await searchParams : undefined;
  const initialQuery = params?.q?.trim() ?? "";
  const initialCategory = params?.category?.trim() ?? "all";

  const { serializedProducts, allCategories } = await getProductsPageData();

  return (
    <ProductsClient
      products={serializedProducts}
      categories={allCategories}
      initialQuery={initialQuery}
      initialCategory={initialCategory}
    />
  );
}
