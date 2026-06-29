import { db } from "@/lib/db";
import { auditLogs } from "@/lib/db/schema";
import type { Session } from "next-auth";

export type AuditAction = "create" | "update" | "delete";

interface LogAuditParams {
  session: Session | null;
  action: AuditAction;
  entity: string;
  entityId?: string | null;
  summary?: string;
  details?: unknown;
}

/**
 * Record an admin action for tracking purposes.
 * Failures are swallowed so logging never breaks the primary mutation.
 */
export async function logAudit({
  session,
  action,
  entity,
  entityId,
  summary,
  details,
}: LogAuditParams): Promise<void> {
  try {
    await db.insert(auditLogs).values({
      userId: session?.user?.id ?? null,
      userEmail: session?.user?.email ?? null,
      userName: session?.user?.name ?? null,
      action,
      entity,
      entityId: entityId ? String(entityId) : null,
      summary: summary ? summary.slice(0, 500) : null,
      details: details ?? null,
    });
  } catch (error) {
    console.error("Audit log failed:", error);
  }
}
