"use client";

import { useTranslations } from "next-intl";
import { Link } from "@/i18n/routing";
import {
  ShoppingBag,
  Settings,
  Search,
  User,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useCartStore } from "@/store/cart";
import { useEffect, useState, useRef, lazy, Suspense } from "react";
import { useSession } from "next-auth/react";
import Image from "next/image";
import { canAccessAdminPanel } from "@/lib/admin-permissions";

const CartSheet = lazy(() => import("@/components/cart/cart-sheet").then(m => ({ default: m.CartSheet })));
const SearchOverlay = lazy(() => import("@/components/search-overlay").then(m => ({ default: m.SearchOverlay })));

export function Header() {
  const t = useTranslations("common");
  const [searchOpen, setSearchOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [badgeBounce, setBadgeBounce] = useState(false);
  const totalItems = useCartStore((s) => s.getTotalItems());
  const prevItems = useRef(0);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMounted(true);
  }, []);

  // Bounce animation when cart items change
  useEffect(() => {
    if (mounted && totalItems > prevItems.current) {
      setBadgeBounce(true);
      const timer = setTimeout(() => setBadgeBounce(false), 400);
      return () => clearTimeout(timer);
    }
    prevItems.current = totalItems;
  }, [totalItems, mounted]);

  const { data: session } = useSession();
  const isAdmin = canAccessAdminPanel(session ?? null);

  return (
    <header className="sticky top-0 z-50 w-full border-b border-[var(--border)]/70 bg-[linear-gradient(180deg,rgba(250,247,242,0.98),rgba(250,247,242,0.92))] backdrop-blur supports-[backdrop-filter]:bg-[var(--ivory)]/70 safe-top">
      <div className="container mx-auto flex h-16 sm:h-[4.25rem] items-center justify-between px-3 sm:px-4">
        {/* Logo */}
        <Link href="/" className="flex items-center gap-2 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70">
          <Image
            src="/logo-black.png"
            alt="Mantraa.mn"
            width={172}
            height={32}
            className="h-8 w-auto sm:hidden"
            priority
          />
          <Image
            src="/logo-black.png"
            alt="Mantraa.mn"
            width={236}
            height={44}
            className="hidden sm:block h-11 w-auto"
            priority
          />
        </Link>

        {/* Right side actions */}
        <div className="flex items-center gap-0.5 sm:gap-1.5">
          {/* Search */}
          <Button variant="ghost" size="icon" className="touch-target h-11 w-11 sm:h-10 sm:w-10 rounded-full" aria-label={t("search")} onClick={() => setSearchOpen(true)}>
            <Search className="h-5 w-5" />
          </Button>

          {/* User account / Admin */}
          {isAdmin ? (
            <Button variant="ghost" size="icon" className="touch-target h-11 w-11 sm:h-10 sm:w-10 rounded-full" aria-label={t("admin")} render={<Link href="/admin" />}>
              <Settings className="h-5 w-5" />
            </Button>
          ) : session ? (
            <Button variant="ghost" size="icon" className="touch-target h-11 w-11 sm:h-10 sm:w-10 rounded-full" aria-label={t("account")} render={<Link href="/account/orders" />}>
              <User className="h-5 w-5" />
            </Button>
          ) : null}

          {/* Cart */}
          <Suspense fallback={
            <Button variant="ghost" size="icon" className="touch-target relative h-11 w-11 sm:h-10 sm:w-10 rounded-full" aria-label={t("cart")}>
              <ShoppingBag className="h-5 w-5" />
            </Button>
          }>
            <CartSheet>
              <Button variant="ghost" size="icon" className="touch-target relative h-11 w-11 sm:h-10 sm:w-10 rounded-full" aria-label={mounted && totalItems > 0 ? `${t("cart")} (${totalItems})` : t("cart")}>
                <ShoppingBag className="h-5 w-5" />
                {mounted && totalItems > 0 && (
                  <Badge className={`absolute -top-1 -right-1 h-5 min-w-5 rounded-full px-1 py-0 flex items-center justify-center text-[10px] ${badgeBounce ? "cart-badge-bounce" : ""}`}>
                    {totalItems}
                  </Badge>
                )}
              </Button>
            </CartSheet>
          </Suspense>
        </div>
      </div>
      <Suspense fallback={null}>
        <SearchOverlay open={searchOpen} onOpenChange={setSearchOpen} />
      </Suspense>
    </header>
  );
}
