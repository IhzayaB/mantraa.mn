import { NextResponse } from "next/server";
import { and, eq, isNotNull } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { hasAdminPermission } from "@/lib/admin-permissions";
import { logAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { products } from "@/lib/db/schema";

export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    if (!hasAdminPermission(session, "products.delete")) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    const product = await db.query.products.findFirst({
      where: and(eq(products.id, id), isNotNull(products.deletedAt)),
    });

    if (!product) {
      return NextResponse.json({ error: "Сэргээх бүтээгдэхүүн олдсонгүй" }, { status: 404 });
    }

    await db
      .update(products)
      .set({
        deletedAt: null,
        active: true,
        updatedAt: new Date(),
      })
      .where(eq(products.id, id));

    await logAudit({
      session,
      action: "update",
      entity: "product",
      entityId: id,
      summary: `Бүтээгдэхүүн сэргээв: ${product.nameMn}`,
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Restore product error:", error);
    return NextResponse.json({ error: "Failed to restore product" }, { status: 500 });
  }
}
