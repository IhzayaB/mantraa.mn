import { db } from "@/lib/db";
import { auditLogs } from "@/lib/db/schema";
import { desc } from "drizzle-orm";
import ActivityClient from "./activity-client";

export default async function ActivityPage() {
  const logs = await db.query.auditLogs.findMany({
    orderBy: [desc(auditLogs.createdAt)],
    limit: 50,
  });

  return <ActivityClient initialLogs={logs} initialHasMore={logs.length === 50} />;
}
