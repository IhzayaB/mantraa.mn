import { db, sqlRows } from "@/lib/db";
import { sql } from "drizzle-orm";
import { LOW_STOCK_THRESHOLD } from "@/lib/inventory";
import { Link } from "@/i18n/routing";
import { auth } from "@/lib/auth";
import { hasAdminPermission } from "@/lib/admin-permissions";
import { redirect } from "next/navigation";
import { FilterPresetsClient } from "./filter-presets-client";
import { RefreshButton } from "./refresh-button";

export const dynamic = "force-dynamic";

type SearchParams = Record<string, string | string[] | undefined>;

function formatInt(value: unknown): string {
  const n = typeof value === "number" ? value : Number(value ?? 0);
  return new Intl.NumberFormat("mn-MN", { maximumFractionDigits: 0 }).format(
    Number.isFinite(n) ? n : 0
  );
}

function formatGrams(value: unknown): string {
  const n = typeof value === "number" ? value : Number(value ?? 0);
  return `${new Intl.NumberFormat("mn-MN", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 3,
  }).format(Number.isFinite(n) ? n : 0)} гр`;
}

function formatDate(value: unknown): string {
  const date = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(date.getTime())) return "-";
  return new Intl.DateTimeFormat("mn-MN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function formatMoney(value: unknown): string {
  const n = typeof value === "number" ? value : Number(value ?? 0);
  return `${new Intl.NumberFormat("mn-MN", {
    maximumFractionDigits: 0,
  }).format(Number.isFinite(n) ? n : 0)} ₮`;
}

function formatInventoryType(value: string | null | undefined): string {
  switch (value) {
    case "gold":
      return "Алт";
    case "jewelry":
      return "Гоёл";
    case "coral":
      return "Шүр";
    case "other":
      return "Бусад";
    default:
      return "Тодорхойгүй";
  }
}

function formatMovementType(value: string): string {
  switch (value) {
    case "stock_in":
      return "Орлого";
    case "stock_out":
      return "Зарлага";
    case "adjustment":
      return "Тохируулга";
    case "order":
      return "Захиалга";
    case "return":
      return "Буцаалт";
    default:
      return value;
  }
}

function formatChannel(value: string): string {
  switch (value) {
    case "online":
      return "Онлайн";
    case "offline":
      return "Оффлайн";
    case "admin":
      return "Админ";
    case "cycle-count":
      return "Тооллого";
    case "order":
      return "Захиалга";
    default:
      return value;
  }
}

function formatSignedInt(value: unknown): string {
  const n = typeof value === "number" ? value : Number(value ?? 0);
  if (!Number.isFinite(n)) return "0";
  const formatted = formatInt(Math.abs(n));
  if (n > 0) return `+${formatted}`;
  if (n < 0) return `-${formatted}`;
  return "0";
}

function formatSignedGrams(value: unknown): string {
  const n = typeof value === "number" ? value : Number(value ?? 0);
  if (!Number.isFinite(n)) return "0 гр";
  const formatted = formatGrams(Math.abs(n));
  if (n > 0) return `+${formatted}`;
  if (n < 0) return `-${formatted}`;
  return "0 гр";
}

function deltaTextClass(value: unknown): string {
  const n = typeof value === "number" ? value : Number(value ?? 0);
  if (!Number.isFinite(n) || n === 0) return "text-muted-foreground";
  return n > 0 ? "text-emerald-600 font-medium" : "text-rose-600 font-medium";
}

function stockState(total: number): { label: string; className: string } {
  if (total <= 0) {
    return { label: "Дууссан", className: "bg-rose-100 text-rose-700" };
  }
  if (total <= LOW_STOCK_THRESHOLD) {
    return { label: "Бага", className: "bg-amber-100 text-amber-700" };
  }
  return { label: "Хэвийн", className: "bg-emerald-100 text-emerald-700" };
}

function readParam(params: SearchParams, key: string, fallback: string): string {
  const value = params[key];
  if (Array.isArray(value)) return value[0] ?? fallback;
  return value ?? fallback;
}

function buildInventoryHref(filters: {
  q: string;
  type: string;
  channel: string;
  stock: string;
  movement: string;
}): string {
  const params = new URLSearchParams();
  if (filters.q.trim()) params.set("q", filters.q.trim());
  if (filters.type !== "all") params.set("type", filters.type);
  if (filters.channel !== "all") params.set("channel", filters.channel);
  if (filters.stock !== "all") params.set("stock", filters.stock);
  if (filters.movement !== "all") params.set("movement", filters.movement);
  const qs = params.toString();
  return qs ? `/admin/inventory?${qs}` : "/admin/inventory";
}

