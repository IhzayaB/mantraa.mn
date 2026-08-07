import { sql } from "drizzle-orm";
import { sqlRows } from "@/lib/db";

const COMMIT_STATUSES = new Set(["paid", "processing", "shipped", "delivered"]);

type TxLike = {
  execute: typeof sql extends never ? never : (query: ReturnType<typeof sql>) => Promise<unknown>;
};

type VariantQuantity = {
  productId: string;
  variantId: string;
  quantity: number;
};

function normalizeVariantQuantities(items: VariantQuantity[]): VariantQuantity[] {
  const map = new Map<string, { productId: string; quantity: number }>();
  for (const item of items) {
    if (!item.productId || !item.variantId || !Number.isFinite(item.quantity) || item.quantity <= 0) {
      continue;
    }
    const prev = map.get(item.variantId);
    map.set(item.variantId, {
      productId: prev?.productId ?? item.productId,
      quantity: (prev?.quantity ?? 0) + Math.floor(item.quantity),
    });
  }
  return Array.from(map.entries()).map(([variantId, entry]) => ({
    productId: entry.productId,
    variantId,
    quantity: entry.quantity,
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
  const grouped = normalizeVariantQuantities(items.map((item) => ({
    productId: item.productId,
    variantId: item.variantId,
    quantity: item.quantity,
  })));
  for (const item of grouped) {
    await reserveVariant(tx, item.variantId, item.quantity);
  }
  return grouped.map(({ variantId, quantity }) => ({ variantId, quantity }));
}

export async function getOrderVariantQuantities(
  tx: TxLike,
  orderId: string
): Promise<VariantQuantity[]> {
  const result = await tx.execute(sql`
    SELECT product_id, variant_id, SUM(quantity)::int AS quantity
    FROM order_items
    WHERE order_id = ${orderId}
      AND variant_id IS NOT NULL
      AND product_id IS NOT NULL
    GROUP BY product_id, variant_id
  `);

  return sqlRows<{ product_id: string; variant_id: string; quantity: number }>(result)
    .filter((r) => !!r.product_id && !!r.variant_id && Number.isFinite(Number(r.quantity)))
    .map((r) => ({
      productId: r.product_id,
      variantId: r.variant_id,
      quantity: Math.max(0, Math.floor(Number(r.quantity))),
    }))
    .filter((r) => r.quantity > 0);
}

async function logOnlineOrderSaleMovements(
  tx: TxLike,
  orderId: string,
  items: VariantQuantity[]
) {
  for (const item of items) {
    await tx.execute(sql`
      INSERT INTO inventory_movements (
        product_id,
        variant_id,
        order_id,
        movement_type,
        quantity_delta,
        weight_delta_grams,
        channel,
        note,
        created_by
      )
      VALUES (
        ${item.productId},
        ${item.variantId},
        ${orderId},
        'order',
        ${-item.quantity},
        0,
        'online-sale',
        NULL,
        NULL
      )
    `);
  }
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
    await logOnlineOrderSaleMovements(tx, orderId, quantities);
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
