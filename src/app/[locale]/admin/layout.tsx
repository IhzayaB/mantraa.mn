import { auth } from "@/lib/auth";
import { redirect } from "next/navigation";
import { Link } from "@/i18n/routing";
import { ArrowLeft } from "lucide-react";
import { AdminNavClient } from "./admin-nav-client";
import { canAccessAdminPanel, hasAdminPermission } from "@/lib/admin-permissions";
import { db } from "@/lib/db";
import { productVariants, products } from "@/lib/db/schema";
import { sql, eq } from "drizzle-orm";
import { LOW_STOCK_THRESHOLD } from "@/lib/inventory";

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await auth();

  if (!canAccessAdminPanel(session)) {
    redirect("/login");
  }

  // Quick count for the low-stock badge on the Нөөц nav item
  let lowStockBadge = 0;
  if (hasAdminPermission(session, "stock.read")) {
    try {
      const [row] = await db
        .select({ cnt: sql<number>`COUNT(*)::int` })
        .from(productVariants)
        .innerJoin(products, eq(productVariants.productId, products.id))
        .where(
          sql`${products.active} = true AND (${productVariants.onlineStock} + ${productVariants.offlineStock}) <= ${LOW_STOCK_THRESHOLD}`
        );
      lowStockBadge = Number(row?.cnt ?? 0);
    } catch {
      // Non-fatal — badge just won't show
    }
  }

  const allNavItems = [
    { href: "/admin", label: "Хяналт", icon: "LayoutDashboard" as const, exact: true, permission: "dashboard.read" as const },
    { href: "/admin/products", label: "Бараа", icon: "Package" as const, permission: "products.read" as const },
    { href: "/admin/orders", label: "Захиалга", icon: "ShoppingCart" as const, permission: "orders.read" as const },
    { href: "/admin/categories", label: "Ангилал", icon: "Tags" as const, permission: "categories.read" as const },
    { href: "/admin/coupons", label: "Купон", icon: "Ticket" as const, permission: "coupons.read" as const },
    { href: "/admin/stock", label: "Нөөц", icon: "ClipboardList" as const, permission: "stock.read" as const, badge: lowStockBadge },
    { href: "/admin/inventory", label: "Агуулах", icon: "BarChart3" as const, permission: "inventory.read" as const },
    { href: "/admin/customers", label: "Хэрэглэгч", icon: "Users" as const, permission: "customers.read" as const },
    { href: "/admin/activity", label: "Бүртгэл", icon: "Activity" as const, permission: "activity.read" as const },
    { href: "/admin/settings", label: "Тохиргоо", icon: "Settings" as const, permission: "settings.read" as const },
  ];

  const navItems = allNavItems
    .filter((item) => hasAdminPermission(session, item.permission))
    .map((item) => ({
      href: item.href,
      label: item.label,
      icon: item.icon,
      exact: item.exact,
      badge: item.badge,
    }));

  const isProduction = process.env.NEXT_PUBLIC_SITE_URL?.includes("mantraa.mn");

  return (
    <div className="min-h-[60vh]">
      {!isProduction && (
        <div className="bg-yellow-500 text-yellow-950 text-center text-xs font-bold py-1 px-2">
          ⚠️ ХӨГЖҮҮЛЭЛТИЙН ОРЧИН — Энэ бол production биш!
        </div>
      )}
      <div className="border-b bg-secondary/80 backdrop-blur-sm sticky top-0 z-40">
        <div className="container mx-auto px-3 sm:px-4 py-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 sm:gap-3 shrink-0">
              <Link
                href="/"
                className="text-muted-foreground hover:text-foreground transition-colors"
                title="Нүүр хуудас"
              >
                <ArrowLeft className="h-4 w-4" />
              </Link>
              <h2 className="font-bold text-sm">Админ</h2>
            </div>
            <AdminNavClient items={navItems} />
          </div>
        </div>
      </div>
      <div className="container mx-auto px-3 sm:px-4 py-4 sm:py-6">
        {children}
      </div>
    </div>
  );
}
