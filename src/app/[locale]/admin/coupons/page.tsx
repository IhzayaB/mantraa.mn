import { db } from "@/lib/db";
import { coupons } from "@/lib/db/schema";
import { asc } from "drizzle-orm";
import CouponsClient from "./coupons-client";

export default async function AdminCouponsPage() {
  const initialCoupons = await db.select().from(coupons).orderBy(asc(coupons.createdAt));

  return <CouponsClient initialCoupons={initialCoupons} />;
}
