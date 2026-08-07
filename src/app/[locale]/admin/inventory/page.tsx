import { db, sqlRows } from "@/lib/db";
import { sql, inArray } from "drizzle-orm";
import { LOW_STOCK_THRESHOLD } from "@/lib/inventory";
import { Link } from "@/i18n/routing";
import { auth } from "@/lib/auth";
import { hasAdminPermission } from "@/lib/admin-permissions";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { FilterPresetsClient } from "./filter-presets-client";
import { RefreshButton } from "./refresh-button";
import { storeSettings } from "@/lib/db/schema";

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
    case "silver":
      return "Мөнгө";
    case "stone":
      return "Чулуу";
    case "silver_stone":
      return "Мөнгө чулуу";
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
    case "online-sale":
      return "Онлайн борлуулалт";
    case "offline-sale":
      return "Оффлайн борлуулалт";
    case "online":
      return "Онлайн";
    case "offline":
      return "Оффлайн";
    case "admin":
      return "Админ";
    case "manual":
      return "Гар";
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

function stockState(total: number, lowThreshold: number): { label: string; className: string } {
  if (total <= 0) {
    return { label: "Дууссан", className: "bg-rose-100 text-rose-700" };
  }
  if (total <= lowThreshold) {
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
  movementChannel: string;
  reason: string;
  aging: string;
  tab?: string;
  soldFrom?: string;
  soldTo?: string;
}): string {
  const params = new URLSearchParams();
  if (filters.q.trim()) params.set("q", filters.q.trim());
  if (filters.type !== "all") params.set("type", filters.type);
  if (filters.channel !== "all") params.set("channel", filters.channel);
  if (filters.stock !== "all") params.set("stock", filters.stock);
  if (filters.movement !== "all") params.set("movement", filters.movement);
  if (filters.movementChannel !== "all") params.set("movementChannel", filters.movementChannel);
  if (filters.reason !== "all") params.set("reason", filters.reason);
  if (filters.aging !== "all") params.set("aging", filters.aging);
  if (filters.tab && filters.tab !== "overview") params.set("tab", filters.tab);
  if (filters.soldFrom?.trim()) params.set("soldFrom", filters.soldFrom.trim());
  if (filters.soldTo?.trim()) params.set("soldTo", filters.soldTo.trim());
  const qs = params.toString();
  return qs ? `/admin/inventory?${qs}` : "/admin/inventory";
}

function normalizeDateParam(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime())) return "";
  return value;
}

function csvValue(value: unknown): string {
  const text = String(value ?? "");
  if (text.includes(",") || text.includes("\n") || text.includes('"')) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function SectionSkeleton({ title, rows = 6 }: { title: string; rows?: number }) {
  return (
    <section className="rounded-lg border bg-card overflow-hidden">
      <div className="p-4 border-b">
        <h2 className="font-semibold">{title}</h2>
      </div>
      <div className="p-4 space-y-2">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="h-5 rounded bg-muted/60 animate-pulse" />
        ))}
      </div>
    </section>
  );
}

