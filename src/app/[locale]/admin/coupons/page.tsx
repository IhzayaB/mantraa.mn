import { db } from "@/lib/db";
import { coupons } from "@/lib/db/schema";
import { asc } from "drizzle-orm";
import CouponsClient from "./coupons-client";

export default async function AdminCouponsPage() {
  const rows = await db.select().from(coupons).orderBy(asc(coupons.createdAt));
  const initialCoupons = rows.map((coupon) => ({
    ...coupon,
    expiresAt: coupon.expiresAt ? coupon.expiresAt.toISOString() : null,
  }));

  return <CouponsClient initialCoupons={initialCoupons} />;
}
