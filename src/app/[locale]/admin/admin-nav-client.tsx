"use client";

import { Link } from "@/i18n/routing";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  Package,
  ShoppingCart,
  Tags,
  Ticket,
  Warehouse,
  BarChart3,
  ClipboardList,
  Users,
  Settings,
  Activity,
} from "lucide-react";

const iconMap = {
  LayoutDashboard,
  Package,
  ShoppingCart,
  Tags,
  Ticket,
  Warehouse,
  BarChart3,
  ClipboardList,
  Users,
  Settings,
  Activity,
} as const;

interface NavItem {
  href: string;
  label: string;
  icon: keyof typeof iconMap;
  exact?: boolean;
  badge?: number;
}

export function AdminNavClient({ items }: { items: NavItem[] }) {
  const pathname = usePathname();

  // Strip locale prefix if present
  const cleanPath = pathname.replace(/^\/mn/, "") || "/";

  return (
    <nav className="flex gap-0.5 overflow-x-auto scrollbar-hide -mr-3 pr-3 sm:mr-0 sm:pr-0">
      {items.map((item) => {
        const Icon = iconMap[item.icon];
        const isActive = item.exact
          ? cleanPath === item.href
          : cleanPath.startsWith(item.href);

        return (
          <Link
            key={item.href}
            href={item.href}
            className={`relative flex items-center gap-1 px-2 py-1.5 rounded-md text-[11px] sm:text-xs font-medium whitespace-nowrap transition-colors ${
              isActive
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground hover:bg-secondary"
            }`}
          >
            <Icon className="h-3.5 w-3.5 shrink-0" />
            <span>{item.label}</span>
            {item.badge != null && item.badge > 0 && (
              <span
                className={`ml-0.5 inline-flex items-center justify-center rounded-full text-[9px] font-bold px-1 min-w-[14px] h-[14px] ${
                  isActive
                    ? "bg-white/30 text-white"
                    : "bg-rose-500 text-white"
                }`}
              >
                {item.badge > 99 ? "99+" : item.badge}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
