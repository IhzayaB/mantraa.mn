import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { orders, users } from "@/lib/db/schema";
import { desc, eq, sql } from "drizzle-orm";
import CustomersClient from "./customers-client";

export default async function CustomersPage() {
  const session = await auth();

  const customerList = await db
    .select({
      id: users.id,
      name: users.name,
      phone: users.phone,
      role: users.role,
      createdAt: users.createdAt,
      orderCount: sql<number>`COUNT(CASE WHEN ${orders.deletedAt} IS NULL THEN 1 END)`.as("order_count"),
      totalSpent:
        sql<string>`COALESCE(SUM(CASE WHEN ${orders.status} IN ('paid', 'processing', 'shipped', 'delivered') AND ${orders.deletedAt} IS NULL THEN ${orders.total}::numeric ELSE 0 END), 0)`.as(
          "total_spent"
        ),
    })
    .from(users)
    .leftJoin(orders, eq(orders.userId, users.id))
    .groupBy(users.id, users.name, users.phone, users.role, users.createdAt)
    .orderBy(desc(users.createdAt))
    .limit(500);

  const initialCustomers = customerList.map((customer) => ({
    ...customer,
    createdAt: customer.createdAt.toISOString(),
  }));

  return (
    <CustomersClient
      initialCustomers={initialCustomers}
      currentUserId={session?.user?.id ?? null}
    />
  );
}
