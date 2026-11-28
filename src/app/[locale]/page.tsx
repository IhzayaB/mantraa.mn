import { db } from "@/lib/db";
import { products, categories } from "@/lib/db/schema";
import { eq, desc } from "drizzle-orm";
import { HomeClient } from "./home-client";
import type { Metadata } from "next";
import { unstable_cache } from "next/cache";
import { serializeJsonLd } from "@/lib/utils";

export const revalidate = 60;

const getHomePageData = unstable_cache(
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
            name: true,
            nameMn: true,
            priority: true,
            storefrontVisible: true,
          },
        },
        variants: {
          columns: {
            id: true,
            size: true,
            stock: true,
          },
        },
      },
      orderBy: [desc(products.featured), desc(products.createdAt)],
    });

    const allProducts = allProductsRaw
      .filter((p) => {
        if (!p.variants || p.variants.length === 0) return true;
        return p.variants.some((v) => v.stock > 0);
      })
      .sort((a, b) => {
        const priA = a.category?.priority ?? 0;
        const priB = b.category?.priority ?? 0;
        if (priB !== priA) return priB - priA;
        if (a.featured !== b.featured) return a.featured ? -1 : 1;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });

    const allCategories = await db.query.categories.findMany({
      where: eq(categories.storefrontVisible, true),
      columns: {
        id: true,
        name: true,
        nameMn: true,
        priority: true,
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
            name: p.category.name,
            nameMn: p.category.nameMn,
          }
        : null,
      variants: p.variants?.map((v) => ({
        id: v.id,
        size: v.size || undefined,
        stock: v.stock,
      })),
    }));

    return { serializedProducts, allCategories };
  },
  ["home-page-data"],
  { revalidate: 60, tags: ["products", "categories"] }
);

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: "Mantraa.mn — Алт, гоёл чимэглэл",
    description: "Монголын чанартай алт, гоёл чимэглэлийн онлайн дэлгүүр",
    openGraph: {
      title: "Mantraa.mn — Алт, гоёл чимэглэл",
      description: "Монголын чанартай алт, гоёл чимэглэлийн онлайн дэлгүүр",
      siteName: "Mantraa.mn",
      locale: "mn_MN",
      type: "website",
      url: process.env.NEXT_PUBLIC_SITE_URL || "https://mantraa.mn",
      images: [
        {
          url: "/api/og",
          width: 1200,
          height: 630,
          alt: "Mantraa.mn — Алт, гоёл чимэглэлийн онлайн дэлгүүр",
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: "Mantraa.mn — Алт, гоёл чимэглэл",
      description: "Монголын чанартай алт, гоёл чимэглэлийн онлайн дэлгүүр",
      images: ["/api/og"],
    },
  };
}

export default async function HomePage() {
  const { serializedProducts, allCategories } = await getHomePageData();

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "Mantraa.mn",
    url: process.env.NEXT_PUBLIC_SITE_URL || "https://mantraa.mn",
    description: "Монголын чанартай алт, гоёл чимэглэлийн онлайн дэлгүүр",
    publisher: {
      "@type": "Organization",
      name: "Mantraa.mn",
      logo: {
        "@type": "ImageObject",
        url: `${process.env.NEXT_PUBLIC_SITE_URL || "https://mantraa.mn"}/logo.jpg`,
      },
    },
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
      />
      <HomeClient
        products={serializedProducts}
        categories={allCategories}
      />
    </>
  );
}
