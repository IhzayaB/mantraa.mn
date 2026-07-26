/**
 * Comprehensive tests for inventory cycle count API
 * Covers: GET (load variants), POST preview, POST apply, guards, edge cases
 *
 * Route: /api/admin/inventory/cycle-count
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

// ── Mocks ────────────────────────────────────────────────────────────────────

const mockAuth = vi.fn();
const mockVariantsFindMany = vi.fn();
const mockDbExecute = vi.fn();
const mockSqlRows = vi.fn();
const mockUpdateWhere = vi.fn();
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mockUpdateSet = vi.fn(() => ({ where: mockUpdateWhere })) as any;
const mockInsertValues = vi.fn();
let consoleErrorSpy: ReturnType<typeof vi.spyOn>;

vi.mock("@/lib/auth", () => ({ auth: () => mockAuth() }));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn().mockResolvedValue(undefined) }));

vi.mock("@/lib/db", () => ({
  db: {
    execute: (...args: unknown[]) => mockDbExecute(...args),
    query: {
      productVariants: {
        findMany: (...args: unknown[]) => mockVariantsFindMany(...args),
      },
    },
    update: () => ({ set: mockUpdateSet }),
    insert: () => ({ values: mockInsertValues }),
  },
  sqlRows: (...args: unknown[]) => mockSqlRows(...args),
}));

vi.mock("@/lib/db/schema", () => ({
  productVariants: { id: "pv.id", productId: "pv.productId" },
  inventoryMovements: { id: "im.id" },
}));

const sqlTag = (strings: TemplateStringsArray, ...values: unknown[]) => ({
  strings,
  values,
  type: "sql",
});

vi.mock("drizzle-orm", () => ({
  eq: (col: string, val: string) => ({ col, val, op: "eq" }),
  inArray: (col: string, vals: unknown[]) => ({ col, vals, op: "inArray" }),
  sql: sqlTag,
}));

// ── Helpers ───────────────────────────────────────────────────────────────────

function makeGet(params: Record<string, string> = {}): NextRequest {
  const url = new URL("http://localhost/api/admin/inventory/cycle-count");
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
  return { nextUrl: url } as unknown as NextRequest;
}

function makePost(body: unknown): NextRequest {
  return { json: () => Promise.resolve(body) } as unknown as NextRequest;
}

const sampleVariant = {
  id: "v1",
  productId: "p1",
  onlineStock: 10,
  reservedOnlineStock: 2,
  offlineStock: 5,
  totalWeightGrams: "30.000",
};

// ── GET tests ─────────────────────────────────────────────────────────────────

describe("GET /api/admin/inventory/cycle-count", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.mockResolvedValue({ user: { role: "admin", id: "user1" } });
  });

  it("returns 401 when not authenticated", async () => {
    mockAuth.mockResolvedValue(null);
    const { GET } = await import("@/app/api/admin/inventory/cycle-count/route");
    const res = await GET(makeGet());
    expect(res.status).toBe(401);
  });

  it("returns 401 when role is not admin", async () => {
    mockAuth.mockResolvedValue({ user: { role: "user" } });
    const { GET } = await import("@/app/api/admin/inventory/cycle-count/route");
    const res = await GET(makeGet());
    expect(res.status).toBe(401);
  });

  it("returns variants list with default limit 100", async () => {
    const fakeRows = [{ variant_id: "v1" }, { variant_id: "v2" }];
    mockDbExecute.mockResolvedValue({});
    mockSqlRows.mockReturnValue(fakeRows);
    const { GET } = await import("@/app/api/admin/inventory/cycle-count/route");
    const res = await GET(makeGet());
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.limit).toBe(100);
    expect(data.variants).toEqual(fakeRows);
  });

  it("respects custom limit param", async () => {
    mockDbExecute.mockResolvedValue({});
    mockSqlRows.mockReturnValue([]);
    const { GET } = await import("@/app/api/admin/inventory/cycle-count/route");
    const res = await GET(makeGet({ limit: "50" }));
    const data = await res.json();
    expect(data.limit).toBe(50);
  });

  it("clamps limit to minimum 1", async () => {
    mockDbExecute.mockResolvedValue({});
    mockSqlRows.mockReturnValue([]);
    const { GET } = await import("@/app/api/admin/inventory/cycle-count/route");
    const res = await GET(makeGet({ limit: "0" }));
    const data = await res.json();
    expect(data.limit).toBe(1);
  });

  it("clamps limit to maximum 500", async () => {
    mockDbExecute.mockResolvedValue({});
    mockSqlRows.mockReturnValue([]);
    const { GET } = await import("@/app/api/admin/inventory/cycle-count/route");
    const res = await GET(makeGet({ limit: "9999" }));
    const data = await res.json();
    expect(data.limit).toBe(500);
  });
});

// ── POST tests ────────────────────────────────────────────────────────────────

describe("POST /api/admin/inventory/cycle-count", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.mockResolvedValue({ user: { role: "admin", id: "user1" } });
  });

  afterEach(() => {
    consoleErrorSpy?.mockRestore();
  });

  // ── Auth ───────────────────────────────────────────────────────────────────

  it("returns 401 when not authenticated", async () => {
    mockAuth.mockResolvedValue(null);
    const { POST } = await import("@/app/api/admin/inventory/cycle-count/route");
    const res = await POST(makePost({ entries: [{ variantId: "v1" }] }));
    expect(res.status).toBe(401);
  });

  // ── Validation ─────────────────────────────────────────────────────────────

  it("returns 400 when entries is empty array", async () => {
    const { POST } = await import("@/app/api/admin/inventory/cycle-count/route");
    const res = await POST(makePost({ entries: [] }));
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error).toContain("entries");
  });

  it("returns 400 when entries exceeds 500", async () => {
    const entries = Array.from({ length: 501 }, (_, i) => ({ variantId: `v${i}` }));
    const { POST } = await import("@/app/api/admin/inventory/cycle-count/route");
    const res = await POST(makePost({ entries }));
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error).toContain("500");
  });

  it("returns 400 when no entries have a valid variantId string", async () => {
    const { POST } = await import("@/app/api/admin/inventory/cycle-count/route");
    const res = await POST(makePost({ entries: [{ variantId: 123 }, { variantId: null }] }));
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error).toContain("олдсонгүй");
  });

  // ── Preview mode (apply=false) ─────────────────────────────────────────────

  it("preview: returns preview:true with diff when stock changes", async () => {
    mockVariantsFindMany.mockResolvedValue([sampleVariant]);
    const { POST } = await import("@/app/api/admin/inventory/cycle-count/route");
    const res = await POST(makePost({
      apply: false,
      entries: [{ variantId: "v1", countedOnlineStock: 15 }],
    }));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.preview).toBe(true);
    expect(data.summary.changedRows).toBe(1);
    expect(data.diffs).toHaveLength(1);
    expect(data.diffs[0].onlineDelta).toBe(5); // 15 - 10
  });

  it("preview: excludes unchanged rows from diffs", async () => {
    mockVariantsFindMany.mockResolvedValue([sampleVariant]);
    const { POST } = await import("@/app/api/admin/inventory/cycle-count/route");
    // counted values identical to current
    const res = await POST(makePost({
      apply: false,
      entries: [{ variantId: "v1", countedOnlineStock: 10, countedOfflineStock: 5 }],
    }));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.preview).toBe(true);
    expect(data.diffs).toHaveLength(0);
    expect(data.summary.changedRows).toBe(0);
  });

  it("preview: does NOT apply DB changes", async () => {
    mockVariantsFindMany.mockResolvedValue([sampleVariant]);
    const { POST } = await import("@/app/api/admin/inventory/cycle-count/route");
    await POST(makePost({
      apply: false,
      entries: [{ variantId: "v1", countedOnlineStock: 20 }],
    }));
    expect(mockUpdateSet).not.toHaveBeenCalled();
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("preview: computes weight delta correctly", async () => {
    mockVariantsFindMany.mockResolvedValue([sampleVariant]);
    const { POST } = await import("@/app/api/admin/inventory/cycle-count/route");
    const res = await POST(makePost({
      apply: false,
      entries: [{ variantId: "v1", countedWeightGrams: 35.5 }],
    }));
    const data = await res.json();
    expect(data.diffs[0].weightDelta).toBeCloseTo(5.5);
  });

  it("preview: returns warnings array when counted online < reservedOnlineStock", async () => {
    // After fix: preview surfaces reservation violations so apply won't surprise-fail.
    mockVariantsFindMany.mockResolvedValue([sampleVariant]); // reservedOnlineStock=2
    const { POST } = await import("@/app/api/admin/inventory/cycle-count/route");
    const res = await POST(makePost({
      apply: false,
      entries: [{ variantId: "v1", countedOnlineStock: 1 }],
    }));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.preview).toBe(true);
    expect(Array.isArray(data.warnings)).toBe(true);
    expect(data.warnings).toHaveLength(1);
    expect(data.warnings[0].variantId).toBe("v1");
  });

  it("preview: no warnings array when reserved stock is not violated", async () => {
    mockVariantsFindMany.mockResolvedValue([sampleVariant]);
    const { POST } = await import("@/app/api/admin/inventory/cycle-count/route");
    const res = await POST(makePost({
      apply: false,
      entries: [{ variantId: "v1", countedOnlineStock: 5 }], // 5 >= reservedOnlineStock(2)
    }));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.warnings).toBeUndefined();
  });

  // ── Apply mode (apply=true) ────────────────────────────────────────────────

  it("apply: persists stock changes and inserts movement log", async () => {
    mockVariantsFindMany.mockResolvedValue([sampleVariant]);
    const { POST } = await import("@/app/api/admin/inventory/cycle-count/route");
    const res = await POST(makePost({
      apply: true,
      entries: [{ variantId: "v1", countedOnlineStock: 20, note: "shelf count" }],
    }));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.applied).toBe(1);
    expect(mockUpdateSet).toHaveBeenCalledWith(expect.objectContaining({ onlineStock: 20 }));
    expect(mockInsertValues).toHaveBeenCalledOnce();
  });

  it("apply: movement note is prefixed with 'cycle_count:'", async () => {
    mockVariantsFindMany.mockResolvedValue([sampleVariant]);
    const { POST } = await import("@/app/api/admin/inventory/cycle-count/route");
    await POST(makePost({
      apply: true,
      entries: [{ variantId: "v1", countedOnlineStock: 20, note: "recount" }],
    }));
    const movement = mockInsertValues.mock.calls[0][0][0];
    expect(movement.note).toBe("cycle_count: recount");
  });

  it("apply: movement note is 'cycle_count' when no note provided", async () => {
    mockVariantsFindMany.mockResolvedValue([sampleVariant]);
    const { POST } = await import("@/app/api/admin/inventory/cycle-count/route");
    await POST(makePost({
      apply: true,
      entries: [{ variantId: "v1", countedOnlineStock: 20 }],
    }));
    const movement = mockInsertValues.mock.calls[0][0][0];
    expect(movement.note).toBe("cycle_count");
  });

  it("apply: movement channel is 'cycle-count'", async () => {
    mockVariantsFindMany.mockResolvedValue([sampleVariant]);
    const { POST } = await import("@/app/api/admin/inventory/cycle-count/route");
    await POST(makePost({ apply: true, entries: [{ variantId: "v1", countedOnlineStock: 20 }] }));
    const movement = mockInsertValues.mock.calls[0][0][0];
    expect(movement.channel).toBe("cycle-count");
  });

  it("apply: returns success with applied=0 when no rows changed", async () => {
    mockVariantsFindMany.mockResolvedValue([sampleVariant]);
    const { POST } = await import("@/app/api/admin/inventory/cycle-count/route");
    const res = await POST(makePost({
      apply: true,
      entries: [{ variantId: "v1", countedOnlineStock: 10, countedOfflineStock: 5 }],
    }));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.applied).toBe(0);
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("apply: returns 400 when resulting online stock < reservedOnlineStock", async () => {
    consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    // reservedOnlineStock=2, we're counting 1
    mockVariantsFindMany.mockResolvedValue([sampleVariant]);
    const { POST } = await import("@/app/api/admin/inventory/cycle-count/route");
    const res = await POST(makePost({
      apply: true,
      entries: [{ variantId: "v1", countedOnlineStock: 1 }],
    }));
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error).toContain("reserved");
  });

  it("apply: note is truncated to 300 characters", async () => {
    mockVariantsFindMany.mockResolvedValue([sampleVariant]);
    const { POST } = await import("@/app/api/admin/inventory/cycle-count/route");
    const longNote = "n".repeat(400);
    await POST(makePost({
      apply: true,
      entries: [{ variantId: "v1", countedOnlineStock: 20, note: longNote }],
    }));
    const movement = mockInsertValues.mock.calls[0][0][0];
    // note stored in movement is "cycle_count: " + truncated note (300 chars)
    expect(movement.note.length).toBeLessThanOrEqual("cycle_count: ".length + 300);
  });

  it("apply: negative countedOnlineStock is treated as undefined (no change to online)", async () => {
    // toNonNegativeInt(-1) returns undefined → falls back to currentOnline
    mockVariantsFindMany.mockResolvedValue([sampleVariant]);
    const { POST } = await import("@/app/api/admin/inventory/cycle-count/route");
    const res = await POST(makePost({
      apply: true,
      entries: [{ variantId: "v1", countedOnlineStock: -1, countedOfflineStock: 10 }],
    }));
    expect(res.status).toBe(200);
    const setArg = mockUpdateSet.mock.calls[0][0];
    // Online should remain at 10 (unchanged); offline updated to 10
    expect(setArg.onlineStock).toBe(10);
    expect(setArg.offlineStock).toBe(10);
  });

  it("apply: skips entries whose variantId is not found in DB", async () => {
    mockVariantsFindMany.mockResolvedValue([]); // none returned
    const { POST } = await import("@/app/api/admin/inventory/cycle-count/route");
    const res = await POST(makePost({
      apply: true,
      entries: [{ variantId: "v-nonexistent", countedOnlineStock: 5 }],
    }));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.applied).toBe(0);
    expect(mockUpdateSet).not.toHaveBeenCalled();
  });

  it("apply: summary totals reflect multi-variant batch", async () => {
    const v2 = { ...sampleVariant, id: "v2", productId: "p2", onlineStock: 3, offlineStock: 2 };
    mockVariantsFindMany.mockResolvedValue([sampleVariant, v2]);
    const { POST } = await import("@/app/api/admin/inventory/cycle-count/route");
    const res = await POST(makePost({
      apply: true,
      entries: [
        { variantId: "v1", countedOnlineStock: 15 }, // +5
        { variantId: "v2", countedOnlineStock: 5 },  // +2
      ],
    }));
    const data = await res.json();
    expect(data.applied).toBe(2);
    expect(data.summary.quantityDeltaTotal).toBe(7); // 5+2
  });
});
