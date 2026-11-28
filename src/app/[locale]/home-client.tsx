"use client";

import { useState, useMemo } from "react";
import { useTranslations } from "next-intl";
import { ProductCard } from "@/components/products/product-card";
import { ShoppingBag, Gem, Truck, MessageCircle } from "lucide-react";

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
    <div className="container mx-auto px-3 sm:px-4 premium-shell">
      <section className="relative text-center pt-10 sm:pt-16 pb-8 sm:pb-12">
        <p className="text-[10px] sm:text-[11px] uppercase tracking-[0.32em] text-[var(--gold-dark)] mb-3 sm:mb-4">
          {th("title")}
        </p>
        <h1 className="font-heading text-3xl sm:text-5xl lg:text-6xl font-medium text-foreground max-w-3xl mx-auto">
          {th("hero.title")}
        </h1>
        <p className="mt-4 sm:mt-5 text-sm sm:text-base text-muted-foreground max-w-xl mx-auto leading-relaxed">
          {th("hero.subtitle")}
        </p>
        <a
          href="#products"
          className="inline-flex items-center justify-center mt-6 sm:mt-8 h-11 px-7 rounded-full bg-[var(--charcoal)] text-white text-xs uppercase tracking-[0.2em] hover:bg-black transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          {th("hero.cta")}
        </a>
      </section>

      <div id="products" className="scroll-mt-20" />

      {/* Category tabs */}
      {categories.length > 0 && (
        <div className="flex snap-x-soft fade-x-end border-y border-[var(--border)]/80 mb-7 sm:mb-12 overflow-x-auto scrollbar-hide -mx-3 px-3 sm:-mx-4 sm:px-4 bg-white/55 backdrop-blur-[2px]">
          <button
            onClick={() => setSelectedCategory("all")}
            className={`px-3.5 sm:px-6 py-3.5 sm:py-4 text-[11px] sm:text-xs whitespace-nowrap relative shrink-0 transition-colors duration-200 tracking-[0.12em] sm:tracking-[0.22em] uppercase ${
              selectedCategory === "all"
                ? "text-foreground font-semibold after:absolute after:bottom-0 after:left-0 after:right-0 after:h-[1.5px] after:bg-[var(--gold)]"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {tc("all")}
          </button>
          {categories.map((cat) => (
            <button
              key={cat.id}
              onClick={() => setSelectedCategory(cat.id)}
              className={`px-3.5 sm:px-6 py-3.5 sm:py-4 text-[11px] sm:text-xs whitespace-nowrap relative shrink-0 transition-colors duration-200 tracking-[0.12em] sm:tracking-[0.22em] uppercase ${
                selectedCategory === cat.id
                  ? "text-foreground font-semibold after:absolute after:bottom-0 after:left-0 after:right-0 after:h-[1.5px] after:bg-[var(--gold)]"
                  : "text-muted-foreground hover:text-foreground"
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
          <p className="text-base sm:text-lg text-muted-foreground font-heading italic">
            {tc("noCategoryProducts")}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-3 gap-3 sm:gap-7 md:gap-10 pb-14 animate-fade-in-up">
          {filteredProducts.map((product, i) => (
            <ProductCard key={product.id} product={product} imagePriority={i < 4} />
          ))}
        </div>
      )}

      <section className="relative border-t border-[var(--border)]/80 py-10 sm:py-14">
        <h2 className="font-heading text-2xl sm:text-3xl text-center mb-8 sm:mb-10">
          {th("whyUs.title")}
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 sm:gap-8">
          {[
            { icon: Gem, title: th("whyUs.quality"), desc: th("whyUs.qualityDesc") },
            { icon: Truck, title: th("whyUs.delivery"), desc: th("whyUs.deliveryDesc") },
            { icon: MessageCircle, title: th("whyUs.support"), desc: th("whyUs.supportDesc") },
          ].map(({ icon: Icon, title, desc }) => (
            <div key={title} className="flex flex-col items-center text-center gap-2">
              <div className="h-11 w-11 rounded-full border border-[var(--gold)]/40 flex items-center justify-center text-[var(--gold-dark)]">
                <Icon className="h-5 w-5" />
              </div>
              <h3 className="text-sm font-semibold uppercase tracking-[0.14em]">{title}</h3>
              <p className="text-sm text-muted-foreground max-w-xs">{desc}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
