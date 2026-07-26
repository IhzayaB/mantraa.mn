import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { orders } from "@/lib/db/schema";
import { eq, desc, and, isNull } from "drizzle-orm";
import { AccountOrdersClient } from "./orders-client";

export default async function AccountOrdersPage() {
  const session = await auth();

  if (!session?.user?.id) {
    return <AccountOrdersClient orders={[]} needsLogin={true} />;
  }

  const userOrders = await db.query.orders.findMany({
    where: and(eq(orders.userId, session.user.id), isNull(orders.deletedAt)),
    with: { items: true },
    orderBy: [desc(orders.createdAt)],
    limit: 50,
  });

  return <AccountOrdersClient orders={userOrders} needsLogin={false} />;
}
