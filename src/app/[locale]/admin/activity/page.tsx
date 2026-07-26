import { db } from "@/lib/db";
import { auditLogs } from "@/lib/db/schema";
import { desc } from "drizzle-orm";
import ActivityClient from "./activity-client";

export default async function ActivityPage() {
  const logs = await db.query.auditLogs.findMany({
    orderBy: [desc(auditLogs.createdAt)],
    limit: 50,
  });

  const initialLogs = logs.map((log) => ({
    ...log,
    createdAt: log.createdAt.toISOString(),
  }));

  return <ActivityClient initialLogs={initialLogs} initialHasMore={logs.length === 50} />;
}
