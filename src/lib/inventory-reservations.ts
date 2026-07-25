import { sql } from "drizzle-orm";
import { sqlRows } from "@/lib/db";

const COMMIT_STATUSES = new Set(["paid", "processing", "shipped", "delivered"]);

type TxLike = {
  execute: typeof sql extends never ? never : (query: ReturnType<typeof sql>) => Promise<unknown>;
};

type VariantQuantity = {
  variantId: string;
  quantity: number;
};

function normalizeVariantQuantities(items: VariantQuantity[]): VariantQuantity[] {
  const map = new Map<string, number>();
  for (const item of items) {
    if (!item.variantId || !Number.isFinite(item.quantity) || item.quantity <= 0) {
      continue;
    }
    map.set(item.variantId, (map.get(item.variantId) ?? 0) + Math.floor(item.quantity));
  }
  return Array.from(map.entries()).map(([variantId, quantity]) => ({
    variantId,
    quantity,
  }));
}

async function reserveVariant(tx: TxLike, variantId: string, quantity: number) {
  const result = await tx.execute(sql`
    UPDATE product_variants
    SET reserved_online_stock = reserved_online_stock + ${quantity}
    WHERE id = ${variantId}
      AND (online_stock - reserved_online_stock) >= ${quantity}
    RETURNING id
  `);
  if (sqlRows(result).length === 0) {
    throw new Error("Онлайн нөөц хүрэлцэхгүй байна");
  }
}

async function releaseVariantReservation(tx: TxLike, variantId: string, quantity: number) {
  const result = await tx.execute(sql`
    UPDATE product_variants
    SET reserved_online_stock = GREATEST(reserved_online_stock - ${quantity}, 0)
    WHERE id = ${variantId}
    RETURNING id
  `);
  if (sqlRows(result).length === 0) {
    throw new Error("Нөөцийн хувилбар олдсонгүй");
  }
}

async function commitVariantReservation(tx: TxLike, variantId: string, quantity: number) {
  const result = await tx.execute(sql`
    UPDATE product_variants
    SET
      reserved_online_stock = reserved_online_stock - ${quantity},
      online_stock = online_stock - ${quantity},
      stock = online_stock - ${quantity}
    WHERE id = ${variantId}
      AND reserved_online_stock >= ${quantity}
      AND online_stock >= ${quantity}
    RETURNING id
  `);
  if (sqlRows(result).length === 0) {
    throw new Error("Нөөц commit хийхэд алдаа гарлаа");
  }
}

export async function reserveOnlineStockForOrder(
  tx: TxLike,
  items: VariantQuantity[]
) {
  const grouped = normalizeVariantQuantities(items);
  for (const item of grouped) {
    await reserveVariant(tx, item.variantId, item.quantity);
  }
  return grouped;
}

export async function getOrderVariantQuantities(
  tx: TxLike,
  orderId: string
): Promise<VariantQuantity[]> {
  const result = await tx.execute(sql`
    SELECT variant_id, SUM(quantity)::int AS quantity
    FROM order_items
    WHERE order_id = ${orderId}
      AND variant_id IS NOT NULL
    GROUP BY variant_id
  `);

  return sqlRows<{ variant_id: string; quantity: number }>(result)
    .filter((r) => !!r.variant_id && Number.isFinite(Number(r.quantity)))
    .map((r) => ({
      variantId: r.variant_id,
      quantity: Math.max(0, Math.floor(Number(r.quantity))),
    }))
    .filter((r) => r.quantity > 0);
}

export async function applyOrderReservationTransition(
  tx: TxLike,
  orderId: string,
  fromStatus: string,
  toStatus: string
) {
  if (fromStatus === toStatus) {
    return { action: "none" as const, affectedVariants: 0 };
  }

  const quantities = await getOrderVariantQuantities(tx, orderId);
  if (quantities.length === 0) {
    return { action: "none" as const, affectedVariants: 0 };
  }

  if (fromStatus === "pending" && COMMIT_STATUSES.has(toStatus)) {
    for (const item of quantities) {
      await commitVariantReservation(tx, item.variantId, item.quantity);
    }
    return { action: "commit" as const, affectedVariants: quantities.length };
  }

  if (fromStatus === "pending" && toStatus === "cancelled") {
    for (const item of quantities) {
      await releaseVariantReservation(tx, item.variantId, item.quantity);
    }
    return { action: "release" as const, affectedVariants: quantities.length };
  }

  return { action: "none" as const, affectedVariants: 0 };
}