async function ReservedRiskSection({
  rawQuery,
  inventoryTypeFilter,
  channelFilter,
  agingFilter,
  thresholdGold,
  thresholdJewelry,
  thresholdCoral,
  thresholdOther,
  canManageInventory,
}: {
  rawQuery: string;
  inventoryTypeFilter: string;
  channelFilter: string;
  agingFilter: string;
  thresholdGold: number;
  thresholdJewelry: number;
  thresholdCoral: number;
  thresholdOther: number;
  canManageInventory: boolean;
}) {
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
  const agingFilterSql =
    agingFilter === "all"
      ? sql``
      : sql` AND CASE
          WHEN COALESCE((SELECT MAX(im2.created_at) FROM inventory_movements im2 WHERE im2.variant_id = pv.id), p.created_at) >= NOW() - INTERVAL '30 days' THEN '0-30'
          WHEN COALESCE((SELECT MAX(im2.created_at) FROM inventory_movements im2 WHERE im2.variant_id = pv.id), p.created_at) >= NOW() - INTERVAL '60 days' THEN '31-60'
          WHEN COALESCE((SELECT MAX(im2.created_at) FROM inventory_movements im2 WHERE im2.variant_id = pv.id), p.created_at) >= NOW() - INTERVAL '90 days' THEN '61-90'
          ELSE '90+'
        END = ${agingFilter}`;

  const reservedRiskResult = await db.execute(sql`
    SELECT
      pv.id,
      p.id AS product_id,
      p.name_mn AS product_name,
      p.inventory_type,
      pv.sku,
      pv.size,
      pv.color_mn,
      pv.color,
      pv.online_stock,
      pv.reserved_online_stock,
      (pv.online_stock - pv.reserved_online_stock)::int AS available_online_stock,
      pv.offline_stock,
      (pv.online_stock + pv.offline_stock)::int AS total_stock
    FROM product_variants pv
    JOIN products p ON p.id = pv.product_id
    WHERE p.active = true
    ${queryFilterSql}
    ${typeFilterSql}
    ${channelFilterSql}
    ${agingFilterSql}
    AND pv.reserved_online_stock > 0
    ORDER BY (pv.online_stock - pv.reserved_online_stock) ASC, pv.reserved_online_stock DESC
    LIMIT 25
  `);

  const reservedRisk = sqlRows<{
    id: string;
    product_id: string;
    product_name: string;
    inventory_type: string | null;
    sku: string | null;
    size: string | null;
    color_mn: string | null;
    color: string | null;
    online_stock: number | string | null;
    reserved_online_stock: number | string | null;
    available_online_stock: number | string | null;
    offline_stock: number | string | null;
    total_stock: number | string | null;
  }>(reservedRiskResult);

  const thresholdForType = (inventoryType: string | null | undefined): number => {
    if (inventoryType === "gold") return thresholdGold;
    if (inventoryType === "jewelry") return thresholdJewelry;
    if (inventoryType === "silver") return thresholdOther;
    if (inventoryType === "stone") return thresholdOther;
    if (inventoryType === "coral") return thresholdCoral;
    return thresholdOther;
  };

  const reservedRiskCsv = [
    ["product_name", "inventory_type", "sku", "size", "color", "online_stock", "reserved_online_stock", "available_online_stock", "offline_stock", "total_stock"],
    ...reservedRisk.map((row) => [
      row.product_name,
      row.inventory_type ?? "",
      row.sku ?? "",
      row.size ?? "",
      row.color_mn ?? row.color ?? "",
      String(row.online_stock ?? 0),
      String(row.reserved_online_stock ?? 0),
      String(row.available_online_stock ?? 0),
      String(row.offline_stock ?? 0),
      String(row.total_stock ?? 0),
    ]),
  ]
    .map((cols) => cols.map(csvValue).join(","))
    .join("\n");

  const reservedRiskCsvHref = `data:text/csv;charset=utf-8,${encodeURIComponent(reservedRiskCsv)}`;

  return (
    <section className="rounded-lg border bg-card overflow-hidden">
      <div className="p-4 border-b">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Урьдчилсан авалтын эрсдэлийн жагсаалт</h2>
          <a
            href={reservedRiskCsvHref}
            download="inventory-reserve-risk.csv"
            className="text-xs rounded border px-2 py-1 hover:bg-muted"
          >
            CSV татах
          </a>
        </div>
        <p className="text-xs text-muted-foreground mt-1">Вэбийн боломжит нөөц бага, харин урьдчилан авалттай SKU</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-muted/40">
            <tr>
              <th className="text-left px-3 py-2 font-medium">Бараа</th>
              <th className="text-left px-3 py-2 font-medium">SKU/Хувилбар</th>
              <th className="text-right px-3 py-2 font-medium">Вэб</th>
              <th className="text-right px-3 py-2 font-medium">Reserve</th>
              <th className="text-right px-3 py-2 font-medium">Боломжит</th>
              <th className="text-right px-3 py-2 font-medium">Дэлгүүр</th>
              <th className="text-left px-3 py-2 font-medium">Үйлдэл</th>
            </tr>
          </thead>
          <tbody>
            {reservedRisk.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-3 py-6 text-center text-muted-foreground">
                  Урьдчилсан авалтын эрсдэлтэй SKU алга байна.
                </td>
              </tr>
            ) : (
              reservedRisk.slice(0, 15).map((row) => {
                const available = Number(row.available_online_stock ?? 0);
                const isRisk = available <= thresholdForType(row.inventory_type);
                const variantMeta = [
                  row.sku ? `SKU: ${row.sku}` : null,
                  row.size ? `Хэмжээ: ${row.size}` : null,
                  (row.color_mn ?? row.color) ? `Өнгө: ${row.color_mn ?? row.color}` : null,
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
                    <td className="px-3 py-2 text-right">{formatInt(row.reserved_online_stock)}</td>
                    <td className={`px-3 py-2 text-right ${isRisk ? "text-rose-600 font-semibold" : ""}`}>
                      {formatInt(row.available_online_stock)}
                    </td>
                    <td className="px-3 py-2 text-right">{formatInt(row.offline_stock)}</td>
                    <td className="px-3 py-2">
                      {canManageInventory ? (
                        <Link
                          href="/admin/stock"
                          className="inline-flex items-center rounded border px-2 py-1 text-xs hover:bg-muted"
                        >
                          Нөөц тохируулах
                        </Link>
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
  );
}

function toDateInputValue(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function isOfflineSaleRecord(movementType: string, reasonKey?: string | null): boolean {
  if (movementType === "order") return true;
  return ["sale", "offline_sale", "pos_sale"].includes(String(reasonKey ?? ""));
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
  const rawMovementChannel = readParam(resolvedSearchParams, "movementChannel", "all");
  const rawReason = readParam(resolvedSearchParams, "reason", "all");
  const rawAging = readParam(resolvedSearchParams, "aging", "all");
  const rawTab = readParam(resolvedSearchParams, "tab", "overview");
  const rawSoldFrom = readParam(resolvedSearchParams, "soldFrom", "").trim();
  const rawSoldTo = readParam(resolvedSearchParams, "soldTo", "").trim();

  const parsedSoldFrom = normalizeDateParam(rawSoldFrom);
  const parsedSoldTo = normalizeDateParam(rawSoldTo);
  const soldFrom =
    parsedSoldFrom && parsedSoldTo && parsedSoldFrom > parsedSoldTo
      ? parsedSoldTo
      : parsedSoldFrom;
  const soldTo =
    parsedSoldFrom && parsedSoldTo && parsedSoldFrom > parsedSoldTo
      ? parsedSoldFrom
      : parsedSoldTo;

  const inventoryTypeFilter = ["all", "gold", "jewelry", "silver", "stone", "silver_stone", "coral", "other"].includes(rawType)
    ? rawType
    : "all";
  const activeTab = ["overview", "offline-sold"].includes(rawTab)
    ? rawTab
    : "overview";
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
  const movementChannelFilter = ["all", "online-sale", "offline-sale"].includes(rawMovementChannel)
    ? rawMovementChannel
    : "all";
  const reasonFilter = rawReason.trim() ? rawReason.trim() : "all";
  const agingFilter = ["all", "0-30", "31-60", "61-90", "90+"].includes(rawAging)
    ? rawAging
    : "all";

  const settingsRows = await db
    .select({ key: storeSettings.key, value: storeSettings.value })
    .from(storeSettings)
    .where(
      inArray(storeSettings.key, [
        "LOW_STOCK_THRESHOLD_DEFAULT",
        "LOW_STOCK_THRESHOLD_GOLD",
        "LOW_STOCK_THRESHOLD_JEWELRY",
        "LOW_STOCK_THRESHOLD_CORAL",
        "LOW_STOCK_THRESHOLD_OTHER",
      ])
    );

  const settingsMap = new Map(settingsRows.map((row) => [row.key, row.value]));
  const thresholdDefault = Math.max(
    0,
    Number(settingsMap.get("LOW_STOCK_THRESHOLD_DEFAULT") ?? LOW_STOCK_THRESHOLD) || LOW_STOCK_THRESHOLD
  );
  const thresholdGold = Math.max(
    0,
    Number(settingsMap.get("LOW_STOCK_THRESHOLD_GOLD") ?? thresholdDefault) || thresholdDefault
  );
  const thresholdJewelry = Math.max(
    0,
    Number(settingsMap.get("LOW_STOCK_THRESHOLD_JEWELRY") ?? thresholdDefault) || thresholdDefault
  );
  const thresholdCoral = Math.max(
    0,
    Number(settingsMap.get("LOW_STOCK_THRESHOLD_CORAL") ?? thresholdDefault) || thresholdDefault
  );
  const thresholdOther = Math.max(
    0,
    Number(settingsMap.get("LOW_STOCK_THRESHOLD_OTHER") ?? thresholdDefault) || thresholdDefault
  );

  const lowThresholdByTypeSql = sql`CASE
    WHEN p.inventory_type = 'gold' THEN ${thresholdGold}
    WHEN p.inventory_type = 'jewelry' THEN ${thresholdJewelry}
    WHEN p.inventory_type = 'silver' THEN ${thresholdOther}
    WHEN p.inventory_type = 'stone' THEN ${thresholdOther}
    WHEN p.inventory_type = 'silver_stone' THEN ${thresholdOther}
    WHEN p.inventory_type = 'coral' THEN ${thresholdCoral}
    ELSE ${thresholdOther}
  END`;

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
      ? sql` AND (pv.online_stock + pv.offline_stock) <= ${lowThresholdByTypeSql}`
      : sql``;
  const movementFilterSql =
    movementFilter !== "all"
      ? sql` AND im.movement_type = ${movementFilter}`
      : sql``;
  const movementChannelFilterSql =
    movementChannelFilter !== "all"
      ? sql` AND im.channel = ${movementChannelFilter}`
      : sql``;
  const reasonFilterSql =
    reasonFilter !== "all"
      ? sql` AND split_part(COALESCE(im.note, ''), ':', 1) = ${reasonFilter}`
      : sql``;
  const offlineSoldFromFilterSql = soldFrom
    ? sql` AND im.created_at >= ${soldFrom}::date`
    : sql``;
  const offlineSoldToFilterSql = soldTo
    ? sql` AND im.created_at < (${soldTo}::date + INTERVAL '1 day')`
    : sql``;
  const agingFilterSql =
    agingFilter === "all"
      ? sql``
      : sql` AND CASE
          WHEN COALESCE((SELECT MAX(im2.created_at) FROM inventory_movements im2 WHERE im2.variant_id = pv.id), p.created_at) >= NOW() - INTERVAL '30 days' THEN '0-30'
          WHEN COALESCE((SELECT MAX(im2.created_at) FROM inventory_movements im2 WHERE im2.variant_id = pv.id), p.created_at) >= NOW() - INTERVAL '60 days' THEN '31-60'
          WHEN COALESCE((SELECT MAX(im2.created_at) FROM inventory_movements im2 WHERE im2.variant_id = pv.id), p.created_at) >= NOW() - INTERVAL '90 days' THEN '61-90'
          ELSE '90+'
        END = ${agingFilter}`;

  const [
    summaryResult,
    byMaterialResult,
    lowStockResult,
    movementsResult,
    movementReasonResult,
    saleMovementSummaryResult,
    reservedOverviewResult,
    agingResult,
    offlineSoldSummaryResult,
    offlineSoldByProductResult,
    offlineSoldMovementsResult,
    offlineSoldPeriodStatsResult,
  ] = await Promise.all([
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
      ${agingFilterSql}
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
      ${agingFilterSql}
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
      ${agingFilterSql}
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
      ${movementChannelFilterSql}
      ${reasonFilterSql}
      ORDER BY im.created_at DESC
      LIMIT 40
    `),
    db.execute(sql`
      SELECT
        COALESCE(NULLIF(split_part(COALESCE(im.note, ''), ':', 1), ''), 'unspecified') AS reason_key,
        COUNT(*)::int AS movement_count,
        SUM(im.quantity_delta)::int AS quantity_delta,
        COALESCE(SUM(im.weight_delta_grams), 0)::numeric(12,3) AS weight_delta_grams
      FROM inventory_movements im
      JOIN products p ON p.id = im.product_id
      WHERE 1=1
      ${queryFilterSql}
      ${typeFilterSql}
      ${channelFilterSql}
      ${movementFilterSql}
      ${movementChannelFilterSql}
      ${reasonFilterSql}
      GROUP BY 1
      ORDER BY movement_count DESC, reason_key ASC
      LIMIT 20
    `),
    db.execute(sql`
      SELECT
        COALESCE(SUM(CASE WHEN im.channel = 'offline-sale' THEN ABS(im.quantity_delta) ELSE 0 END), 0)::int AS offline_sold_qty,
        COALESCE(SUM(CASE WHEN im.channel = 'online-sale' THEN ABS(im.quantity_delta) ELSE 0 END), 0)::int AS online_sold_qty
      FROM inventory_movements im
      JOIN products p ON p.id = im.product_id
      WHERE im.movement_type = 'order'
      ${queryFilterSql}
      ${typeFilterSql}
      ${channelFilterSql}
      ${movementFilterSql}
      ${movementChannelFilterSql}
      ${reasonFilterSql}
    `),
    db.execute(sql`
      SELECT
        COALESCE(SUM(pv.reserved_online_stock), 0)::int AS total_reserved_online,
        COALESCE(SUM((pv.online_stock - pv.reserved_online_stock)), 0)::int AS total_available_online,
        COUNT(*) FILTER (
          WHERE (pv.online_stock - pv.reserved_online_stock) <= ${lowThresholdByTypeSql}
        )::int AS risk_reserved_count
      FROM product_variants pv
      JOIN products p ON p.id = pv.product_id
      WHERE p.active = true
      ${queryFilterSql}
      ${typeFilterSql}
      ${channelFilterSql}
      ${agingFilterSql}
      AND pv.reserved_online_stock > 0
    `),
    db.execute(sql`
      WITH last_moves AS (
        SELECT
          pv.id AS variant_id,
          MAX(im.created_at) AS last_moved_at
        FROM product_variants pv
        LEFT JOIN inventory_movements im ON im.variant_id = pv.id
        GROUP BY pv.id
      ),
      bucketed_variants AS (
        SELECT
          CASE
            WHEN COALESCE(last_moves.last_moved_at, p.created_at) >= NOW() - INTERVAL '30 days' THEN '0-30'
            WHEN COALESCE(last_moves.last_moved_at, p.created_at) >= NOW() - INTERVAL '60 days' THEN '31-60'
            WHEN COALESCE(last_moves.last_moved_at, p.created_at) >= NOW() - INTERVAL '90 days' THEN '61-90'
            ELSE '90+'
          END AS bucket,
          (pv.online_stock + pv.offline_stock) AS quantity,
          pv.total_weight_grams,
          (pv.online_stock + pv.offline_stock) * COALESCE(p.cost_price, 0) AS cost_value
        FROM product_variants pv
        JOIN products p ON p.id = pv.product_id
        LEFT JOIN last_moves ON last_moves.variant_id = pv.id
        WHERE p.active = true
        ${queryFilterSql}
        ${typeFilterSql}
        ${channelFilterSql}
        ${agingFilterSql}
      )
      SELECT
        bucket,
        COUNT(*)::int AS variant_count,
        SUM(quantity)::int AS total_quantity,
        COALESCE(SUM(total_weight_grams), 0)::numeric(12,3) AS total_weight_grams,
        COALESCE(SUM(cost_value), 0)::numeric(14,2) AS total_cost_value
      FROM bucketed_variants
      GROUP BY 1
      ORDER BY CASE bucket
        WHEN '0-30' THEN 1
        WHEN '31-60' THEN 2
        WHEN '61-90' THEN 3
        ELSE 4
      END
    `),
    db.execute(sql`
      SELECT
        COUNT(*)::int AS movement_count,
        COALESCE(SUM(ABS(im.quantity_delta)), 0)::int AS sold_quantity,
        COALESCE(SUM(ABS(im.weight_delta_grams)), 0)::numeric(12,3) AS sold_weight_grams,
        COALESCE(SUM(ABS(im.quantity_delta) * COALESCE(p.price, 0)), 0)::numeric(14,2) AS estimated_revenue
      FROM inventory_movements im
      JOIN products p ON p.id = im.product_id
      WHERE im.channel = 'offline-sale'
        AND im.movement_type = 'order'
        AND im.quantity_delta < 0
      ${queryFilterSql}
      ${typeFilterSql}
      ${offlineSoldFromFilterSql}
      ${offlineSoldToFilterSql}
    `),
    db.execute(sql`
      SELECT
        p.id AS product_id,
        p.name_mn AS product_name,
        p.inventory_type,
        COUNT(*)::int AS movement_count,
        COALESCE(SUM(ABS(im.quantity_delta)), 0)::int AS sold_quantity,
        COALESCE(SUM(ABS(im.weight_delta_grams)), 0)::numeric(12,3) AS sold_weight_grams,
        COALESCE(SUM(ABS(im.quantity_delta) * COALESCE(p.price, 0)), 0)::numeric(14,2) AS estimated_revenue,
        MAX(im.created_at) AS last_sold_at
      FROM inventory_movements im
      JOIN products p ON p.id = im.product_id
      WHERE im.channel = 'offline-sale'
        AND im.movement_type = 'order'
        AND im.quantity_delta < 0
      ${queryFilterSql}
      ${typeFilterSql}
      ${offlineSoldFromFilterSql}
      ${offlineSoldToFilterSql}
      GROUP BY 1, 2, 3
      ORDER BY sold_quantity DESC, last_sold_at DESC
      LIMIT 40
    `),
    db.execute(sql`
      SELECT
        im.id,
        im.created_at,
        p.id AS product_id,
        p.name_mn AS product_name,
        p.inventory_type,
        pv.sku,
        pv.size,
        pv.color_mn,
        pv.color,
        pv.purity_value,
        pv.purity_label,
        ABS(im.quantity_delta)::int AS sold_quantity,
        ABS(im.weight_delta_grams)::numeric(12,3) AS sold_weight_grams,
        im.note,
        im.movement_type,
        COALESCE(NULLIF(split_part(COALESCE(im.note, ''), ':', 1), ''), 'unspecified') AS reason_key
      FROM inventory_movements im
      JOIN products p ON p.id = im.product_id
      JOIN product_variants pv ON pv.id = im.variant_id
      WHERE im.channel = 'offline-sale'
        AND im.movement_type = 'order'
        AND im.quantity_delta < 0
      ${queryFilterSql}
      ${typeFilterSql}
      ${offlineSoldFromFilterSql}
      ${offlineSoldToFilterSql}
      ORDER BY im.created_at DESC
      LIMIT 200
    `),
    db.execute(sql`
      SELECT
        COALESCE(SUM(CASE WHEN im.created_at >= date_trunc('day', NOW()) THEN ABS(im.quantity_delta) ELSE 0 END), 0)::int AS sold_qty_today,
        COALESCE(SUM(CASE WHEN im.created_at >= date_trunc('day', NOW()) THEN ABS(im.quantity_delta) * COALESCE(p.price, 0) ELSE 0 END), 0)::numeric(14,2) AS sold_revenue_today,
        COALESCE(SUM(CASE WHEN im.created_at >= NOW() - INTERVAL '7 days' THEN ABS(im.quantity_delta) ELSE 0 END), 0)::int AS sold_qty_7d,
        COALESCE(SUM(CASE WHEN im.created_at >= NOW() - INTERVAL '7 days' THEN ABS(im.quantity_delta) * COALESCE(p.price, 0) ELSE 0 END), 0)::numeric(14,2) AS sold_revenue_7d,
        COALESCE(SUM(CASE WHEN im.created_at >= NOW() - INTERVAL '30 days' THEN ABS(im.quantity_delta) ELSE 0 END), 0)::int AS sold_qty_30d,
        COALESCE(SUM(CASE WHEN im.created_at >= NOW() - INTERVAL '30 days' THEN ABS(im.quantity_delta) * COALESCE(p.price, 0) ELSE 0 END), 0)::numeric(14,2) AS sold_revenue_30d
      FROM inventory_movements im
      JOIN products p ON p.id = im.product_id
      WHERE im.channel = 'offline-sale'
        AND im.movement_type = 'order'
        AND im.quantity_delta < 0
      ${queryFilterSql}
      ${typeFilterSql}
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

  const saleMovementSummary =
    sqlRows<{
      offline_sold_qty: number | string | null;
      online_sold_qty: number | string | null;
    }>(saleMovementSummaryResult)[0] ?? null;
  const offlineSoldQty = Number(saleMovementSummary?.offline_sold_qty ?? 0);
  const onlineSoldQty = Number(saleMovementSummary?.online_sold_qty ?? 0);

  const movementReasons = sqlRows<{
    reason_key: string;
    movement_count: number | string;
    quantity_delta: number | string;
    weight_delta_grams: number | string;
  }>(movementReasonResult);

  const offlineSoldSummary =
    sqlRows<{
      movement_count: number | string | null;
      sold_quantity: number | string | null;
      sold_weight_grams: number | string | null;
      estimated_revenue: number | string | null;
    }>(offlineSoldSummaryResult)[0] ?? null;

  const offlineSoldByProduct = sqlRows<{
    product_id: string;
    product_name: string;
    inventory_type: string | null;
    movement_count: number | string;
    sold_quantity: number | string;
    sold_weight_grams: number | string;
    estimated_revenue: number | string;
    last_sold_at: Date | string;
  }>(offlineSoldByProductResult);

  const offlineSoldMovements = sqlRows<{
    id: string;
    created_at: Date | string;
    product_id: string;
    product_name: string;
    inventory_type: string | null;
    sku: string | null;
    size: string | null;
    color_mn: string | null;
    color: string | null;
    purity_value: number | null;
    purity_label: string | null;
    sold_quantity: number | string;
    sold_weight_grams: number | string;
    note: string | null;
    movement_type: string;
    reason_key: string | null;
  }>(offlineSoldMovementsResult);

  const offlineSoldPeriodStats =
    sqlRows<{
      sold_qty_today: number | string | null;
      sold_revenue_today: number | string | null;
      sold_qty_7d: number | string | null;
      sold_revenue_7d: number | string | null;
      sold_qty_30d: number | string | null;
      sold_revenue_30d: number | string | null;
    }>(offlineSoldPeriodStatsResult)[0] ?? null;

  const stockAging = sqlRows<{
    bucket: "0-30" | "31-60" | "61-90" | "90+";
    variant_count: number | string;
    total_quantity: number | string;
    total_weight_grams: number | string;
    total_cost_value: number | string;
  }>(agingResult);

  const reservedOverview =
    sqlRows<{
      total_reserved_online: number | string | null;
      total_available_online: number | string | null;
      risk_reserved_count: number | string | null;
    }>(reservedOverviewResult)[0] ?? null;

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

  const thresholdForType = (inventoryType: string | null | undefined): number => {
    if (inventoryType === "gold") return thresholdGold;
    if (inventoryType === "jewelry") return thresholdJewelry;
    if (inventoryType === "silver") return thresholdOther;
    if (inventoryType === "stone") return thresholdOther;
    if (inventoryType === "silver_stone") return thresholdOther;
    if (inventoryType === "coral") return thresholdCoral;
    return thresholdOther;
  };

  const criticalStock = lowStock
    .filter((row) => Number(row.total_stock ?? 0) <= thresholdForType(row.inventory_type))
    .slice(0, 15);
  const totalSaleValue = Number(summary?.total_sale_value ?? 0);
  const totalCostValue = Number(summary?.total_cost_value ?? 0);
  const totalMarginValue = totalSaleValue - totalCostValue;
  const marginPercent = totalSaleValue > 0 ? (totalMarginValue / totalSaleValue) * 100 : null;
  const totalReservedOnline = Number(reservedOverview?.total_reserved_online ?? 0);
  const totalAvailableOnline = Number(reservedOverview?.total_available_online ?? 0);
  const riskReservedCount = Number(reservedOverview?.risk_reserved_count ?? 0);

  const reasonLabelMap: Record<string, string> = {
    purchase: "Худалдан авалт",
    return_supplier: "Нийлүүлэгчид буцаалт",
    loss: "Алдагдал",
    correction: "Засварлалт",
    transfer: "Шилжүүлэг",
    sale: "Борлуулалт",
    offline_sale: "Оффлайн борлуулалт",
    pos_sale: "POS борлуулалт",
    cycle_count: "Тооллого",
    unspecified: "Тайлбаргүй",
  };

  const agingLabelMap: Record<string, string> = {
    "0-30": "0-30 хоног",
    "31-60": "31-60 хоног",
    "61-90": "61-90 хоног",
    "90+": "90+ хоног",
  };

  const fetchedAt = new Intl.DateTimeFormat("mn-MN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date());

  const todayDate = new Date();
  const todayDateStr = toDateInputValue(todayDate);
  const sevenDayStart = new Date(todayDate);
  sevenDayStart.setDate(sevenDayStart.getDate() - 6);
  const sevenDayStartStr = toDateInputValue(sevenDayStart);
  const thirtyDayStart = new Date(todayDate);
  thirtyDayStart.setDate(thirtyDayStart.getDate() - 29);
  const thirtyDayStartStr = toDateInputValue(thirtyDayStart);

  const activeQuickRange =
    !soldFrom && !soldTo
      ? "all"
      : soldFrom === todayDateStr && soldTo === todayDateStr
      ? "today"
      : soldFrom === sevenDayStartStr && soldTo === todayDateStr
      ? "7d"
      : soldFrom === thirtyDayStartStr && soldTo === todayDateStr
      ? "30d"
      : "custom";

  const currentFilters = {
    q: rawQuery,
    type: inventoryTypeFilter,
    channel: channelFilter,
    stock: stockFilter,
    movement: movementFilter,
    movementChannel: movementChannelFilter,
    reason: reasonFilter,
    aging: agingFilter,
    tab: activeTab,
    soldFrom,
    soldTo,
  };

  const offlineSalesOnlyRows = offlineSoldMovements.filter((row) =>
    isOfflineSaleRecord(row.movement_type, row.reason_key)
  );
  const offlineCorrectionRows = offlineSoldMovements.filter(
    (row) => !isOfflineSaleRecord(row.movement_type, row.reason_key)
  );
  const offlineSalesOnlyQty = offlineSalesOnlyRows.reduce(
    (sum, row) => sum + Number(row.sold_quantity ?? 0),
    0
  );
  const offlineCorrectionQty = offlineCorrectionRows.reduce(
    (sum, row) => sum + Number(row.sold_quantity ?? 0),
    0
  );

  const agingCsv = [
    ["bucket", "variant_count", "total_quantity", "total_weight_grams", "total_cost_value"],
    ...stockAging.map((row) => [
      row.bucket,
      String(row.variant_count ?? 0),
      String(row.total_quantity ?? 0),
      String(row.total_weight_grams ?? 0),
      String(row.total_cost_value ?? 0),
    ]),
  ]
    .map((cols) => cols.map(csvValue).join(","))
    .join("\n");

  const agingCsvHref = `data:text/csv;charset=utf-8,${encodeURIComponent(agingCsv)}`;

  const offlineSoldSummaryCsv = [
    [
      "product_name",
      "inventory_type",
      "movement_count",
      "sold_quantity",
      "sold_weight_grams",
      "estimated_revenue",
      "last_sold_at",
    ],
    ...offlineSoldByProduct.map((row) => [
      row.product_name,
      row.inventory_type ?? "",
      String(row.movement_count ?? 0),
      String(row.sold_quantity ?? 0),
      String(row.sold_weight_grams ?? 0),
      String(row.estimated_revenue ?? 0),
      formatDate(row.last_sold_at),
    ]),
  ]
    .map((cols) => cols.map(csvValue).join(","))
    .join("\n");

  const offlineSoldDetailsCsv = [
    [
      "date",
      "product_name",
      "inventory_type",
      "sku",
      "size",
      "color",
      "purity",
      "movement_type",
      "reason_key",
      "sold_quantity",
      "sold_weight_grams",
      "note",
    ],
    ...offlineSoldMovements.map((row) => [
      formatDate(row.created_at),
      row.product_name,
      row.inventory_type ?? "",
      row.sku ?? "",
      row.size ?? "",
      row.color_mn ?? row.color ?? "",
      row.purity_label ?? (row.purity_value ? String(row.purity_value) : ""),
      row.movement_type,
      row.reason_key ?? "",
      String(row.sold_quantity ?? 0),
      String(row.sold_weight_grams ?? 0),
      row.note ?? "",
    ]),
  ]
    .map((cols) => cols.map(csvValue).join(","))
    .join("\n");

  const offlineSoldSummaryCsvHref = `data:text/csv;charset=utf-8,${encodeURIComponent(offlineSoldSummaryCsv)}`;
  const offlineSoldDetailsCsvHref = `data:text/csv;charset=utf-8,${encodeURIComponent(offlineSoldDetailsCsv)}`;

  return (
    <div className="space-y-6">
      <div>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h1 className="text-2xl font-bold">Агуулахын нөөц</h1>
            <p className="text-sm text-muted-foreground mt-1">
              Жин болон ширхэгээр хянах нөөцийн хяналт. Вэб болон дэлгүүрийн нөөцийг тусад нь харуулна.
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

      <div className="flex items-center gap-2 border-b pb-2">
        <Link
          href={buildInventoryHref({ ...currentFilters, tab: "overview" })}
          className={`rounded-md px-3 py-1.5 text-sm ${
            activeTab === "overview"
              ? "bg-muted font-medium"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          Нөөцийн тойм
        </Link>
        <Link
          href={buildInventoryHref({ ...currentFilters, tab: "offline-sold" })}
          className={`rounded-md px-3 py-1.5 text-sm ${
            activeTab === "offline-sold"
              ? "bg-muted font-medium"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          Оффлайн борлуулалт
        </Link>
      </div>

      {activeTab === "overview" ? (
        <>

      <section className="rounded-lg border bg-card p-4 space-y-3">
        <FilterPresetsClient userId={session?.user?.id || "unknown"} />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Шүүлтүүр</h2>
          <Link href={buildInventoryHref({ q: "", type: "all", channel: "all", stock: "all", movement: "all", movementChannel: "all", reason: "all", aging: "all" })} className="text-sm text-muted-foreground hover:text-foreground">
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
          <input type="hidden" name="movementChannel" value={movementChannelFilter} />
          <input type="hidden" name="reason" value={reasonFilter} />
          <input type="hidden" name="aging" value={agingFilter} />
          <input type="hidden" name="tab" value={activeTab} />
          <input type="hidden" name="soldFrom" value={soldFrom} />
          <input type="hidden" name="soldTo" value={soldTo} />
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
              { key: "silver", label: "Мөнгө" },
              { key: "stone", label: "Чулуу" },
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
              { key: "offline", label: "Дэлгүүр" },
            ].map((item) => (
              <Link
                key={item.key}
                href={buildInventoryHref({ ...currentFilters, channel: item.key })}
                className={`rounded border px-2 py-1 ${channelFilter === item.key ? "bg-muted font-medium" : "hover:bg-muted"}`}
              >
                {item.label}
              </Link>
            ))}
            <Link
              href={buildInventoryHref({ ...currentFilters, movement: "order", reason: "all" })}
              className={`rounded border px-2 py-1 ${movementFilter === "order" ? "bg-muted font-medium" : "hover:bg-muted"}`}
            >
              Захиалгын хөдөлгөөн
            </Link>
          </div>

          <div className="flex flex-wrap gap-2">
            <span className="text-muted-foreground">Борлуулалтын суваг:</span>
            {[
              { key: "all", label: "Бүгд" },
              { key: "offline-sale", label: "Оффлайн борлуулалт" },
              { key: "online-sale", label: "Онлайн борлуулалт" },
            ].map((item) => (
              <Link
                key={item.key}
                href={buildInventoryHref({ ...currentFilters, movementChannel: item.key, movement: item.key === "all" ? currentFilters.movement : "order", reason: "all" })}
                className={`rounded border px-2 py-1 ${movementChannelFilter === item.key ? "bg-muted font-medium" : "hover:bg-muted"}`}
              >
                {item.label}
              </Link>
            ))}
          </div>

          <div className="flex flex-wrap gap-2">
            <span className="text-muted-foreground">Нөөцийн төлөв:</span>
            {[
              { key: "all", label: "Бүгд" },
              { key: "low", label: `Бага (<= төрөл тус бүрийн босго)` },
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

          <div className="flex flex-wrap gap-2">
            <span className="text-muted-foreground">Шалтгаанаар:</span>
            <Link
              href={buildInventoryHref({ ...currentFilters, reason: "all" })}
              className={`rounded border px-2 py-1 ${reasonFilter === "all" ? "bg-muted font-medium" : "hover:bg-muted"}`}
            >
              Бүгд
            </Link>
            {reasonFilter !== "all" ? (
              <span className="rounded border px-2 py-1 bg-muted">{reasonLabelMap[reasonFilter] ?? reasonFilter}</span>
            ) : null}
          </div>

          <div className="flex flex-wrap gap-2">
            <span className="text-muted-foreground">Насжилт:</span>
            {[
              { key: "all", label: "Бүгд" },
              { key: "0-30", label: "0-30" },
              { key: "31-60", label: "31-60" },
              { key: "61-90", label: "61-90" },
              { key: "90+", label: "90+" },
            ].map((item) => (
              <Link
                key={item.key}
                href={buildInventoryHref({ ...currentFilters, aging: item.key })}
                className={`rounded border px-2 py-1 ${agingFilter === item.key ? "bg-muted font-medium" : "hover:bg-muted"}`}
              >
                {item.label}
              </Link>
            ))}
          </div>

          <p className="text-xs text-muted-foreground">
            Бага нөөцийн босго: Алт {thresholdGold}, Гоёл {thresholdJewelry}, Шүр {thresholdCoral}, Бусад {thresholdOther}
          </p>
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
            Вэб: {formatInt(summary?.online_quantity)} | Дэлгүүр: {formatInt(summary?.offline_quantity)}
          </p>
        </div>
        <div className="rounded-lg border bg-card p-4">
          <p className="text-xs text-muted-foreground">Нийт нөөц (жин)</p>
          <p className="text-xl font-semibold mt-1">{formatGrams(summary?.total_weight_grams)}</p>
        </div>
        <div className="rounded-lg border bg-card p-4">
          <p className="text-xs text-muted-foreground">Зөвхөн оффлайн бараа</p>
          <p className="text-xl font-semibold mt-1">{formatInt(summary?.offline_only_product_count)}</p>
          <p className="text-xs text-muted-foreground mt-1">Вэб дээр харагдахгүй барааны тоо</p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-lg border bg-card p-4">
          <p className="text-xs text-muted-foreground">Захиалгад авсан вэбийн нөөц</p>
          <p className="text-xl font-semibold mt-1">{formatInt(totalReservedOnline)}</p>
          <p className="text-xs text-muted-foreground mt-1">Хүлээгдэж буй захиалгад урьдчилан авсан тоо</p>
        </div>
        <div className="rounded-lg border bg-card p-4">
          <p className="text-xs text-muted-foreground">Вэб дээр шууд зарах боломжтой</p>
          <p className="text-xl font-semibold mt-1">{formatInt(totalAvailableOnline)}</p>
          <p className="text-xs text-muted-foreground mt-1">Вэбийн нөөц - Захиалгад авсан</p>
        </div>
        <div className="rounded-lg border bg-card p-4">
          <p className="text-xs text-muted-foreground">Урьдчилсан авалт өндөртэй SKU</p>
          <p className="text-xl font-semibold mt-1">{formatInt(riskReservedCount)}</p>
          <p className="text-xs text-muted-foreground mt-1">Боломжит вэбийн нөөц ≤ тухайн төрлийн босго</p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="rounded-lg border bg-card p-4">
          <p className="text-xs text-muted-foreground">Оффлайн борлуулалт (жагсаалтын хугацаанд)</p>
          <p className="text-xl font-semibold mt-1">{formatInt(offlineSoldQty)}</p>
          <p className="text-xs text-muted-foreground mt-1">Inventory хөдөлгөөний `offline-sale` суваг</p>
        </div>
        <div className="rounded-lg border bg-card p-4">
          <p className="text-xs text-muted-foreground">Онлайн борлуулалт (жагсаалтын хугацаанд)</p>
          <p className="text-xl font-semibold mt-1">{formatInt(onlineSoldQty)}</p>
          <p className="text-xs text-muted-foreground mt-1">Inventory хөдөлгөөний `online-sale` суваг</p>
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

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <section className="rounded-lg border bg-card overflow-hidden">
          <div className="p-4 border-b">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-semibold">Хөдөлгөөний шалтгааны тойм</h2>
              {reasonFilter !== "all" ? (
                <Link
                  href={buildInventoryHref({ ...currentFilters, reason: "all" })}
                  className="text-xs rounded border px-2 py-1 hover:bg-muted"
                >
                  Шалтгаан цэвэрлэх
                </Link>
              ) : null}
            </div>
            <p className="text-xs text-muted-foreground mt-1">Тэмдэглэл дэх шалтгааны кодоор задлан тооцов</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/40">
                <tr>
                  <th className="text-left px-3 py-2 font-medium">Шалтгаан</th>
                  <th className="text-right px-3 py-2 font-medium">Хөдөлгөөн</th>
                  <th className="text-right px-3 py-2 font-medium">Ширхэг Δ</th>
                  <th className="text-right px-3 py-2 font-medium">Жин Δ</th>
                </tr>
              </thead>
              <tbody>
                {movementReasons.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-3 py-6 text-center text-muted-foreground">
                      Шалтгааны өгөгдөл алга байна.
                    </td>
                  </tr>
                ) : (
                  movementReasons.map((row) => (
                    <tr key={row.reason_key} className="border-t">
                      <td className="px-3 py-2">
                        <Link
                          href={buildInventoryHref({ ...currentFilters, reason: row.reason_key })}
                          className={`underline-offset-2 hover:underline ${reasonFilter === row.reason_key ? "font-medium" : ""}`}
                        >
                          {reasonLabelMap[row.reason_key] ?? row.reason_key}
                        </Link>
                      </td>
                      <td className="px-3 py-2 text-right">{formatInt(row.movement_count)}</td>
                      <td className={`px-3 py-2 text-right ${deltaTextClass(row.quantity_delta)}`}>
                        {formatSignedInt(row.quantity_delta)}
                      </td>
                      <td className={`px-3 py-2 text-right ${deltaTextClass(row.weight_delta_grams)}`}>
                        {formatSignedGrams(row.weight_delta_grams)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="rounded-lg border bg-card overflow-hidden">
          <div className="p-4 border-b">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold">Нөөцийн насжилт (сүүлийн хөдөлгөөнөөр)</h2>
              <div className="flex items-center gap-2">
                {agingFilter !== "all" ? (
                  <Link
                    href={buildInventoryHref({ ...currentFilters, aging: "all" })}
                    className="text-xs rounded border px-2 py-1 hover:bg-muted"
                  >
                    Насжилт цэвэрлэх
                  </Link>
                ) : null}
                <a
                  href={agingCsvHref}
                  download="inventory-aging.csv"
                  className="text-xs rounded border px-2 py-1 hover:bg-muted"
                >
                  CSV татах
                </a>
              </div>
            </div>
            <p className="text-xs text-muted-foreground mt-1">Олон хоног хөдөлгөөнгүй SKU-г эрт илрүүлнэ</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/40">
                <tr>
                  <th className="text-left px-3 py-2 font-medium">Насжилт</th>
                  <th className="text-right px-3 py-2 font-medium">SKU</th>
                  <th className="text-right px-3 py-2 font-medium">Нөөц</th>
                  <th className="text-right px-3 py-2 font-medium">Жин</th>
                  <th className="text-right px-3 py-2 font-medium">Өртөг</th>
                </tr>
              </thead>
              <tbody>
                {stockAging.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-3 py-6 text-center text-muted-foreground">
                      Насжилтын өгөгдөл алга байна.
                    </td>
                  </tr>
                ) : (
                  stockAging.map((row) => (
                    <tr key={row.bucket} className="border-t">
                      <td className="px-3 py-2">
                        <Link
                          href={buildInventoryHref({ ...currentFilters, aging: row.bucket })}
                          className={`underline-offset-2 hover:underline ${agingFilter === row.bucket ? "font-medium" : ""}`}
                        >
                          {agingLabelMap[row.bucket] ?? row.bucket}
                        </Link>
                      </td>
                      <td className="px-3 py-2 text-right">{formatInt(row.variant_count)}</td>
                      <td className="px-3 py-2 text-right">{formatInt(row.total_quantity)}</td>
                      <td className="px-3 py-2 text-right">{formatGrams(row.total_weight_grams)}</td>
                      <td className="px-3 py-2 text-right">{formatMoney(row.total_cost_value)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <Suspense fallback={<SectionSkeleton title="Урьдчилсан авалтын эрсдэлийн жагсаалт" rows={8} />}>
        <ReservedRiskSection
          rawQuery={rawQuery}
          inventoryTypeFilter={inventoryTypeFilter}
          channelFilter={channelFilter}
          agingFilter={agingFilter}
          thresholdGold={thresholdGold}
          thresholdJewelry={thresholdJewelry}
          thresholdCoral={thresholdCoral}
          thresholdOther={thresholdOther}
          canManageInventory={canManageInventory}
        />
      </Suspense>

      <section className="rounded-lg border bg-card overflow-hidden">
        <div className="p-4 border-b">
          <h2 className="font-semibold">Анхаарах нөөц (төрөл тус бүрийн босгоор)</h2>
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
                  const state = stockState(total, thresholdForType(row.inventory_type));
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
        </>
      ) : (
        <>
          <section className="rounded-lg border bg-card p-4 space-y-2">
            <h2 className="font-semibold">Оффлайн зарагдсан барааны тайлан</h2>
            <p className="text-sm text-muted-foreground">
              Дэлгүүр дээр зарагдсан (quantity delta сөрөг) бүх хөдөлгөөнийг нэгтгэн харуулна.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href={buildInventoryHref({ ...currentFilters, soldFrom: "", soldTo: "" })}
                className={`rounded border px-2 py-1 text-xs ${activeQuickRange === "all" ? "bg-muted font-medium" : "hover:bg-muted"}`}
              >
                Бүгд
              </Link>
              <Link
                href={buildInventoryHref({ ...currentFilters, soldFrom: todayDateStr, soldTo: todayDateStr })}
                className={`rounded border px-2 py-1 text-xs ${activeQuickRange === "today" ? "bg-muted font-medium" : "hover:bg-muted"}`}
              >
                Өнөөдөр
              </Link>
              <Link
                href={buildInventoryHref({ ...currentFilters, soldFrom: sevenDayStartStr, soldTo: todayDateStr })}
                className={`rounded border px-2 py-1 text-xs ${activeQuickRange === "7d" ? "bg-muted font-medium" : "hover:bg-muted"}`}
              >
                7 хоног
              </Link>
              <Link
                href={buildInventoryHref({ ...currentFilters, soldFrom: thirtyDayStartStr, soldTo: todayDateStr })}
                className={`rounded border px-2 py-1 text-xs ${activeQuickRange === "30d" ? "bg-muted font-medium" : "hover:bg-muted"}`}
              >
                30 хоног
              </Link>
            </div>
            <form method="GET" className="flex flex-wrap items-end gap-2 pt-1">
              <input type="hidden" name="q" value={rawQuery} />
              <input type="hidden" name="type" value={inventoryTypeFilter} />
              <input type="hidden" name="channel" value={channelFilter} />
              <input type="hidden" name="stock" value={stockFilter} />
              <input type="hidden" name="movement" value={movementFilter} />
              <input type="hidden" name="reason" value={reasonFilter} />
              <input type="hidden" name="aging" value={agingFilter} />
              <input type="hidden" name="tab" value="offline-sold" />

              <label className="text-xs text-muted-foreground">
                Эхлэх огноо
                <input
                  type="date"
                  name="soldFrom"
                  defaultValue={soldFrom}
                  className="mt-1 block h-9 rounded-md border bg-background px-2 text-sm"
                />
              </label>
              <label className="text-xs text-muted-foreground">
                Дуусах огноо
                <input
                  type="date"
                  name="soldTo"
                  defaultValue={soldTo}
                  className="mt-1 block h-9 rounded-md border bg-background px-2 text-sm"
                />
              </label>
              <button type="submit" className="h-9 rounded-md border px-3 text-sm hover:bg-muted">
                Шүүх
              </button>
              {(soldFrom || soldTo) && (
                <Link
                  href={buildInventoryHref({ ...currentFilters, soldFrom: "", soldTo: "" })}
                  className="h-9 inline-flex items-center rounded-md border px-3 text-sm hover:bg-muted"
                >
                  Огноо цэвэрлэх
                </Link>
              )}
            </form>
          </section>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-lg border bg-card p-4">
              <p className="text-xs text-muted-foreground">Өнөөдөр</p>
              <p className="text-xl font-semibold mt-1">{formatInt(offlineSoldPeriodStats?.sold_qty_today)}</p>
              <p className="text-xs text-muted-foreground mt-1">{formatMoney(offlineSoldPeriodStats?.sold_revenue_today)}</p>
            </div>
            <div className="rounded-lg border bg-card p-4">
              <p className="text-xs text-muted-foreground">Сүүлийн 7 хоног</p>
              <p className="text-xl font-semibold mt-1">{formatInt(offlineSoldPeriodStats?.sold_qty_7d)}</p>
              <p className="text-xs text-muted-foreground mt-1">{formatMoney(offlineSoldPeriodStats?.sold_revenue_7d)}</p>
            </div>
            <div className="rounded-lg border bg-card p-4">
              <p className="text-xs text-muted-foreground">Сүүлийн 30 хоног</p>
              <p className="text-xl font-semibold mt-1">{formatInt(offlineSoldPeriodStats?.sold_qty_30d)}</p>
              <p className="text-xs text-muted-foreground mt-1">{formatMoney(offlineSoldPeriodStats?.sold_revenue_30d)}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
            <div className="rounded-lg border bg-card p-4">
              <p className="text-xs text-muted-foreground">Оффлайн борлуулалтын мөр</p>
              <p className="text-xl font-semibold mt-1">{formatInt(offlineSoldSummary?.movement_count)}</p>
            </div>
            <div className="rounded-lg border bg-card p-4">
              <p className="text-xs text-muted-foreground">Зарагдсан ширхэг</p>
              <p className="text-xl font-semibold mt-1">{formatInt(offlineSoldSummary?.sold_quantity)}</p>
            </div>
            <div className="rounded-lg border bg-card p-4">
              <p className="text-xs text-muted-foreground">Зарагдсан жин</p>
              <p className="text-xl font-semibold mt-1">{formatGrams(offlineSoldSummary?.sold_weight_grams)}</p>
            </div>
            <div className="rounded-lg border bg-card p-4">
              <p className="text-xs text-muted-foreground">Тооцоолсон борлуулалтын дүн</p>
              <p className="text-xl font-semibold mt-1">{formatMoney(offlineSoldSummary?.estimated_revenue)}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-lg border bg-emerald-50/40 p-4">
              <p className="text-xs text-emerald-700">Борлуулалтын мөр (жинхэнэ sale)</p>
              <p className="text-xl font-semibold mt-1 text-emerald-700">{formatInt(offlineSalesOnlyRows.length)}</p>
              <p className="text-xs text-emerald-700/90 mt-1">Ширхэг: {formatInt(offlineSalesOnlyQty)}</p>
            </div>
            <div className="rounded-lg border bg-amber-50/60 p-4">
              <p className="text-xs text-amber-800">Тохируулга / залруулгын мөр</p>
              <p className="text-xl font-semibold mt-1 text-amber-800">{formatInt(offlineCorrectionRows.length)}</p>
              <p className="text-xs text-amber-800/90 mt-1">Ширхэг: {formatInt(offlineCorrectionQty)}</p>
            </div>
          </div>

          <section className="rounded-lg border bg-card overflow-hidden">
            <div className="p-4 border-b">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold">Бараагаар нэгтгэсэн дүн</h3>
                <a
                  href={offlineSoldSummaryCsvHref}
                  download="offline-sold-summary.csv"
                  className="text-xs rounded border px-2 py-1 hover:bg-muted"
                >
                  CSV татах
                </a>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted/40">
                  <tr>
                    <th className="text-left px-3 py-2 font-medium">Бараа</th>
                    <th className="text-left px-3 py-2 font-medium">Төрөл</th>
                    <th className="text-right px-3 py-2 font-medium">Ширхэг</th>
                    <th className="text-right px-3 py-2 font-medium">Жин</th>
                    <th className="text-right px-3 py-2 font-medium">Дүн</th>
                    <th className="text-left px-3 py-2 font-medium">Сүүлд зарагдсан</th>
                  </tr>
                </thead>
                <tbody>
                  {offlineSoldByProduct.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-3 py-6 text-center text-muted-foreground">
                        Оффлайн борлуулалтын бүртгэл алга байна.
                      </td>
                    </tr>
                  ) : (
                    offlineSoldByProduct.map((row) => (
                      <tr key={row.product_id} className="border-t">
                        <td className="px-3 py-2 font-medium">{row.product_name}</td>
                        <td className="px-3 py-2">{formatInventoryType(row.inventory_type)}</td>
                        <td className="px-3 py-2 text-right">{formatInt(row.sold_quantity)}</td>
                        <td className="px-3 py-2 text-right">{formatGrams(row.sold_weight_grams)}</td>
                        <td className="px-3 py-2 text-right">{formatMoney(row.estimated_revenue)}</td>
                        <td className="px-3 py-2 whitespace-nowrap">{formatDate(row.last_sold_at)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className="rounded-lg border bg-card overflow-hidden">
            <div className="p-4 border-b">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold">Дэлгэрэнгүй мөрүүд</h3>
                <a
                  href={offlineSoldDetailsCsvHref}
                  download="offline-sold-details.csv"
                  className="text-xs rounded border px-2 py-1 hover:bg-muted"
                >
                  CSV татах
                </a>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted/40">
                  <tr>
                    <th className="text-left px-3 py-2 font-medium">Огноо</th>
                    <th className="text-left px-3 py-2 font-medium">Ангилал</th>
                    <th className="text-left px-3 py-2 font-medium">Бараа</th>
                    <th className="text-left px-3 py-2 font-medium">Хувилбар</th>
                    <th className="text-right px-3 py-2 font-medium">Зарагдсан тоо</th>
                    <th className="text-right px-3 py-2 font-medium">Жин</th>
                    <th className="text-left px-3 py-2 font-medium">Тайлбар</th>
                  </tr>
                </thead>
                <tbody>
                  {offlineSoldMovements.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-3 py-6 text-center text-muted-foreground">
                        Дэлгэрэнгүй оффлайн борлуулалтын мөр олдсонгүй.
                      </td>
                    </tr>
                  ) : (
                    offlineSoldMovements.map((row) => {
                      const isSaleLike = isOfflineSaleRecord(row.movement_type, row.reason_key);
                      const variantMeta = [
                        row.sku ? `SKU: ${row.sku}` : null,
                        row.size ? `Хэмжээ: ${row.size}` : null,
                        (row.color_mn ?? row.color)
                          ? `Өнгө: ${row.color_mn ?? row.color}`
                          : null,
                        row.purity_label ?? (row.purity_value ? `Сорьц: ${row.purity_value}` : null),
                      ]
                        .filter(Boolean)
                        .join(" | ");

                      return (
                        <tr key={row.id} className="border-t align-top">
                          <td className="px-3 py-2 whitespace-nowrap">{formatDate(row.created_at)}</td>
                          <td className="px-3 py-2">
                            <span
                              className={`inline-flex items-center rounded px-2 py-0.5 text-xs ${
                                isSaleLike
                                  ? "bg-emerald-100 text-emerald-700"
                                  : "bg-amber-100 text-amber-700"
                              }`}
                            >
                              {isSaleLike ? "Борлуулалт" : "Тохируулга"}
                            </span>
                          </td>
                          <td className="px-3 py-2">
                            <div className="font-medium">{row.product_name}</div>
                            <div className="text-xs text-muted-foreground">{formatInventoryType(row.inventory_type)}</div>
                          </td>
                          <td className="px-3 py-2 text-xs text-muted-foreground">{variantMeta || "-"}</td>
                          <td className="px-3 py-2 text-right font-medium">{formatInt(row.sold_quantity)}</td>
                          <td className="px-3 py-2 text-right">{formatGrams(row.sold_weight_grams)}</td>
                          <td className="px-3 py-2">
                            <div className="text-xs text-muted-foreground">{formatMovementType(row.movement_type)}</div>
                            <div className="text-xs text-muted-foreground">
                              {reasonLabelMap[row.reason_key ?? ""] ?? row.reason_key ?? ""}
                            </div>
                            {row.note ? <div className="mt-0.5">{row.note}</div> : <span className="text-muted-foreground">-</span>}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
