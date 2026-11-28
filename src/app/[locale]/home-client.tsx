"use client";

import { useState, useMemo } from "react";
import { useTranslations } from "next-intl";
import { ProductCard } from "@/components/products/product-card";
import { ShoppingBag } from "lucide-react";

interface Category {
  id: string;
  name: string;
  nameMn: string;
  priority?: number;
}

interface Product {
  id: string;
  name: string;
  nameMn: string;
  slug: string;
  price: string;
  compareAtPrice?: string | null;
  images: string[];
  featured?: boolean;
  materialMn?: string | null;
  categoryId?: string | null;
  category?: { name: string; nameMn: string } | null;
  variants?: Array<{ id: string; size?: string; stock: number }> | null;
}

interface HomeClientProps {
  products: Product[];
  categories: Category[];
}

export function HomeClient({ products, categories }: HomeClientProps) {
  const tc = useTranslations("common");
  const th = useTranslations("home");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");

  const filteredProducts = useMemo(() => {
    if (selectedCategory === "all") return products;
    return products.filter((p) => p.categoryId === selectedCategory);
  }, [products, selectedCategory]);

  return (
    <div className="container mx-auto px-3 sm:px-4 pt-4 sm:pt-6 premium-shell">
      <h1 className="sr-only">{th("title")}</h1>

      {/* Category tabs */}
      {categories.length > 0 && (
        <div className="flex gap-2 snap-x-soft fade-x-end mb-5 sm:mb-8 overflow-x-auto scrollbar-hide -mx-3 px-3 sm:-mx-4 sm:px-4 py-1">
          <button
            onClick={() => setSelectedCategory("all")}
            className={`h-9 px-4 rounded-full text-[13px] font-medium whitespace-nowrap shrink-0 transition-colors duration-200 ${
              selectedCategory === "all"
                ? "bg-[var(--charcoal)] text-white"
                : "bg-secondary text-foreground hover:bg-[var(--sand)]"
            }`}
          >
            {tc("all")}
          </button>
          {categories.map((cat) => (
            <button
              key={cat.id}
              onClick={() => setSelectedCategory(cat.id)}
              className={`h-9 px-4 rounded-full text-[13px] font-medium whitespace-nowrap shrink-0 transition-colors duration-200 ${
                selectedCategory === cat.id
                  ? "bg-[var(--charcoal)] text-white"
                  : "bg-secondary text-foreground hover:bg-[var(--sand)]"
              }`}
            >
              {cat.nameMn}
            </button>
          ))}
        </div>
      )}

      {/* Products grid */}
      {filteredProducts.length === 0 ? (
        <div className="text-center py-16 sm:py-20">
          <ShoppingBag className="h-12 w-12 sm:h-16 sm:w-16 text-muted-foreground/30 mx-auto mb-4" />
          <p className="text-base sm:text-lg text-muted-foreground">
            {tc("noCategoryProducts")}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-x-3 gap-y-6 sm:gap-x-5 sm:gap-y-8 pb-14 animate-fade-in-up">
          {filteredProducts.map((product, i) => (
            <ProductCard key={product.id} product={product} imagePriority={i < 4} />
          ))}
        </div>
      )}
    </div>
  );
}
