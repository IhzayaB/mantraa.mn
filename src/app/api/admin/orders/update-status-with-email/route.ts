import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { orders } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { applyOrderReservationTransition } from "@/lib/inventory-reservations";

const updateOrderStatusSchema = z.object({
  orderId: z.string().uuid(),
  status: z.enum(["pending", "paid", "processing", "shipped", "delivered", "cancelled"]),
  sendNotification: z.boolean().optional(),
});

export async function POST(req: Request) {
  try {
    const session = await auth();

    if (!session || session.user?.role !== "admin") {
      return Response.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    const body = await req.json();
    const { orderId, status } = updateOrderStatusSchema.parse(body);

    // Get order details
    const [order] = await db
      .select()
      .from(orders)
      .where(eq(orders.id, orderId))
      .limit(1);

    if (!order) {
      return Response.json(
        { error: "Order not found" },
        { status: 404 }
      );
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
      await applyOrderReservationTransition(tx, orderId, order.status, status);
      await tx
        .update(orders)
        .set({ status, updatedAt: new Date() })
        .where(eq(orders.id, orderId));
    });

    return Response.json({
      success: true,
      order: { id: orderId, status },
    });
  } catch (error) {
    console.error("Order status update error:", error);
    return Response.json(
      { error: "Failed to update order status" },
      { status: 500 }
    );
  }
}
