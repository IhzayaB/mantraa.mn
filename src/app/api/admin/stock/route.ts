import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { inventoryMovements, productVariants } from "@/lib/db/schema";
import { inArray } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { hasAdminPermission } from "@/lib/admin-permissions";

type StockUpdateInput = {
  id?: string;
  mode?: "set" | "delta";
  stock?: number;
  onlineStock?: number;
  offlineStock?: number;
  totalWeightGrams?: number;
  quantityDelta?: number;
  onlineDelta?: number;
  offlineDelta?: number;
  weightDeltaGrams?: number;
  reasonCode?: string;
  movementType?: "stock_in" | "stock_out" | "adjustment" | "order" | "return";
  channel?: string;
  note?: string;
};

type NormalizedUpdate = {
  id: string;
  mode: "set" | "delta";
  stock?: number;
  onlineStock?: number;
  offlineStock?: number;
  totalWeightGrams?: number;
  quantityDelta?: number;
  onlineDelta?: number;
  offlineDelta?: number;
  weightDeltaGrams?: number;
  reasonCode?: string;
  movementType: "stock_in" | "stock_out" | "adjustment" | "order" | "return";
  channel: string;
  note: string | null;
};

function toNonNegativeInt(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  if (value < 0) return undefined;
  return Math.floor(value);
}

function toNonNegativeDecimal(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  if (value < 0) return undefined;
  return Number(value.toFixed(3));
}

function toInt(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  return Math.trunc(value);
}

function toDecimalNumber(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  return Number(value.toFixed(3));
}

