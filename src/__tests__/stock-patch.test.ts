/**
 * Comprehensive tests for PATCH /api/admin/stock
 * Covers: auth, input validation, set mode, delta mode, negative stock guard,
 *         reserved-stock guard, skipped variants, channel/note/movementType normalization.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

// ── Mocks ────────────────────────────────────────────────────────────────────

const mockAuth = vi.fn();
const mockVariantsFindMany = vi.fn();
const mockUpdateWhere = vi.fn();
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mockUpdateSet = vi.fn(() => ({ where: mockUpdateWhere })) as any;
const mockInsertValues = vi.fn();
let consoleErrorSpy: ReturnType<typeof vi.spyOn>;

vi.mock("@/lib/auth", () => ({ auth: () => mockAuth() }));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn().mockResolvedValue(undefined) }));

vi.mock("@/lib/db", () => ({
  db: {
    query: {
      productVariants: {
        findMany: (...args: unknown[]) => mockVariantsFindMany(...args),
      },
    },
    update: () => ({ set: mockUpdateSet }),
    insert: () => ({ values: mockInsertValues }),
  },
}));

vi.mock("@/lib/db/schema", () => ({
  productVariants: { id: "pv.id", productId: "pv.productId" },
  inventoryMovements: { id: "im.id" },
}));

vi.mock("drizzle-orm", () => ({
  inArray: (col: string, vals: unknown[]) => ({ col, vals, op: "inArray" }),
  eq: (col: string, val: string) => ({ col, val, op: "eq" }),
}));

// ── Helpers ───────────────────────────────────────────────────────────────────

function makeReq(body: unknown): NextRequest {
  return { json: () => Promise.resolve(body) } as unknown as NextRequest;
}

const baseVariant = {
  id: "v1",
  productId: "p1",
  stock: 10,
  onlineStock: 10,
  reservedOnlineStock: 2,
  offlineStock: 5,
  totalWeightGrams: "30.000",
};

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("PATCH /api/admin/stock", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.mockResolvedValue({ user: { role: "admin", id: "user1" } });
  });

  afterEach(() => {
    consoleErrorSpy?.mockRestore();
  });

  // ── Auth ───────────────────────────────────────────────────────────────────

  it("returns 401 when session is null", async () => {
    mockAuth.mockResolvedValue(null);
    const { PATCH } = await import("@/app/api/admin/stock/route");
    const res = await PATCH(makeReq({ updates: [{ id: "v1", onlineStock: 5 }] }));
    expect(res.status).toBe(401);
  });

  it("returns 401 when role is not admin", async () => {
    mockAuth.mockResolvedValue({ user: { role: "user" } });
    const { PATCH } = await import("@/app/api/admin/stock/route");
    const res = await PATCH(makeReq({ updates: [{ id: "v1", onlineStock: 5 }] }));
    expect(res.status).toBe(401);
  });

  it("returns 401 when role is viewer (no stock.write permission)", async () => {
    mockAuth.mockResolvedValue({ user: { role: "admin_viewer" } });
    const { PATCH } = await import("@/app/api/admin/stock/route");
    const res = await PATCH(makeReq({ updates: [{ id: "v1", onlineStock: 5 }] }));
    expect(res.status).toBe(401);
  });

  // ── Input validation ───────────────────────────────────────────────────────

  it("returns 400 when updates key is missing", async () => {
    const { PATCH } = await import("@/app/api/admin/stock/route");
    const res = await PATCH(makeReq({}));
    expect(res.status).toBe(400);
  });

  it("returns 400 when updates is empty array", async () => {
    const { PATCH } = await import("@/app/api/admin/stock/route");
    const res = await PATCH(makeReq({ updates: [] }));
    expect(res.status).toBe(400);
  });

  it("returns 400 when updates exceeds 500 entries", async () => {
    const updates = Array.from({ length: 501 }, (_, i) => ({ id: `v${i}`, onlineStock: 1 }));
    const { PATCH } = await import("@/app/api/admin/stock/route");
    const res = await PATCH(makeReq({ updates }));
    expect(res.status).toBe(400);
  });

  it("accepts exactly 500 entries without error", async () => {
    mockVariantsFindMany.mockResolvedValue([]);
    const updates = Array.from({ length: 500 }, (_, i) => ({ id: `v${i}`, onlineStock: 1 }));
    const { PATCH } = await import("@/app/api/admin/stock/route");
    const res = await PATCH(makeReq({ updates }));
    expect(res.status).toBe(200);
  });

  it("returns success count 0 when all entries lack an id", async () => {
    mockVariantsFindMany.mockResolvedValue([]);
    const { PATCH } = await import("@/app/api/admin/stock/route");
    const res = await PATCH(makeReq({ updates: [{ onlineStock: 5 }, { stock: 3 }] }));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.count).toBe(0);
  });

  it("filters out delta-mode entry with no delta fields (returns count 0)", async () => {
    mockVariantsFindMany.mockResolvedValue([]);
    const { PATCH } = await import("@/app/api/admin/stock/route");
    // mode=delta but no delta values → null after normalization
    const res = await PATCH(makeReq({ updates: [{ id: "v1", mode: "delta" }] }));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.count).toBe(0);
  });

  // ── Set mode ───────────────────────────────────────────────────────────────

  it("set mode: updates onlineStock and creates movement (positive delta)", async () => {
    mockVariantsFindMany.mockResolvedValue([baseVariant]);
    const { PATCH } = await import("@/app/api/admin/stock/route");
    const res = await PATCH(makeReq({
      updates: [{ id: "v1", mode: "set", onlineStock: 20 }],
    }));
    expect(res.status).toBe(200);
    expect(mockUpdateSet).toHaveBeenCalledWith(expect.objectContaining({ onlineStock: 20 }));
    // delta = 20 + 5 - 10 - 5 = 10
    const movement = mockInsertValues.mock.calls[0][0][0];
    expect(movement.quantityDelta).toBe(10);
  });

  it("set mode: updates offlineStock independently", async () => {
    mockVariantsFindMany.mockResolvedValue([baseVariant]);
    const { PATCH } = await import("@/app/api/admin/stock/route");
    await PATCH(makeReq({ updates: [{ id: "v1", mode: "set", offlineStock: 10 }] }));
    expect(mockUpdateSet).toHaveBeenCalledWith(expect.objectContaining({ offlineStock: 10 }));
    // delta = 10+10 - 10+5 = 5
    const movement = mockInsertValues.mock.calls[0][0][0];
    expect(movement.quantityDelta).toBe(5);
  });

  it("set mode: no movement inserted when all values are unchanged", async () => {
    mockVariantsFindMany.mockResolvedValue([baseVariant]);
    const { PATCH } = await import("@/app/api/admin/stock/route");
    // Exact same as existing: online=10, offline=5, weight=30
    await PATCH(makeReq({
      updates: [{ id: "v1", mode: "set", onlineStock: 10, offlineStock: 5, totalWeightGrams: 30 }],
    }));
    expect(mockUpdateSet).toHaveBeenCalled();    // db update still called
    expect(mockInsertValues).not.toHaveBeenCalled(); // but no movement log
  });

  it("set mode: weight-only change creates movement with weightDeltaGrams", async () => {
    mockVariantsFindMany.mockResolvedValue([baseVariant]);
    const { PATCH } = await import("@/app/api/admin/stock/route");
    await PATCH(makeReq({ updates: [{ id: "v1", mode: "set", totalWeightGrams: 32.5 }] }));
    expect(mockUpdateSet).toHaveBeenCalledWith(expect.objectContaining({ totalWeightGrams: "32.500" }));
    expect(mockInsertValues).toHaveBeenCalled();
  });

  it("set mode: negative onlineStock is silently ignored (treated as undefined)", async () => {
    // toNonNegativeInt(-5) returns undefined → update treats it as no-change for online
    mockVariantsFindMany.mockResolvedValue([baseVariant]);
    const { PATCH } = await import("@/app/api/admin/stock/route");
    const res = await PATCH(makeReq({
      updates: [{ id: "v1", mode: "set", onlineStock: -5, offlineStock: 5 }],
    }));
    // entry still has offlineStock=5 which is valid → update proceeds
    expect(res.status).toBe(200);
    const setArg = mockUpdateSet.mock.calls[0][0];
    // online should fall back to legacy stock (10), not -5
    expect(setArg.onlineStock).not.toBe(-5);
  });

  // ── Delta mode ─────────────────────────────────────────────────────────────

  it("delta mode: applies onlineDelta to existing onlineStock", async () => {
    mockVariantsFindMany.mockResolvedValue([baseVariant]);
    const { PATCH } = await import("@/app/api/admin/stock/route");
    await PATCH(makeReq({ updates: [{ id: "v1", mode: "delta", onlineDelta: 5 }] }));
    expect(mockUpdateSet).toHaveBeenCalledWith(expect.objectContaining({ onlineStock: 15 }));
  });

  it("delta mode: applies offlineDelta independently", async () => {
    mockVariantsFindMany.mockResolvedValue([baseVariant]);
    const { PATCH } = await import("@/app/api/admin/stock/route");
    await PATCH(makeReq({ updates: [{ id: "v1", mode: "delta", offlineDelta: -2 }] }));
    expect(mockUpdateSet).toHaveBeenCalledWith(expect.objectContaining({ offlineStock: 3 }));
  });

  it("delta mode: quantityDelta falls through to onlineDelta when onlineDelta absent", async () => {
    mockVariantsFindMany.mockResolvedValue([baseVariant]);
    const { PATCH } = await import("@/app/api/admin/stock/route");
    await PATCH(makeReq({ updates: [{ id: "v1", mode: "delta", quantityDelta: 3 }] }));
    expect(mockUpdateSet).toHaveBeenCalledWith(expect.objectContaining({ onlineStock: 13 }));
  });

  it("delta mode: weightDeltaGrams updates totalWeightGrams correctly", async () => {
    mockVariantsFindMany.mockResolvedValue([baseVariant]);
    const { PATCH } = await import("@/app/api/admin/stock/route");
    await PATCH(makeReq({ updates: [{ id: "v1", mode: "delta", weightDeltaGrams: 2.5 }] }));
    expect(mockUpdateSet).toHaveBeenCalledWith(expect.objectContaining({ totalWeightGrams: "32.500" }));
  });

  it("unknown mode defaults to set mode (not rejected)", async () => {
    mockVariantsFindMany.mockResolvedValue([baseVariant]);
    const { PATCH } = await import("@/app/api/admin/stock/route");
    const res = await PATCH(makeReq({ updates: [{ id: "v1", mode: "bogus", onlineStock: 8 }] }));
    expect(res.status).toBe(200);
    expect(mockUpdateSet).toHaveBeenCalledWith(expect.objectContaining({ onlineStock: 8 }));
  });

  // ── Safety guards ──────────────────────────────────────────────────────────

  it("returns 500 with Mongolian error when resulting online stock is negative (delta)", async () => {
    consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mockVariantsFindMany.mockResolvedValue([baseVariant]);
    const { PATCH } = await import("@/app/api/admin/stock/route");
    const res = await PATCH(makeReq({ updates: [{ id: "v1", mode: "delta", onlineDelta: -100 }] }));
    expect(res.status).toBe(500);
    const data = await res.json();
    expect(data.error).toContain("Сөрөг нөөц");
  });

  it("returns 500 when set online stock falls below reservedOnlineStock", async () => {
    consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mockVariantsFindMany.mockResolvedValue([{ ...baseVariant, reservedOnlineStock: 5 }]);
    const { PATCH } = await import("@/app/api/admin/stock/route");
    // Setting onlineStock to 3 when 5 are reserved → should fail
    const res = await PATCH(makeReq({ updates: [{ id: "v1", mode: "set", onlineStock: 3 }] }));
    expect(res.status).toBe(500);
    const data = await res.json();
    expect(data.error).toContain("Reserved");
  });

  it("allows online stock equal to reservedOnlineStock (boundary case)", async () => {
    mockVariantsFindMany.mockResolvedValue([{ ...baseVariant, reservedOnlineStock: 5 }]);
    const { PATCH } = await import("@/app/api/admin/stock/route");
    const res = await PATCH(makeReq({ updates: [{ id: "v1", mode: "set", onlineStock: 5 }] }));
    expect(res.status).toBe(200);
  });

  // ── Skipped variants ───────────────────────────────────────────────────────

  it("skips variants not found in DB and reports skipped count", async () => {
    mockVariantsFindMany.mockResolvedValue([]); // DB returns nothing
    const { PATCH } = await import("@/app/api/admin/stock/route");
    const res = await PATCH(makeReq({ updates: [{ id: "v999", mode: "set", onlineStock: 5 }] }));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.count).toBe(0);
    expect(data.skipped).toBe(1);
  });

  it("processes found variants and skips missing ones in the same batch", async () => {
    mockVariantsFindMany.mockResolvedValue([baseVariant]); // only v1 returned
    const { PATCH } = await import("@/app/api/admin/stock/route");
    const res = await PATCH(makeReq({
      updates: [
        { id: "v1", mode: "set", onlineStock: 20 },
        { id: "v999", mode: "set", onlineStock: 5 },
      ],
    }));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.count).toBe(1);
    expect(data.skipped).toBe(1);
  });

  // ── Channel / note / movementType normalization ────────────────────────────

  it("defaults channel to 'manual' when not provided", async () => {
    mockVariantsFindMany.mockResolvedValue([baseVariant]);
    const { PATCH } = await import("@/app/api/admin/stock/route");
    await PATCH(makeReq({ updates: [{ id: "v1", mode: "set", onlineStock: 20 }] }));
    expect(mockInsertValues.mock.calls[0][0][0].channel).toBe("manual");
  });

  it("truncates channel to 20 characters", async () => {
    mockVariantsFindMany.mockResolvedValue([baseVariant]);
    const { PATCH } = await import("@/app/api/admin/stock/route");
    await PATCH(makeReq({ updates: [{ id: "v1", mode: "set", onlineStock: 20, channel: "a".repeat(30) }] }));
    expect(mockInsertValues.mock.calls[0][0][0].channel).toHaveLength(20);
  });

  it("truncates note to 400 characters", async () => {
    mockVariantsFindMany.mockResolvedValue([baseVariant]);
    const { PATCH } = await import("@/app/api/admin/stock/route");
    await PATCH(makeReq({ updates: [{ id: "v1", mode: "set", onlineStock: 20, note: "x".repeat(500) }] }));
    expect(mockInsertValues.mock.calls[0][0][0].note).toHaveLength(400);
  });

  it("prefixes movement note with reasonCode when both provided", async () => {
    mockVariantsFindMany.mockResolvedValue([baseVariant]);
    const { PATCH } = await import("@/app/api/admin/stock/route");
    await PATCH(makeReq({ updates: [{ id: "v1", mode: "set", onlineStock: 20, reasonCode: "sale", note: "summer promo" }] }));
    expect(mockInsertValues.mock.calls[0][0][0].note).toBe("sale: summer promo");
  });

  it("uses only reasonCode when note is absent", async () => {
    mockVariantsFindMany.mockResolvedValue([baseVariant]);
    const { PATCH } = await import("@/app/api/admin/stock/route");
    await PATCH(makeReq({ updates: [{ id: "v1", mode: "set", onlineStock: 20, reasonCode: "restock" }] }));
    expect(mockInsertValues.mock.calls[0][0][0].note).toBe("restock");
  });

  it("defaults movementType to 'adjustment'", async () => {
    mockVariantsFindMany.mockResolvedValue([baseVariant]);
    const { PATCH } = await import("@/app/api/admin/stock/route");
    await PATCH(makeReq({ updates: [{ id: "v1", mode: "set", onlineStock: 20 }] }));
    expect(mockInsertValues.mock.calls[0][0][0].movementType).toBe("adjustment");
  });

  it("preserves custom movementType", async () => {
    mockVariantsFindMany.mockResolvedValue([baseVariant]);
    const { PATCH } = await import("@/app/api/admin/stock/route");
    await PATCH(makeReq({ updates: [{ id: "v1", mode: "set", onlineStock: 20, movementType: "stock_in" }] }));
    expect(mockInsertValues.mock.calls[0][0][0].movementType).toBe("stock_in");
  });

  it("records productId in movement row", async () => {
    mockVariantsFindMany.mockResolvedValue([baseVariant]);
    const { PATCH } = await import("@/app/api/admin/stock/route");
    await PATCH(makeReq({ updates: [{ id: "v1", mode: "set", onlineStock: 20 }] }));
    expect(mockInsertValues.mock.calls[0][0][0].productId).toBe("p1");
    expect(mockInsertValues.mock.calls[0][0][0].variantId).toBe("v1");
  });

  it("supports offline-sale movement metadata from admin offline sold action", async () => {
    mockVariantsFindMany.mockResolvedValue([baseVariant]);
    const { PATCH } = await import("@/app/api/admin/stock/route");

    const res = await PATCH(
      makeReq({
        updates: [
          {
            id: "v1",
            mode: "delta",
            offlineDelta: -2,
            movementType: "order",
            channel: "offline-sale",
            reasonCode: "offline_sale",
            note: "store counter",
          },
        ],
      })
    );

    expect(res.status).toBe(200);
    const setArg = mockUpdateSet.mock.calls[0][0];
    expect(setArg.offlineStock).toBe(3);

    const movement = mockInsertValues.mock.calls[0][0][0];
    expect(movement.channel).toBe("offline-sale");
    expect(movement.movementType).toBe("order");
    expect(movement.note).toBe("offline_sale: store counter");
    expect(movement.quantityDelta).toBe(-2);
  });
});
