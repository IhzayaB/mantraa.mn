import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("DATABASE_URL environment variable is not set");
}

const client = postgres(connectionString, {
  max: 10,
  idle_timeout: 20,
  connect_timeout: 10,
});
export const db = drizzle(client, { schema });

/**
 * Drizzle ORM changed db.execute() return type across versions.
 * Older versions returned `{ rows: T[] }`, newer versions return `T[]` directly.
 * This helper normalises both shapes.
 */
export function sqlRows<T = Record<string, unknown>>(
  result: unknown
): T[] {
  if (!result) return [];
  // New Drizzle: result is directly an array
  if (Array.isArray(result)) return result as T[];
  // Old Drizzle: result has a `.rows` property
  const r = result as { rows?: unknown[] };
  if (Array.isArray(r.rows)) return r.rows as T[];
  return [];
}