export default async function InventoryPage({
  searchParams,
}: {
  searchParams?: Promise<SearchParams> | SearchParams;
}) {
  const session = await auth();
  if (!hasAdminPermission(session, "inventory.read")) {
    redirect("/admin");
  }

  const canManageInventory =
    hasAdminPermission(session, "inventory.write") ||
    hasAdminPermission(session, "stock.write");
  const canManageProducts = hasAdminPermission(session, "products.write");

  const resolvedSearchParams = ((await searchParams) ?? {}) as SearchParams;
  const rawQuery = readParam(resolvedSearchParams, "q", "").trim();
  const rawType = readParam(resolvedSearchParams, "type", "all");
  const rawChannel = readParam(resolvedSearchParams, "channel", "all");
  const rawStock = readParam(resolvedSearchParams, "stock", "all");
  const rawMovement = readParam(resolvedSearchParams, "movement", "all");

  const inventoryTypeFilter = ["all", "gold", "jewelry", "coral", "other"].includes(rawType)
    ? rawType
    : "all";
  const channelFilter = ["all", "online", "offline"].includes(rawChannel)
    ? rawChannel
    : "all";
  const stockFilter = ["all", "low", "out"].includes(rawStock)
    ? rawStock
    : "all";
  const movementFilter = ["all", "stock_in", "stock_out", "adjustment", "order", "return"].includes(
    rawMovement
  )
    ? rawMovement
    : "all";

  const queryFilterSql = rawQuery
    ? sql` AND (
      lower(p.name_mn) LIKE lower(${`%${rawQuery}%`})
      OR lower(COALESCE(p.name, '')) LIKE lower(${`%${rawQuery}%`})
    )`
    : sql``;
  const typeFilterSql =
    inventoryTypeFilter !== "all"
      ? sql` AND p.inventory_type = ${inventoryTypeFilter}`
      : sql``;
  const channelFilterSql =
    channelFilter === "online"
      ? sql` AND p.is_online = true`
      : channelFilter === "offline"
      ? sql` AND p.is_online = false`
      : sql``;
  const stockFilterSql =
    stockFilter === "out"
      ? sql` AND (pv.online_stock + pv.offline_stock) = 0`
      : stockFilter === "low"
      ? sql` AND (pv.online_stock + pv.offline_stock) <= ${LOW_STOCK_THRESHOLD}`
      : sql``;
  const movementFilterSql =
    movementFilter !== "all"
      ? sql` AND im.movement_type = ${movementFilter}`
      : sql``;

  const [summaryResult, byMaterialResult, lowStockResult, movementsResult] = await Promise.all([
    db.execute(sql`
      SELECT
        SUM(pv.online_stock)::int AS online_quantity,
        SUM(pv.offline_stock)::int AS offline_quantity,
        SUM((pv.online_stock + pv.offline_stock))::int AS total_quantity,
        COALESCE(SUM(pv.total_weight_grams), 0)::numeric(12,3) AS total_weight_grams,
        COALESCE(SUM((pv.online_stock + pv.offline_stock) * COALESCE(p.price, 0)), 0)::numeric(14,2) AS total_sale_value,
        COALESCE(SUM((pv.online_stock + pv.offline_stock) * COALESCE(p.cost_price, 0)), 0)::numeric(14,2) AS total_cost_value,
        COUNT(DISTINCT p.id)::int AS product_count,
        COUNT(DISTINCT CASE WHEN p.is_online = false THEN p.id END)::int AS offline_only_product_count
      FROM product_variants pv
      JOIN products p ON p.id = pv.product_id
      WHERE p.active = true
      ${queryFilterSql}
      ${typeFilterSql}
      ${channelFilterSql}
      ${stockFilterSql}
    `),
    db.execute(sql`
      SELECT
        COALESCE(p.material_mn, p.material, 'Тодорхойгүй') AS material,
        p.inventory_type,
        pv.purity_value,
        pv.purity_label,
        SUM((pv.online_stock + pv.offline_stock))::int AS total_quantity,
        COALESCE(SUM(pv.total_weight_grams), 0)::numeric(12,3) AS total_weight_grams
      FROM product_variants pv
      JOIN products p ON p.id = pv.product_id
      WHERE p.active = true
      ${queryFilterSql}
      ${typeFilterSql}
      ${channelFilterSql}
      ${stockFilterSql}
      GROUP BY 1, 2, 3, 4
      ORDER BY 1 ASC, 3 DESC NULLS LAST
      LIMIT 200
    `),
    db.execute(sql`
      SELECT
        pv.id,
        p.id AS product_id,
        p.name_mn AS product_name,
        p.is_online,
        p.inventory_type,
        pv.size,
        pv.color_mn,
        pv.color,
        pv.online_stock,
        pv.offline_stock,
        (pv.online_stock + pv.offline_stock)::int AS total_stock,
        COALESCE(pv.total_weight_grams, 0)::numeric(12,3) AS total_weight_grams,
        pv.purity_value,
        pv.purity_label
      FROM product_variants pv
      JOIN products p ON p.id = pv.product_id
      WHERE p.active = true
      ${queryFilterSql}
      ${typeFilterSql}
      ${channelFilterSql}
      ${stockFilterSql}
      ORDER BY (pv.online_stock + pv.offline_stock) ASC, p.updated_at DESC
      LIMIT 30
    `),
    db.execute(sql`
      SELECT
        im.id,
        im.movement_type,
        im.quantity_delta,
        im.weight_delta_grams,
        im.channel,
        im.note,
        im.created_at,
        p.name_mn AS product_name,
        pv.purity_value,
        pv.purity_label
      FROM inventory_movements im
      JOIN products p ON p.id = im.product_id
      JOIN product_variants pv ON pv.id = im.variant_id
      WHERE 1=1
      ${queryFilterSql}
      ${typeFilterSql}
      ${channelFilterSql}
      ${movementFilterSql}
      ORDER BY im.created_at DESC
      LIMIT 40
    `),
  ]);

  const summary = (sqlRows<{
        online_quantity: number | string | null;
        offline_quantity: number | string | null;
        total_quantity: number | string | null;
        total_weight_grams: number | string | null;
        total_sale_value: number | string | null;
        total_cost_value: number | string | null;
        product_count: number | string | null;
        offline_only_product_count: number | string | null;
      }>(summaryResult)[0] ?? null);

  const byMaterial = sqlRows<{
    material: string | null;
    inventory_type: string | null;
    purity_value: number | null;
    purity_label: string | null;
    total_quantity: number | string | null;
    total_weight_grams: number | string | null;
  }>(byMaterialResult);

  const movements = sqlRows<{
    id: string;
    movement_type: string;
    quantity_delta: number | string;
    weight_delta_grams: number | string;
    channel: string;
    note: string | null;
    created_at: Date | string;
    product_name: string;
    purity_value: number | null;
    purity_label: string | null;
  }>(movementsResult);

  const lowStock = sqlRows<{
    id: string;
    product_id: string;
    product_name: string;
    is_online: boolean;
    inventory_type: string | null;
    size: string | null;
    color_mn: string | null;
    color: string | null;
    online_stock: number | string | null;
    offline_stock: number | string | null;
    total_stock: number | string | null;
    total_weight_grams: number | string | null;
    purity_value: number | null;
    purity_label: string | null;
  }>(lowStockResult);

  const criticalStock = lowStock.filter((row) => Number(row.total_stock ?? 0) <= LOW_STOCK_THRESHOLD).slice(0, 15);
  const totalSaleValue = Number(summary?.total_sale_value ?? 0);
  const totalCostValue = Number(summary?.total_cost_value ?? 0);
  const totalMarginValue = totalSaleValue - totalCostValue;
  const marginPercent = totalSaleValue > 0 ? (totalMarginValue / totalSaleValue) * 100 : null;

  const fetchedAt = new Intl.DateTimeFormat("mn-MN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date());

  const currentFilters = {
    q: rawQuery,
    type: inventoryTypeFilter,
    channel: channelFilter,
    stock: stockFilter,
    movement: movementFilter,
  };

  return (
    <div className="space-y-6">
      <div>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h1 className="text-2xl font-bold">Агуулахын нөөц</h1>
            <p className="text-sm text-muted-foreground mt-1">
              Жин болон ширхэгээр хянах нөөцийн хяналт. Онлайн болон оффлайн нөөцийг тусад нь харуулна.
            </p>
          </div>
          <RefreshButton fetchedAt={fetchedAt} />
        </div>
        {canManageInventory ? (
          <div className="mt-3 flex flex-wrap gap-2">
            <Link
              href="/admin/stock"
              className="inline-flex items-center rounded-md border px-3 py-1.5 text-sm hover:bg-muted"
            >
              Нөөц шинэчлэх
            </Link>
            <Link
              href="/admin/inventory/cycle-count"
              className="inline-flex items-center rounded-md border px-3 py-1.5 text-sm hover:bg-muted"
            >
              Тооллого тулгалт хийх
            </Link>
          </div>
        ) : (
          <p className="mt-3 text-xs text-muted-foreground">Таны эрх зөвхөн харах горимд байна.</p>
        )}
      </div>

      <section className="rounded-lg border bg-card p-4 space-y-3">
        <FilterPresetsClient userId={session?.user?.id || "unknown"} />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Шүүлтүүр</h2>
          <Link href={buildInventoryHref({ q: "", type: "all", channel: "all", stock: "all", movement: "all" })} className="text-sm text-muted-foreground hover:text-foreground">
            Бүгдийг цэвэрлэх
          </Link>
        </div>

        <form method="GET" className="flex flex-wrap gap-2 items-center">
          <input
            type="text"
            name="q"
            defaultValue={rawQuery}
            placeholder="Барааны нэрээр хайх"
            className="h-9 min-w-[220px] rounded-md border bg-background px-3 text-sm"
          />
          <input type="hidden" name="type" value={inventoryTypeFilter} />
          <input type="hidden" name="channel" value={channelFilter} />
          <input type="hidden" name="stock" value={stockFilter} />
          <input type="hidden" name="movement" value={movementFilter} />
          <button type="submit" className="h-9 rounded-md border px-3 text-sm hover:bg-muted">
            Хайх
          </button>
        </form>

        <div className="space-y-2 text-sm">
          <div className="flex flex-wrap gap-2">
            <span className="text-muted-foreground">Төрөл:</span>
            {[
              { key: "all", label: "Бүгд" },
              { key: "gold", label: "Алт" },
              { key: "jewelry", label: "Гоёл" },
              { key: "coral", label: "Шүр" },
              { key: "other", label: "Бусад" },
            ].map((item) => (
              <Link
                key={item.key}
                href={buildInventoryHref({ ...currentFilters, type: item.key })}
                className={`rounded border px-2 py-1 ${inventoryTypeFilter === item.key ? "bg-muted font-medium" : "hover:bg-muted"}`}
              >
                {item.label}
              </Link>
            ))}
          </div>

          <div className="flex flex-wrap gap-2">
            <span className="text-muted-foreground">Суваг:</span>
            {[
              { key: "all", label: "Бүгд" },
              { key: "online", label: "Онлайн" },
              { key: "offline", label: "Оффлайн" },
            ].map((item) => (
              <Link
                key={item.key}
                href={buildInventoryHref({ ...currentFilters, channel: item.key })}
                className={`rounded border px-2 py-1 ${channelFilter === item.key ? "bg-muted font-medium" : "hover:bg-muted"}`}
              >
                {item.label}
              </Link>
            ))}
          </div>

          <div className="flex flex-wrap gap-2">
            <span className="text-muted-foreground">Нөөцийн төлөв:</span>
            {[
              { key: "all", label: "Бүгд" },
              { key: "low", label: "Бага (<=5)" },
              { key: "out", label: "Дууссан" },
            ].map((item) => (
              <Link
                key={item.key}
                href={buildInventoryHref({ ...currentFilters, stock: item.key })}
                className={`rounded border px-2 py-1 ${stockFilter === item.key ? "bg-muted font-medium" : "hover:bg-muted"}`}
              >
                {item.label}
              </Link>
            ))}
          </div>

          <div className="flex flex-wrap gap-2">
            <span className="text-muted-foreground">Хөдөлгөөн:</span>
            {[
              { key: "all", label: "Бүгд" },
              { key: "stock_in", label: "Орлого" },
              { key: "stock_out", label: "Зарлага" },
              { key: "adjustment", label: "Тохируулга" },
              { key: "order", label: "Захиалга" },
              { key: "return", label: "Буцаалт" },
            ].map((item) => (
              <Link
                key={item.key}
                href={buildInventoryHref({ ...currentFilters, movement: item.key })}
                className={`rounded border px-2 py-1 ${movementFilter === item.key ? "bg-muted font-medium" : "hover:bg-muted"}`}
              >
                {item.label}
              </Link>
            ))}
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        <div className="rounded-lg border bg-card p-4">
          <p className="text-xs text-muted-foreground">Нийт бүтээгдэхүүн</p>
          <p className="text-xl font-semibold mt-1">{formatInt(summary?.product_count)}</p>
        </div>
        <div className="rounded-lg border bg-card p-4">
          <p className="text-xs text-muted-foreground">Нийт нөөц (ширхэг)</p>
          <p className="text-xl font-semibold mt-1">{formatInt(summary?.total_quantity)}</p>
          <p className="text-xs text-muted-foreground mt-1">
            Онлайн: {formatInt(summary?.online_quantity)} | Оффлайн: {formatInt(summary?.offline_quantity)}
          </p>
        </div>
        <div className="rounded-lg border bg-card p-4">
          <p className="text-xs text-muted-foreground">Нийт нөөц (жин)</p>
          <p className="text-xl font-semibold mt-1">{formatGrams(summary?.total_weight_grams)}</p>
        </div>
        <div className="rounded-lg border bg-card p-4">
          <p className="text-xs text-muted-foreground">Зөвхөн оффлайн бараа</p>
          <p className="text-xl font-semibold mt-1">{formatInt(summary?.offline_only_product_count)}</p>
          <p className="text-xs text-muted-foreground mt-1">Онлайнаар харагдахгүй SKU тоо</p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-lg border bg-card p-4">
          <p className="text-xs text-muted-foreground">Нөөцийн өртөг (авсан үнэ)</p>
          <p className="text-xl font-semibold mt-1">{formatMoney(totalCostValue)}</p>
        </div>
        <div className="rounded-lg border bg-card p-4">
          <p className="text-xs text-muted-foreground">Нөөцийн борлуулах дүн</p>
          <p className="text-xl font-semibold mt-1">{formatMoney(totalSaleValue)}</p>
        </div>
        <div className="rounded-lg border bg-card p-4">
          <p className="text-xs text-muted-foreground">Боломжит margin</p>
          <p className={`text-xl font-semibold mt-1 ${totalMarginValue >= 0 ? "text-emerald-600" : "text-rose-600"}`}>
            {formatMoney(totalMarginValue)}
          </p>
          <p className="text-xs text-muted-foreground mt-1">
            {marginPercent === null ? "0%" : `${new Intl.NumberFormat("mn-MN", { maximumFractionDigits: 1 }).format(marginPercent)}%`}
          </p>
        </div>
      </div>

      <section className="rounded-lg border bg-card overflow-hidden">
        <div className="p-4 border-b">
          <h2 className="font-semibold">Анхаарах нөөц (&lt;= 5)</h2>
          <p className="text-xs text-muted-foreground mt-1">Түргэн нөхөх шаардлагатай хувилбарууд</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/40">
              <tr>
                <th className="text-left px-3 py-2 font-medium">Бараа</th>
                <th className="text-left px-3 py-2 font-medium">Тайлбар</th>
                <th className="text-right px-3 py-2 font-medium">Онлайн</th>
                <th className="text-right px-3 py-2 font-medium">Оффлайн</th>
                <th className="text-right px-3 py-2 font-medium">Нийт</th>
                <th className="text-right px-3 py-2 font-medium">Жин</th>
                <th className="text-left px-3 py-2 font-medium">Төлөв</th>
                <th className="text-left px-3 py-2 font-medium">Үйлдэл</th>
              </tr>
            </thead>
            <tbody>
              {criticalStock.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-3 py-6 text-center text-muted-foreground">
                    Бага нөөцтэй хувилбар алга байна.
                  </td>
                </tr>
              ) : (
                criticalStock.map((row) => {
                  const total = Number(row.total_stock ?? 0);
                  const state = stockState(total);
                  const variantMeta = [
                    row.size ? `Хэмжээ: ${row.size}` : null,
                    (row.color_mn ?? row.color) ? `Өнгө: ${row.color_mn ?? row.color}` : null,
                    row.purity_label ?? (row.purity_value ? `Сорьц: ${row.purity_value}` : null),
                  ]
                    .filter(Boolean)
                    .join(" | ");

                  return (
                    <tr key={row.id} className="border-t">
                      <td className="px-3 py-2">
                        <div className="font-medium">{row.product_name}</div>
                        <div className="text-xs text-muted-foreground">{formatInventoryType(row.inventory_type)}</div>
                      </td>
                      <td className="px-3 py-2 text-xs text-muted-foreground">{variantMeta || "-"}</td>
                      <td className="px-3 py-2 text-right">{formatInt(row.online_stock)}</td>
                      <td className="px-3 py-2 text-right">{formatInt(row.offline_stock)}</td>
                      <td className="px-3 py-2 text-right font-medium">{formatInt(total)}</td>
                      <td className="px-3 py-2 text-right">{formatGrams(row.total_weight_grams)}</td>
                      <td className="px-3 py-2">
                        <span className={`inline-flex items-center rounded px-2 py-0.5 text-xs ${state.className}`}>
                          {state.label}
                        </span>
                      </td>
                      <td className="px-3 py-2">
                        {canManageInventory ? (
                          <div className="flex gap-2 text-xs">
                            <Link
                              href="/admin/stock"
                              className="inline-flex items-center rounded border px-2 py-1 hover:bg-muted"
                            >
                              Нөөц нэмэх
                            </Link>
                            {canManageProducts ? (
                              <Link
                                href={`/admin/products/${row.product_id}/edit`}
                                className="inline-flex items-center rounded border px-2 py-1 hover:bg-muted"
                              >
                                Бараа засах
                              </Link>
                            ) : null}
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">Харах</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-lg border bg-card overflow-hidden">
        <div className="p-4 border-b">
          <h2 className="font-semibold">Материал ба сорьцоор нөөц</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/40">
              <tr>
                <th className="text-left px-3 py-2 font-medium">Материал</th>
                <th className="text-left px-3 py-2 font-medium">Төрөл</th>
                <th className="text-left px-3 py-2 font-medium">Сорьц</th>
                <th className="text-right px-3 py-2 font-medium">Ширхэг</th>
                <th className="text-right px-3 py-2 font-medium">Жин</th>
              </tr>
            </thead>
            <tbody>
              {byMaterial.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-3 py-6 text-center text-muted-foreground">
                    Нөөцийн өгөгдөл алга байна.
                  </td>
                </tr>
              ) : (
                byMaterial.map((row, idx) => (
                  <tr key={`${row.material ?? "unknown"}-${row.purity_value ?? "x"}-${idx}`} className="border-t">
                    <td className="px-3 py-2">{row.material ?? "Тодорхойгүй"}</td>
                    <td className="px-3 py-2">{formatInventoryType(row.inventory_type)}</td>
                    <td className="px-3 py-2">
                      {row.purity_label ?? (row.purity_value ? String(row.purity_value) : "-")}
                    </td>
                    <td className="px-3 py-2 text-right">{formatInt(row.total_quantity)}</td>
                    <td className="px-3 py-2 text-right">{formatGrams(row.total_weight_grams)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-lg border bg-card overflow-hidden">
        <div className="p-4 border-b">
          <h2 className="font-semibold">Нөөцийн хөдөлгөөний түүх</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/40">
              <tr>
                <th className="text-left px-3 py-2 font-medium">Огноо</th>
                <th className="text-left px-3 py-2 font-medium">Бараа</th>
                <th className="text-left px-3 py-2 font-medium">Төрөл</th>
                <th className="text-right px-3 py-2 font-medium">Ширхэг Δ</th>
                <th className="text-right px-3 py-2 font-medium">Жин Δ</th>
                <th className="text-left px-3 py-2 font-medium">Суваг</th>
              </tr>
            </thead>
            <tbody>
              {movements.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-3 py-6 text-center text-muted-foreground">
                    Хөдөлгөөний түүх хоосон байна.
                  </td>
                </tr>
              ) : (
                movements.map((m) => (
                  <tr key={m.id} className="border-t align-top">
                    <td className="px-3 py-2 whitespace-nowrap">{formatDate(m.created_at)}</td>
                    <td className="px-3 py-2">
                      <div className="font-medium">{m.product_name}</div>
                      <div className="text-xs text-muted-foreground">
                        {m.purity_label ?? (m.purity_value ? String(m.purity_value) : "Сорьцгүй")}
                      </div>
                    </td>
                    <td className="px-3 py-2">{formatMovementType(m.movement_type)}</td>
                    <td className={`px-3 py-2 text-right ${deltaTextClass(m.quantity_delta)}`}>
                      {formatSignedInt(m.quantity_delta)}
                    </td>
                    <td className={`px-3 py-2 text-right ${deltaTextClass(m.weight_delta_grams)}`}>
                      {formatSignedGrams(m.weight_delta_grams)}
                    </td>
                    <td className="px-3 py-2">
                      <div>{formatChannel(m.channel)}</div>
                      {m.note ? <div className="text-xs text-muted-foreground mt-0.5">{m.note}</div> : null}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
