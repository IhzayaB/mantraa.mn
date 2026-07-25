import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { db, sqlRows } from "@/lib/db";
import { sql } from "drizzle-orm";

function toPositiveInt(value: string | null, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return parsed;
}

function toPositiveNumber(value: string | null): number | null {
  if (!value) return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return parsed;
}

export async function GET(req: NextRequest) {
  try {
    const session = await auth();
    if (!session || session.user?.role !== "admin") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const days = toPositiveInt(req.nextUrl.searchParams.get("days"), 30);
    const movementLimit = Math.min(
      toPositiveInt(req.nextUrl.searchParams.get("movementLimit"), 100),
      500
    );
    const valuationPricePerGram = toPositiveNumber(
      req.nextUrl.searchParams.get("valuationPricePerGram")
    );

    const [stockByMaterialPurity, stockChannelSummary, movementHistory] =
      await Promise.all([
        db.execute(sql`
          SELECT
            COALESCE(p.material_mn, p.material, 'Тодорхойгүй') AS material,
            p.inventory_type,
            pv.purity_value,
            pv.purity_label,
            SUM(pv.online_stock)::int AS online_quantity,
            SUM(pv.offline_stock)::int AS offline_quantity,
            SUM((pv.online_stock + pv.offline_stock))::int AS total_quantity,
            COALESCE(SUM(pv.total_weight_grams), 0)::numeric(12,3) AS total_weight_grams
          FROM product_variants pv
          JOIN products p ON p.id = pv.product_id
          WHERE p.active = true
          GROUP BY 1, 2, 3, 4
          ORDER BY 1 ASC, 3 DESC NULLS LAST
        `),
        db.execute(sql`
          SELECT
            SUM(pv.online_stock)::int AS online_quantity,
            SUM(pv.offline_stock)::int AS offline_quantity,
            SUM((pv.online_stock + pv.offline_stock))::int AS total_quantity,
            COALESCE(SUM(pv.total_weight_grams), 0)::numeric(12,3) AS total_weight_grams,
            COUNT(DISTINCT p.id)::int AS product_count,
            COUNT(DISTINCT CASE WHEN p.is_online = true THEN p.id END)::int AS online_product_count,
            COUNT(DISTINCT CASE WHEN p.is_online = false THEN p.id END)::int AS offline_only_product_count
          FROM product_variants pv
          JOIN products p ON p.id = pv.product_id
          WHERE p.active = true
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
            p.material_mn,
            pv.purity_value,
            pv.purity_label,
            pv.size,
            pv.color_mn,
            u.name AS created_by_name
          FROM inventory_movements im
          JOIN products p ON p.id = im.product_id
          JOIN product_variants pv ON pv.id = im.variant_id
          LEFT JOIN users u ON u.id = im.created_by
          WHERE im.created_at >= now() - (${days} * INTERVAL '1 day')
          ORDER BY im.created_at DESC
          LIMIT ${movementLimit}
        `),
      ]);

    let valuation: {
      valuationPricePerGram: number;
      totalWeightGrams: number;
      estimatedValue: number;
      currency: string;
      calculatedAt: string;
    } | null = null;

    if (valuationPricePerGram !== null) {
      const channelRows = sqlRows<{
        total_weight_grams: string | number | null;
      }>(stockChannelSummary);
      const totalWeight = Number(channelRows[0]?.total_weight_grams ?? 0);
      const estimatedValue = Number((totalWeight * valuationPricePerGram).toFixed(2));
      valuation = {
        valuationPricePerGram,
        totalWeightGrams: totalWeight,
        estimatedValue,
        currency: "MNT",
        calculatedAt: new Date().toISOString(),
      };
    }

    return NextResponse.json({
      stockByMaterialPurity: sqlRows(stockByMaterialPurity),
      stockChannelSummary: sqlRows(stockChannelSummary)[0] ?? null,
      movementHistory: sqlRows(movementHistory),
      meta: {
        days,
        movementLimit,
      },
      valuation,
    });
  } catch (error) {
    console.error("Inventory reports error:", error);
    return NextResponse.json({ error: "Failed to load reports" }, { status: 500 });
  }
}
