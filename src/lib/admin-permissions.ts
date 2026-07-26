type SessionLike = {
  user?: unknown;
} | null;

function getRoleFromUser(user: unknown): string {
  if (!user || typeof user !== "object") return "";
  if (!("role" in user)) return "";

  const role = (user as { role?: unknown }).role;
  return typeof role === "string" ? role.trim() : "";
}

export type AdminPermission =
  | "dashboard.read"
  | "products.read"
  | "products.write"
  | "products.delete"
  | "stock.read"
  | "stock.write"
  | "inventory.read"
  | "inventory.write"
  | "orders.read"
  | "orders.write"
  | "categories.read"
  | "categories.write"
  | "coupons.read"
  | "coupons.write"
  | "customers.read"
  | "activity.read"
  | "settings.read"
  | "settings.write";

const ROLE_PERMISSIONS: Record<string, AdminPermission[]> = {
  admin: [
    "dashboard.read",
    "products.read",
    "products.write",
    "products.delete",
    "stock.read",
    "stock.write",
    "inventory.read",
    "inventory.write",
    "orders.read",
    "orders.write",
    "categories.read",
    "categories.write",
    "coupons.read",
    "coupons.write",
    "customers.read",
    "activity.read",
    "settings.read",
    "settings.write",
  ],
  admin_catalog: [
    "dashboard.read",
    "products.read",
    "products.write",
    "categories.read",
    "categories.write",
    "coupons.read",
    "coupons.write",
  ],
  admin_inventory: [
    "dashboard.read",
    "products.read",
    "stock.read",
    "stock.write",
    "inventory.read",
    "inventory.write",
  ],
  admin_support: [
    "dashboard.read",
    "orders.read",
    "orders.write",
    "customers.read",
    "activity.read",
  ],
  admin_viewer: [
    "dashboard.read",
    "products.read",
    "stock.read",
    "inventory.read",
    "orders.read",
    "categories.read",
    "coupons.read",
    "customers.read",
    "activity.read",
    "settings.read",
  ],
};

export function getRoleFromSession(session: SessionLike): string {
  return getRoleFromUser(session?.user);
}

export function isAdminRole(role: string): boolean {
  if (!role) return false;
  return role === "admin" || role.startsWith("admin_");
}

export function canAccessAdminPanel(session: SessionLike): boolean {
  return isAdminRole(getRoleFromSession(session));
}

export function hasAdminPermission(
  session: SessionLike,
  permission: AdminPermission
): boolean {
  const role = getRoleFromSession(session);
  if (!isAdminRole(role)) return false;

  const allowed = ROLE_PERMISSIONS[role];
  if (!allowed) {
    // Unknown admin role defaults to read-only dashboard only.
    return permission === "dashboard.read";
  }

  return allowed.includes(permission);
}
