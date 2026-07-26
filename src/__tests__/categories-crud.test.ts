/**
 * Tests for Category CRUD API routes
 * Covers: GET, POST, PATCH, DELETE /api/admin/categories
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const mockAuth = vi.fn();
const mockCategoriesFindMany = vi.fn();
const mockCategoriesFindFirst = vi.fn();

// Insert chain
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mockInsertReturning = vi.fn() as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mockInsertValues = vi.fn(() => ({ returning: mockInsertReturning })) as any;

// Categories update chain
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mockCategoriesUpdateReturning = vi.fn() as any;
const mockCategoriesUpdateWhere = vi.fn(() => ({ returning: mockCategoriesUpdateReturning }));
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mockCategoriesUpdateSet = vi.fn(() => ({ where: mockCategoriesUpdateWhere })) as any;

// Products update chain (used by DELETE)
const mockProductsUpdateWhere = vi.fn();
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mockProductsUpdateSet = vi.fn(() => ({ where: mockProductsUpdateWhere })) as any;

const mockDeleteWhere = vi.fn();

const categoriesTable = {
  __table: "categories",
  id: "categories.id",
  slug: "categories.slug",
  priority: "categories.priority",
};

const productsTable = {
  __table: "products",
  categoryId: "products.categoryId",
};

vi.mock("@/lib/auth", () => ({ auth: () => mockAuth() }));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn().mockResolvedValue(undefined) }));

vi.mock("@/lib/db", () => ({
  db: {
    query: {
      categories: {
        findMany: (...args: unknown[]) => mockCategoriesFindMany(...args),
        findFirst: (...args: unknown[]) => mockCategoriesFindFirst(...args),
      },
    },
    insert: () => ({ values: mockInsertValues }),
    update: (table: { __table?: string }) => {
      if (table?.__table === "categories") {
        return { set: mockCategoriesUpdateSet };
      }
      if (table?.__table === "products") {
        return { set: mockProductsUpdateSet };
      }
      return { set: vi.fn(() => ({ where: vi.fn() })) };
    },
    delete: () => ({ where: mockDeleteWhere }),
  },
}));

vi.mock("@/lib/db/schema", () => ({
  categories: categoriesTable,
  products: productsTable,
}));

vi.mock("drizzle-orm", () => ({
  eq: (col: string, val: string) => ({ col, val, op: "eq" }),
  and: (...conditions: unknown[]) => ({ conditions, op: "and" }),
  ne: (col: string, val: string) => ({ col, val, op: "ne" }),
  desc: (col: string) => ({ col, op: "desc" }),
}));

function makeReq(body: unknown): NextRequest {
  return { json: () => Promise.resolve(body) } as unknown as NextRequest;
}

describe("/api/admin/categories CRUD", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.mockResolvedValue({ user: { role: "admin" } });
  });

  describe("GET", () => {
    it("returns 401 if not admin", async () => {
      mockAuth.mockResolvedValue(null);
      const { GET } = await import("@/app/api/admin/categories/route");
      const res = await GET();
      expect(res.status).toBe(401);
    });

    it("returns categories for admin", async () => {
      mockCategoriesFindMany.mockResolvedValue([
        { id: "c1", name: "Ring", priority: 10 },
        { id: "c2", name: "Chain", priority: 5 },
      ]);
      const { GET } = await import("@/app/api/admin/categories/route");
      const res = await GET();
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data).toHaveLength(2);
      expect(mockCategoriesFindMany).toHaveBeenCalled();
    });
  });

  describe("POST", () => {
    it("returns 401 if not admin", async () => {
      mockAuth.mockResolvedValue({ user: { role: "user" } });
      const { POST } = await import("@/app/api/admin/categories/route");
      const res = await POST(makeReq({ name: "A", nameMn: "Б", slug: "a" }));
      expect(res.status).toBe(401);
    });

    it("returns 400 when required fields are missing", async () => {
      const { POST } = await import("@/app/api/admin/categories/route");
      const res = await POST(makeReq({ name: "A", slug: "a" }));
      expect(res.status).toBe(400);
    });

    it("returns 409 when slug already exists", async () => {
      mockCategoriesFindFirst.mockResolvedValue({ id: "c1", slug: "gold" });
      const { POST } = await import("@/app/api/admin/categories/route");
      const res = await POST(
        makeReq({ name: "Gold", nameMn: "Алт", slug: "gold" })
      );
      expect(res.status).toBe(409);
    });

    it("creates category and defaults priority to 0", async () => {
      mockCategoriesFindFirst.mockResolvedValue(null);
      mockInsertReturning.mockResolvedValue([
        { id: "new-c", name: "Gold", nameMn: "Алт", slug: "gold", priority: 0, storefrontVisible: true },
      ]);

      const { POST } = await import("@/app/api/admin/categories/route");
      const res = await POST(
        makeReq({ name: "Gold", nameMn: "Алт", slug: "gold", priority: "oops" })
      );

      expect(res.status).toBe(200);
      expect(mockInsertValues).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "Gold",
          nameMn: "Алт",
          slug: "gold",
          priority: 0,
          storefrontVisible: true,
        })
      );
    });

    it("creates category with storefrontVisible: true when not provided", async () => {
      mockCategoriesFindFirst.mockResolvedValue(null);
      mockInsertReturning.mockResolvedValue([
        { id: "c2", name: "Rings", nameMn: "Бөгж", slug: "rings", priority: 0, storefrontVisible: true },
      ]);

      const { POST } = await import("@/app/api/admin/categories/route");
      await POST(makeReq({ name: "Rings", nameMn: "Бөгж", slug: "rings" }));

      expect(mockInsertValues).toHaveBeenCalledWith(
        expect.objectContaining({ storefrontVisible: true })
      );
    });

    it("creates category with storefrontVisible: false when explicitly set", async () => {
      mockCategoriesFindFirst.mockResolvedValue(null);
      mockInsertReturning.mockResolvedValue([
        { id: "c3", name: "Warehouse", nameMn: "Агуулах", slug: "warehouse", priority: 0, storefrontVisible: false },
      ]);

      const { POST } = await import("@/app/api/admin/categories/route");
      await POST(makeReq({ name: "Warehouse", nameMn: "Агуулах", slug: "warehouse", storefrontVisible: false }));

      expect(mockInsertValues).toHaveBeenCalledWith(
        expect.objectContaining({ storefrontVisible: false })
      );
    });

    it("storefrontVisible: null does NOT override existing value (treated as not-provided)", async () => {
      // After fix: only an explicit boolean overrides storefrontVisible in PATCH.
      // null/undefined → field omitted from DB update → existing DB value preserved.
      mockCategoriesFindFirst.mockResolvedValue(null);
      mockCategoriesUpdateReturning.mockResolvedValue([{ id: "c4", name: "X", nameMn: "X", slug: "x", storefrontVisible: false }]);

      const { PATCH } = await import("@/app/api/admin/categories/route");
      await PATCH(makeReq({ id: "c4", name: "X", nameMn: "X", slug: "x", storefrontVisible: null }));

      // storefrontVisible should NOT appear in the set payload when null
      const setArg = mockCategoriesUpdateSet.mock.calls[0][0];
      expect(Object.prototype.hasOwnProperty.call(setArg, "storefrontVisible")).toBe(false);
    });

    it("coerces empty description string to null", async () => {
      mockCategoriesFindFirst.mockResolvedValue(null);
      mockInsertReturning.mockResolvedValue([{ id: "c5", name: "A", nameMn: "Б", slug: "ab", description: null }]);

      const { POST } = await import("@/app/api/admin/categories/route");
      await POST(makeReq({ name: "A", nameMn: "Б", slug: "ab", description: "" }));

      expect(mockInsertValues).toHaveBeenCalledWith(
        expect.objectContaining({ description: null })
      );
    });

    it("returns 400 when name is empty string", async () => {
      const { POST } = await import("@/app/api/admin/categories/route");
      const res = await POST(makeReq({ name: "", nameMn: "Б", slug: "a" }));
      expect(res.status).toBe(400);
    });

    it("returns 400 when slug is empty string", async () => {
      const { POST } = await import("@/app/api/admin/categories/route");
      const res = await POST(makeReq({ name: "A", nameMn: "Б", slug: "" }));
      expect(res.status).toBe(400);
    });

    it("preserves numeric priority as-is (float not rounded)", async () => {
      // Documents that priority: 1.7 is stored as float — DB may cast to int, but API does not round
      mockCategoriesFindFirst.mockResolvedValue(null);
      mockInsertReturning.mockResolvedValue([{ id: "c6", name: "A", nameMn: "Б", slug: "a", priority: 1 }]);

      const { POST } = await import("@/app/api/admin/categories/route");
      await POST(makeReq({ name: "A", nameMn: "Б", slug: "a", priority: 1.7 }));

      expect(mockInsertValues).toHaveBeenCalledWith(
        expect.objectContaining({ priority: 1.7 })
      );
    });
  });

  describe("PATCH", () => {
    it("returns 400 on missing fields", async () => {
      const { PATCH } = await import("@/app/api/admin/categories/route");
      const res = await PATCH(makeReq({ id: "c1", name: "A" }));
      expect(res.status).toBe(400);
    });

    it("returns 409 on slug conflict", async () => {
      mockCategoriesFindFirst.mockResolvedValue({ id: "other", slug: "gold" });
      const { PATCH } = await import("@/app/api/admin/categories/route");
      const res = await PATCH(
        makeReq({ id: "c1", name: "Gold", nameMn: "Алт", slug: "gold" })
      );
      expect(res.status).toBe(409);
    });

    it("returns 404 if category not found", async () => {
      mockCategoriesFindFirst.mockResolvedValue(null);
      mockCategoriesUpdateReturning.mockResolvedValue([]);

      const { PATCH } = await import("@/app/api/admin/categories/route");
      const res = await PATCH(
        makeReq({ id: "missing", name: "Gold", nameMn: "Алт", slug: "gold" })
      );
      expect(res.status).toBe(404);
    });

    it("updates category and returns payload", async () => {
      mockCategoriesFindFirst.mockResolvedValue(null);
      mockCategoriesUpdateReturning.mockResolvedValue([
        { id: "c1", name: "Gold", nameMn: "Алт", slug: "gold", storefrontVisible: true },
      ]);

      const { PATCH } = await import("@/app/api/admin/categories/route");
      const res = await PATCH(
        makeReq({ id: "c1", name: "Gold", nameMn: "Алт", slug: "gold" })
      );

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.id).toBe("c1");
      expect(mockCategoriesUpdateSet).toHaveBeenCalledWith(
        expect.objectContaining({ name: "Gold", nameMn: "Алт", slug: "gold" })
      );
      // storefrontVisible not in request body → should not appear in set payload
      const setArg = mockCategoriesUpdateSet.mock.calls[0][0];
      expect(Object.prototype.hasOwnProperty.call(setArg, "storefrontVisible")).toBe(false);
    });

    it("updates storefrontVisible to false (warehouse-only)", async () => {
      mockCategoriesFindFirst.mockResolvedValue(null);
      mockCategoriesUpdateReturning.mockResolvedValue([
        { id: "c1", name: "Parts", nameMn: "Эд анги", slug: "parts", storefrontVisible: false },
      ]);

      const { PATCH } = await import("@/app/api/admin/categories/route");
      const res = await PATCH(
        makeReq({ id: "c1", name: "Parts", nameMn: "Эд анги", slug: "parts", storefrontVisible: false })
      );

      expect(res.status).toBe(200);
      expect(mockCategoriesUpdateSet).toHaveBeenCalledWith(
        expect.objectContaining({ storefrontVisible: false })
      );
    });

    it("omitting storefrontVisible in PATCH does not override existing value", async () => {
      // Key regression guard: a warehouse-only category updated by name only
      // must not have storefrontVisible silently flipped to true.
      mockCategoriesFindFirst.mockResolvedValue(null);
      mockCategoriesUpdateReturning.mockResolvedValue([{ id: "c1", name: "New Name", nameMn: "Шинэ нэр", slug: "a", storefrontVisible: false }]);

      const { PATCH } = await import("@/app/api/admin/categories/route");
      // No storefrontVisible in body
      await PATCH(makeReq({ id: "c1", name: "New Name", nameMn: "Шинэ нэр", slug: "a" }));

      const setArg = mockCategoriesUpdateSet.mock.calls[0][0];
      expect(Object.prototype.hasOwnProperty.call(setArg, "storefrontVisible")).toBe(false);
    });

    it("returns 400 when id is missing in PATCH", async () => {
      const { PATCH } = await import("@/app/api/admin/categories/route");
      const res = await PATCH(makeReq({ name: "A", nameMn: "Б", slug: "a" }));
      expect(res.status).toBe(400);
    });
  });

  describe("DELETE", () => {
    it("returns 401 if not admin", async () => {
      mockAuth.mockResolvedValue(null);
      const { DELETE } = await import("@/app/api/admin/categories/route");
      const res = await DELETE(makeReq({ id: "c1" }));
      expect(res.status).toBe(401);
    });

    it("returns 400 when id is missing", async () => {
      const { DELETE } = await import("@/app/api/admin/categories/route");
      const res = await DELETE(makeReq({}));
      expect(res.status).toBe(400);
    });

    it("clears product category before deleting category", async () => {
      const { DELETE } = await import("@/app/api/admin/categories/route");
      const res = await DELETE(makeReq({ id: "c1" }));

      expect(res.status).toBe(200);
      expect(mockProductsUpdateSet).toHaveBeenCalledWith({ categoryId: null });
      expect(mockDeleteWhere).toHaveBeenCalled();
      const data = await res.json();
      expect(data.success).toBe(true);
    });
  });
});