export async function PATCH(req: NextRequest) {
  try {
    const session = await auth();
    if (!hasAdminPermission(session, "stock.write")) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const createdByUserId = session?.user?.id ?? null;

    const { updates } = await req.json();
    if (!Array.isArray(updates) || updates.length === 0) {
      return NextResponse.json({ error: "Invalid or empty data" }, { status: 400 });
    }

    if (updates.length > 500) {
      return NextResponse.json({ error: "Хэт олон шинэчлэлт (дээд тал нь 500)" }, { status: 400 });
    }

    // Normalize entries while supporting legacy stock-only updates.
    const validUpdates = (updates as StockUpdateInput[])
      .map((u) => {
        if (!u?.id) return null;

        const mode = u.mode === "delta" ? "delta" : "set";

        const channel =
          typeof u.channel === "string" && u.channel.trim().length > 0
            ? u.channel.trim().slice(0, 20)
            : "manual";

        const note =
          typeof u.note === "string" && u.note.trim().length > 0
            ? u.note.trim().slice(0, 400)
            : null;

        const reasonCode =
          typeof u.reasonCode === "string" && u.reasonCode.trim().length > 0
            ? u.reasonCode.trim().slice(0, 50)
            : undefined;

        if (mode === "delta") {
          const quantityDelta = toInt(u.quantityDelta);
          const onlineDelta = toInt(u.onlineDelta);
          const offlineDelta = toInt(u.offlineDelta);
          const weightDeltaGrams = toDecimalNumber(u.weightDeltaGrams);

          const hasAnyDelta =
            quantityDelta !== undefined ||
            onlineDelta !== undefined ||
            offlineDelta !== undefined ||
            weightDeltaGrams !== undefined;

          if (!hasAnyDelta) return null;

          return {
            id: u.id,
            mode,
            quantityDelta,
            onlineDelta,
            offlineDelta,
            weightDeltaGrams,
            reasonCode,
            movementType: u.movementType ?? "adjustment",
            channel,
            note,
          } satisfies NormalizedUpdate;
        }

        const normalizedStock = toNonNegativeInt(u.stock);
        const normalizedOnline = toNonNegativeInt(u.onlineStock);
        const normalizedOffline = toNonNegativeInt(u.offlineStock);
        const normalizedWeight = toNonNegativeDecimal(u.totalWeightGrams);

        const hasAnyUpdate =
          normalizedStock !== undefined ||
          normalizedOnline !== undefined ||
          normalizedOffline !== undefined ||
          normalizedWeight !== undefined;

        if (!hasAnyUpdate) return null;

        return {
          id: u.id,
          mode,
          stock: normalizedStock,
          onlineStock:
            normalizedOnline !== undefined ? normalizedOnline : normalizedStock,
          offlineStock: normalizedOffline,
          totalWeightGrams: normalizedWeight,
          reasonCode,
          movementType: u.movementType ?? "adjustment",
          channel,
          note,
        } satisfies NormalizedUpdate;
      })
      .filter((u): u is NonNullable<typeof u> => !!u);

    if (validUpdates.length === 0) {
      return NextResponse.json({ success: true, count: 0 });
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

    const { updatedCount, skippedCount } = await runInTransaction(async (tx) => {
      const ids = validUpdates.map((u) => u.id);
      const existingVariants = await tx.query.productVariants.findMany({
        where: inArray(productVariants.id, ids),
        columns: {
          id: true,
          productId: true,
          stock: true,
          onlineStock: true,
          reservedOnlineStock: true,
          offlineStock: true,
          totalWeightGrams: true,
        },
      });

      const existingById = new Map(existingVariants.map((v) => [v.id, v]));
      const updatesForExisting = validUpdates.filter((u) => existingById.has(u.id));
      const movementRows: Array<{
        productId: string;
        variantId: string;
        movementType: "stock_in" | "stock_out" | "adjustment" | "order" | "return";
        quantityDelta: number;
        weightDeltaGrams: string;
        channel: string;
        note: string | null;
        createdBy: string | null;
      }> = [];

      for (const update of updatesForExisting) {
        const existing = existingById.get(update.id);
        if (!existing) continue;

        const oldStock = existing.stock ?? 0;
        const oldOnline = existing.onlineStock ?? oldStock;
        const oldReservedOnline = existing.reservedOnlineStock ?? 0;
        const oldOffline = existing.offlineStock ?? 0;
        const oldWeight = Number(existing.totalWeightGrams ?? 0);

        let nextOnline = oldOnline;
        let nextOffline = oldOffline;
        let nextWeight = oldWeight;
        let nextStock = oldStock;

        if (update.mode === "delta") {
          const onlineDelta = update.onlineDelta ?? update.quantityDelta ?? 0;
          const offlineDelta = update.offlineDelta ?? 0;
          const weightDelta = update.weightDeltaGrams ?? 0;

          nextOnline = oldOnline + onlineDelta;
          nextOffline = oldOffline + offlineDelta;
          nextWeight = Number((oldWeight + weightDelta).toFixed(3));
          nextStock = nextOnline;
        } else {
          nextStock = update.stock ?? oldStock;
          nextOnline = update.onlineStock ?? nextStock;
          nextOffline = update.offlineStock ?? oldOffline;
          nextWeight =
            update.totalWeightGrams !== undefined
              ? Number(update.totalWeightGrams)
              : oldWeight;
        }

        if (nextOnline < 0 || nextOffline < 0 || nextWeight < 0 || nextStock < 0) {
          throw new Error("Сөрөг нөөц эсвэл жин хадгалах боломжгүй");
        }

        if (nextOnline < oldReservedOnline) {
          throw new Error("Reserved хэмжээнээс бага онлайн нөөц тохируулах боломжгүй");
        }

        await tx
          .update(productVariants)
          .set({
            stock: nextStock,
            onlineStock: nextOnline,
            offlineStock: nextOffline,
            totalWeightGrams: nextWeight.toFixed(3),
          })
          .where(inArray(productVariants.id, [existing.id]));

        const quantityDelta = nextOnline + nextOffline - (oldOnline + oldOffline);
        const weightDelta = Number((nextWeight - oldWeight).toFixed(3));

        if (quantityDelta !== 0 || weightDelta !== 0) {
          movementRows.push({
            productId: existing.productId,
            variantId: existing.id,
            movementType: update.movementType,
            quantityDelta,
            weightDeltaGrams: weightDelta.toFixed(3),
            channel: update.channel,
            note: update.reasonCode
              ? `${update.reasonCode}${update.note ? `: ${update.note}` : ""}`
              : update.note,
            createdBy: createdByUserId,
          });
        }
      }

      if (movementRows.length > 0) {
        await tx.insert(inventoryMovements).values(movementRows);
      }

      return {
        updatedCount: updatesForExisting.length,
        skippedCount: validUpdates.length - updatesForExisting.length,
      };
    });

    await logAudit({
      session,
      action: "update",
      entity: "stock",
      summary:
        skippedCount > 0
          ? `${updatedCount} хувилбар шинэчлэв, ${skippedCount} олдсонгүй`
          : `${updatedCount} хувилбарын үлдэгдэл шинэчлэв`,
    });

    return NextResponse.json({
      success: true,
      count: updatedCount,
      skipped: skippedCount,
    });
  } catch (error) {
    console.error("Bulk stock update error:", error);
    const message = error instanceof Error ? error.message : "Failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
