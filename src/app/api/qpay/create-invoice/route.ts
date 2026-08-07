import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { orders, orderItems, products, productVariants, coupons } from "@/lib/db/schema";
import { createQPayInvoice } from "@/lib/qpay";
import { eq, inArray, sql, and } from "drizzle-orm";
import { generateOrderNumber } from "@/lib/utils";
import { getShippingSettings } from "@/lib/settings";
import { auth } from "@/lib/auth";
import { rateLimitAsync, getRateLimitKey } from "@/lib/rate-limit";
import {
  applyOrderReservationTransition,
  reserveOnlineStockForOrder,
} from "@/lib/inventory-reservations";

export async function POST(req: NextRequest) {
  try {
    // Rate limit: 5 orders per minute per IP
    const rlKey = getRateLimitKey(req, "create-invoice");
    const rl = await rateLimitAsync(rlKey, { limit: 5, windowMs: 60_000 });
    if (!rl.success) {
      return NextResponse.json({ error: "Too many requests" }, { status: 429 });
    }

    const body = await req.json();
    const { items, customer, couponCode } = body;

    if (!items?.length || !customer?.name || !customer?.phone) {
      return NextResponse.json(
        { error: "Missing required fields" },
        { status: 400 }
      );
    }

    // Basic input sanitization
    const sanitizedCustomer = {
      name: String(customer.name).slice(0, 255),
      email: customer.email ? String(customer.email).slice(0, 255) : "",
      phone: String(customer.phone).slice(0, 20),
      address: customer.address ? String(customer.address).slice(0, 500) : "",
      city: customer.city ? String(customer.city).slice(0, 100) : "",
      district: customer.district ? String(customer.district).slice(0, 100) : null,
      notes: customer.notes ? String(customer.notes).slice(0, 1000) : null,
    };

    // Link to user if logged in
    const session = await auth();
    const userId = session?.user?.id || null;

    // Server-side price validation: fetch real prices from DB
    const productIds = [...new Set(items.map((i: { productId: string }) => i.productId))];
    const dbProducts = await db.query.products.findMany({
      where: inArray(products.id, productIds as string[]),
    });

    // Reject orders with inactive products
    const inactiveProduct = dbProducts.find((p) => !p.active);
    if (inactiveProduct) {
      return NextResponse.json(
        { error: `Бүтээгдэхүүн "${inactiveProduct.nameMn || inactiveProduct.name}" идэвхгүй байна` },
        { status: 400 }
      );
    }

    const priceMap = new Map(dbProducts.map((p) => [p.id, Number(p.price)]));
    // Trusted display name per product (never trust client-supplied names)
    const productNameMap = new Map(
      dbProducts.map((p) => [p.id, p.nameMn || p.name])
    );

    // Validate stock for variants
    const variantIds: string[] = items
      .filter((i: { variantId?: string }) => i.variantId)
      .map((i: { variantId: string }) => i.variantId);

    let variantMap = new Map<
      string,
      {
        stock: number;
        onlineStock: number;
        reservedOnlineStock: number;
        productId: string;
        size: string | null;
        color: string | null;
      }
    >();
    if (variantIds.length > 0) {
      const uniqueVariantIds = [...new Set<string>(variantIds)];
      const dbVariants = await db.query.productVariants.findMany({
        where: inArray(productVariants.id, uniqueVariantIds),
      });
      variantMap = new Map(
        dbVariants.map((v) => [
          v.id,
          {
            stock: v.stock,
            onlineStock: v.onlineStock,
            reservedOnlineStock: v.reservedOnlineStock,
            productId: v.productId,
            size: v.size,
            color: v.color,
          },
        ])
      );
    }

    const variantDemand = new Map<string, number>();
    for (const item of items as Array<{ variantId?: string; quantity: number }>) {
      if (!item.variantId) continue;
      variantDemand.set(
        item.variantId,
        (variantDemand.get(item.variantId) ?? 0) + Math.floor(item.quantity)
      );
    }

    // Calculate server-side totals
    let subtotal = 0;
    for (const item of items) {
      // Validate quantity bounds
      if (!item.quantity || item.quantity <= 0 || item.quantity > 100 || !Number.isInteger(item.quantity)) {
        return NextResponse.json(
          { error: `Invalid quantity for ${item.name || "item"}` },
          { status: 400 }
        );
      }

      const realPrice = priceMap.get(item.productId);
      if (realPrice === undefined) {
        return NextResponse.json(
          { error: `Product not found: ${item.productId}` },
          { status: 400 }
        );
      }
      if (item.variantId) {
        const variant = variantMap.get(item.variantId);
        if (!variant) {
          return NextResponse.json(
            { error: `Invalid variant: ${item.variantId}` },
            { status: 400 }
          );
        }
        if (variant.productId !== item.productId) {
          return NextResponse.json(
            { error: `Variant does not belong to product: ${item.variantId}` },
            { status: 400 }
          );
        }
      }
      subtotal += realPrice * item.quantity;
    }

    for (const [variantId, requestedQty] of variantDemand.entries()) {
      const variant = variantMap.get(variantId);
      if (!variant) {
        return NextResponse.json(
          { error: `Invalid variant: ${variantId}` },
          { status: 400 }
        );
      }
      const availableOnline =
        (variant.onlineStock ?? variant.stock ?? 0) -
        (variant.reservedOnlineStock ?? 0);
      if (availableOnline < requestedQty) {
        return NextResponse.json(
          { error: `Онлайн нөөц хүрэлцэхгүй байна: ${variantId}` },
          { status: 400 }
        );
      }
    }

    const { shippingCost } = await getShippingSettings();

    // Apply coupon if provided
    let discount = 0;
    let appliedCouponId: string | null = null;
    if (couponCode) {
      const coupon = await db.query.coupons.findFirst({
        where: eq(coupons.code, String(couponCode).toUpperCase()),
      });
      if (coupon && coupon.active) {
        const notExpired = !coupon.expiresAt || new Date(coupon.expiresAt) >= new Date();
        const hasUses = !coupon.maxUses || coupon.usedCount < coupon.maxUses;
        const meetsMin = !coupon.minOrderAmount || subtotal >= Number(coupon.minOrderAmount);
        if (notExpired && hasUses && meetsMin) {
          if (coupon.type === "fixed") {
            discount = Number(coupon.value);
          } else if (coupon.type === "percent") {
            discount = Math.round(subtotal * Number(coupon.value) / 100);
          }
          discount = Math.min(discount, subtotal);
          appliedCouponId = coupon.id;
        }
      }
    }

    const total = Math.max(0, subtotal + shippingCost - discount);

    const orderNumber = generateOrderNumber();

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

    const order = await runInTransaction(async (tx) => {
      const [createdOrder] = await tx
        .insert(orders)
        .values({
          orderNumber,
          userId,
          customerName: sanitizedCustomer.name,
          customerEmail: sanitizedCustomer.email,
          customerPhone: sanitizedCustomer.phone,
          shippingAddress: sanitizedCustomer.address,
          city: sanitizedCustomer.city,
          district: sanitizedCustomer.district,
          notes: sanitizedCustomer.notes,
          subtotal: subtotal.toString(),
          shippingCost: shippingCost.toString(),
          discount: discount.toString(),
          couponCode: couponCode ? String(couponCode).toUpperCase() : null,
          total: total.toString(),
          status: "pending",
        })
        .returning();

      await tx.insert(orderItems).values(
        items.map((item: {
          productId: string;
          variantId?: string;
          quantity: number;
          name: string;
          size?: string;
          color?: string;
        }) => {
          const variant = item.variantId ? variantMap.get(item.variantId) : undefined;
          return {
            orderId: createdOrder.id,
            productId: item.productId,
            variantId: item.variantId || null,
            name: productNameMap.get(item.productId) || "",
            size: variant?.size ?? null,
            color: variant?.color ?? null,
            quantity: item.quantity,
            price: (priceMap.get(item.productId) || 0).toString(),
          };
        })
      );

      await reserveOnlineStockForOrder(
        tx,
        items.flatMap((item: { productId: string; variantId?: string; quantity: number }) =>
          item.variantId
            ? [{ productId: item.productId, variantId: item.variantId, quantity: item.quantity }]
            : []
        )
      );

      if (appliedCouponId) {
        await tx
          .update(coupons)
          .set({ usedCount: sql`${coupons.usedCount} + 1` })
          .where(
            and(
              eq(coupons.id, appliedCouponId),
              sql`(${coupons.maxUses} IS NULL OR ${coupons.usedCount} < ${coupons.maxUses})`
            )
          );
      }

      return createdOrder;
    });

    // Create QPay invoice
    let qpayInvoice;
    try {
      qpayInvoice = await createQPayInvoice(
        orderNumber,
        total,
        `Munsel.mn захиалга #${orderNumber}`
      );
    } catch (qpayError) {
      await runInTransaction(async (tx) => {
        await applyOrderReservationTransition(tx, order.id, "pending", "cancelled");
        await tx
          .update(orders)
          .set({ status: "cancelled", updatedAt: new Date() })
          .where(eq(orders.id, order.id));
      });
      throw qpayError;
    }

    // Update order with QPay invoice ID
    await db
      .update(orders)
      .set({ qpayInvoiceId: qpayInvoice.invoice_id })
      .where(eq(orders.id, order.id));

    return NextResponse.json({
      orderNumber,
      invoiceId: qpayInvoice.invoice_id,
      qrImage: qpayInvoice.qr_image,
      qrText: qpayInvoice.qr_text,
      shortUrl: qpayInvoice.qPay_shortUrl,
      urls: qpayInvoice.urls,
    });
  } catch (error) {
    console.error("Create invoice error:", error);
    return NextResponse.json(
      { error: "Failed to create order" },
      { status: 500 }
    );
  }
}
