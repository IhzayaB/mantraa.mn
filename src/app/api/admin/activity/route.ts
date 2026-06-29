import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { auditLogs } from "@/lib/db/schema";
import { desc, and, eq, lt } from "drizzle-orm";
import { auth } from "@/lib/auth";

export async function GET(req: NextRequest) {
  try {
    const session = await auth();
    if (!session || session.user?.role !== "admin") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const entity = req.nextUrl.searchParams.get("entity");
    const before = req.nextUrl.searchParams.get("before");

    const conditions = [];
    if (entity) conditions.push(eq(auditLogs.entity, entity));
    if (before) conditions.push(lt(auditLogs.createdAt, new Date(before)));

    const logs = await db.query.auditLogs.findMany({
      where: conditions.length ? and(...conditions) : undefined,
      orderBy: [desc(auditLogs.createdAt)],
      limit: 50,
    });

    return NextResponse.json(logs);
  } catch (error) {
    console.error("Fetch activity error:", error);
    return NextResponse.json({ error: "Failed to fetch activity" }, { status: 500 });
  }
}
