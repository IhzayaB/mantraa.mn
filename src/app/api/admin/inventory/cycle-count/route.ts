import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { db, sqlRows } from "@/lib/db";
import { inventoryMovements, productVariants } from "@/lib/db/schema";
import { eq, inArray, sql } from "drizzle-orm";
import { logAudit } from "@/lib/audit";

type CountEntry = {
  variantId: string;
  countedOnlineStock?: number;
  countedOfflineStock?: number;
  countedWeightGrams?: number;
  note?: string;
};

function toNonNegativeInt(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  if (value < 0) return undefined;
  return Math.floor(value);
}

function toNonNegativeWeight(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  if (value < 0) return undefined;
  return Number(value.toFixed(3));
}

export async function GET(req: NextRequest) {
  try {
    const session = await auth();
    if (!session || session.user?.role !== "admin") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const limitRaw = req.nextUrl.searchParams.get("limit");
    const limit = Math.min(Math.max(Number(limitRaw ?? 100), 1), 500);

    const result = await db.execute(sql`
      SELECT
        pv.id AS variant_id,
        pv.product_id,
        p.name_mn AS product_name,
        pv.size,
        pv.color_mn,
        pv.online_stock,
        pv.reserved_online_stock,
        pv.offline_stock,
        pv.total_weight_grams,
        pv.purity_value,
        pv.purity_label
      FROM product_variants pv
      JOIN products p ON p.id = pv.product_id
      WHERE p.active = true
      ORDER BY p.name_mn ASC, pv.size ASC NULLS LAST
      LIMIT ${limit}
    `);

    return NextResponse.json({
      variants: sqlRows(result),
      limit,
    });
  } catch (error) {
    console.error("Cycle count load error:", error);
    return NextResponse.json({ error: "Failed to load cycle count data" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await auth();
    if (!session || session.user?.role !== "admin") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await req.json();
    const apply = body?.apply === true;
    const entries = Array.isArray(body?.entries) ? (body.entries as CountEntry[]) : [];

    if (entries.length === 0) {
      return NextResponse.json({ error: "entries хоосон байна" }, { status: 400 });
    }

    if (entries.length > 500) {
      return NextResponse.json({ error: "Хэт олон мөр (дээд тал нь 500)" }, { status: 400 });
    }

    const normalizedEntries = entries
      .map((e) => ({
        variantId: typeof e.variantId === "string" ? e.variantId : "",
        countedOnlineStock: toNonNegativeInt(e.countedOnlineStock),
        countedOfflineStock: toNonNegativeInt(e.countedOfflineStock),
        countedWeightGrams: toNonNegativeWeight(e.countedWeightGrams),
        note:
          typeof e.note === "string" && e.note.trim().length > 0
            ? e.note.trim().slice(0, 300)
            : null,
      }))
      .filter((e) => !!e.variantId);

    if (normalizedEntries.length === 0) {
      return NextResponse.json({ error: "Зөв мөр олдсонгүй" }, { status: 400 });
    }

    const variantIds = normalizedEntries.map((e) => e.variantId);
    const variants = await db.query.productVariants.findMany({
      where: inArray(productVariants.id, variantIds),
      columns: {
        id: true,
        productId: true,
        onlineStock: true,
        reservedOnlineStock: true,
        offlineStock: true,
        totalWeightGrams: true,
      },
    });

    const variantById = new Map(variants.map((v) => [v.id, v]));

    const diffs = normalizedEntries
      .map((entry) => {
        const variant = variantById.get(entry.variantId);
        if (!variant) return null;

        const currentOnline = variant.onlineStock ?? 0;
        const currentOffline = variant.offlineStock ?? 0;
        const currentWeight = Number(variant.totalWeightGrams ?? 0);

        const nextOnline = entry.countedOnlineStock ?? currentOnline;
        const nextOffline = entry.countedOfflineStock ?? currentOffline;
        const nextWeight = entry.countedWeightGrams ?? currentWeight;

        const onlineDelta = nextOnline - currentOnline;
        const offlineDelta = nextOffline - currentOffline;
        const quantityDelta = onlineDelta + offlineDelta;
        const weightDelta = Number((nextWeight - currentWeight).toFixed(3));

        return {
          variantId: variant.id,
          productId: variant.productId,
          currentOnline,
          currentOffline,
          currentWeight,
          reservedOnlineStock: variant.reservedOnlineStock ?? 0,
          nextOnline,
          nextOffline,
          nextWeight,
          onlineDelta,
          offlineDelta,
          quantityDelta,
          weightDelta,
          note: entry.note,
          hasChange: onlineDelta !== 0 || offlineDelta !== 0 || weightDelta !== 0,
        };
      })
      .filter((d): d is NonNullable<typeof d> => !!d);

    const changed = diffs.filter((d) => d.hasChange);

    const summary = {
      totalRows: diffs.length,
      changedRows: changed.length,
      quantityDeltaTotal: changed.reduce((sum, d) => sum + d.quantityDelta, 0),
      weightDeltaTotal: Number(
        changed.reduce((sum, d) => sum + d.weightDelta, 0).toFixed(3)
      ),
    };

    if (!apply) {
      // Surface reservation violations early so the caller sees them before apply.
      const warnings = changed
        .filter((d) => d.nextOnline < d.reservedOnlineStock)
        .map((d) => ({
          variantId: d.variantId,
          reason: `reserved-ээс бага онлайн нөөц: reserved ${d.reservedOnlineStock}, counted online ${d.nextOnline}`,
        }));

      return NextResponse.json({
        preview: true,
        summary,
        diffs: changed,
        ...(warnings.length > 0 ? { warnings } : {}),
      });
    }

    if (changed.length === 0) {
      return NextResponse.json({ success: true, summary, applied: 0 });
    }

    for (const d of changed) {
      if (d.nextOnline < d.reservedOnlineStock) {
        return NextResponse.json(
          {
            error: `reserved-ээс бага онлайн нөөц тохируулах боломжгүй: ${d.variantId}`,
          },
          { status: 400 }
        );
      }
    }

    const runInTransaction = async <T>(
      fn: (tx: typeof db) => Promise<T>
    ): Promise<T> => {
      const maybeDbWithTransaction = db as typeof db & {
        transaction?: (cb: (tx: typeof db) => Promise<T>) => Promise<T>;
      };
      if (typeof maybeDbWithTransaction.transaction === "function") {
        return maybeDbWithTransaction.transaction(fn);
      }
      return fn(db);
    };

    await runInTransaction(async (tx) => {
      for (const d of changed) {
        await tx
          .update(productVariants)
          .set({
            onlineStock: d.nextOnline,
            stock: d.nextOnline,
            offlineStock: d.nextOffline,
            totalWeightGrams: d.nextWeight.toFixed(3),
          })
          .where(eq(productVariants.id, d.variantId));
      }

      await tx.insert(inventoryMovements).values(
        changed.map((d) => ({
          productId: d.productId,
          variantId: d.variantId,
          movementType: "adjustment" as const,
          quantityDelta: d.quantityDelta,
          weightDeltaGrams: d.weightDelta.toFixed(3),
          channel: "cycle-count",
          note: d.note ? `cycle_count: ${d.note}` : "cycle_count",
          createdBy: session.user?.id ?? null,
        }))
      );
    });

    await logAudit({
      session,
      action: "update",
      entity: "stock",
      summary: `Cycle count reconcile: ${changed.length} мөр шинэчлэв`,
      details: {
        changedRows: changed.length,
        quantityDeltaTotal: summary.quantityDeltaTotal,
        weightDeltaTotal: summary.weightDeltaTotal,
      },
    });

    return NextResponse.json({ success: true, applied: changed.length, summary });
  } catch (error) {
    console.error("Cycle count apply error:", error);
    const message = error instanceof Error ? error.message : "Failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
