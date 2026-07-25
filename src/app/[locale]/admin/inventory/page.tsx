import { db } from "@/lib/db";
import { sql } from "drizzle-orm";
import { Link } from "@/i18n/routing";

export const dynamic = "force-dynamic";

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

export default async function InventoryPage() {
  const [summaryResult, byMaterialResult, movementsResult] = await Promise.all([
    db.execute(sql`
      SELECT
        SUM(pv.online_stock)::int AS online_quantity,
        SUM(pv.offline_stock)::int AS offline_quantity,
        SUM((pv.online_stock + pv.offline_stock))::int AS total_quantity,
        COALESCE(SUM(pv.total_weight_grams), 0)::numeric(12,3) AS total_weight_grams,
        COUNT(DISTINCT p.id)::int AS product_count,
        COUNT(DISTINCT CASE WHEN p.is_online = false THEN p.id END)::int AS offline_only_product_count
      FROM product_variants pv
      JOIN products p ON p.id = pv.product_id
      WHERE p.active = true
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
      GROUP BY 1, 2, 3, 4
      ORDER BY 1 ASC, 3 DESC NULLS LAST
      LIMIT 200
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
      ORDER BY im.created_at DESC
      LIMIT 40
    `),
  ]);

  const summary = (summaryResult.rows?.[0] ?? null) as
    | {
        online_quantity: number | string | null;
        offline_quantity: number | string | null;
        total_quantity: number | string | null;
        total_weight_grams: number | string | null;
        product_count: number | string | null;
        offline_only_product_count: number | string | null;
      }
    | null;

  const byMaterial = byMaterialResult.rows as Array<{
    material: string | null;
    inventory_type: string | null;
    purity_value: number | null;
    purity_label: string | null;
    total_quantity: number | string | null;
    total_weight_grams: number | string | null;
  }>;

  const movements = movementsResult.rows as Array<{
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
  }>;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Агуулахын нөөц</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Жин болон ширхэгээр хянах нөөцийн хяналт. Онлайн болон оффлайн нөөцийг тусад нь харуулна.
        </p>
        <div className="mt-3">
          <Link
            href="/admin/inventory/cycle-count"
            className="inline-flex items-center rounded-md border px-3 py-1.5 text-sm hover:bg-muted"
          >
            Cycle Count Reconcile
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        <div className="rounded-lg border bg-card p-4">
          <p className="text-xs text-muted-foreground">Нийт бүтээгдэхүүн</p>
          <p className="text-xl font-semibold mt-1">{formatInt(summary?.product_count)}</p>
        </div>
        <div className="rounded-lg border bg-card p-4">
          <p className="text-xs text-muted-foreground">Нийт нөөц (ширхэг)</p>
          <p className="text-xl font-semibold mt-1">{formatInt(summary?.total_quantity)}</p>
        </div>
        <div className="rounded-lg border bg-card p-4">
          <p className="text-xs text-muted-foreground">Нийт нөөц (жин)</p>
          <p className="text-xl font-semibold mt-1">{formatGrams(summary?.total_weight_grams)}</p>
        </div>
        <div className="rounded-lg border bg-card p-4">
          <p className="text-xs text-muted-foreground">Зөвхөн оффлайн бараа</p>
          <p className="text-xl font-semibold mt-1">{formatInt(summary?.offline_only_product_count)}</p>
        </div>
      </div>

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
                    <td className="px-3 py-2">{row.inventory_type ?? "-"}</td>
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
                    <td className="px-3 py-2">{m.movement_type}</td>
                    <td className="px-3 py-2 text-right">{formatInt(m.quantity_delta)}</td>
                    <td className="px-3 py-2 text-right">{formatGrams(m.weight_delta_grams)}</td>
                    <td className="px-3 py-2">
                      <div>{m.channel}</div>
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
