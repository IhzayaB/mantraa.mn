import { db } from "@/lib/db";
import { coupons } from "@/lib/db/schema";
import { and, eq, gt, isNull, or, sql } from "drizzle-orm";
import CheckoutClient from "./checkout-client";

export default async function CheckoutPage() {
  const activeCoupon = await db.query.coupons.findFirst({
    where: and(
      eq(coupons.active, true),
      or(isNull(coupons.expiresAt), gt(coupons.expiresAt, new Date())),
      or(isNull(coupons.maxUses), sql`${coupons.usedCount} < ${coupons.maxUses}`)
    ),
    columns: { id: true },
  });

  return <CheckoutClient initialCouponsAvailable={Boolean(activeCoupon)} />;
}
