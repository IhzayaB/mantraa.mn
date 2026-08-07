import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { products, productVariants } from "@/lib/db/schema";
import { eq, isNull } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { sanitizeSlug } from "@/lib/utils";
import { logAudit } from "@/lib/audit";
import { hasAdminPermission } from "@/lib/admin-permissions";

const INVENTORY_TYPES = new Set(["gold", "jewelry", "silver", "stone", "silver_stone", "coral", "other"]);

function toNonNegativeInt(value: unknown, fallback = 0): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.floor(value));
}

function toNonNegativeDecimalString(value: unknown, fallback = "0"): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(0, value).toFixed(3);
}

function normalizeSku(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toUpperCase();
  return normalized.length > 0 ? normalized : null;
}

export async function POST(req: NextRequest) {
  try {
    const session = await auth();
    if (!hasAdminPermission(session, "products.write")) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await req.json();
    const {
      name,
      nameMn,
      slug,
      description,
      descriptionMn,
      price,
      costPrice,
      compareAtPrice,
      material,
      materialMn,
      featured,
      categoryId,
      hasColorCategory,
      colorOptions,
      isOnline,
      inventoryType,
      trackByWeight,
      images: productImages,
      variants,
    } = body;

    const normalizedColorOptions = Array.from(
      new Set(
        (Array.isArray(colorOptions) ? colorOptions : [])
          .map((c) => (typeof c === "string" ? c.trim() : ""))
          .filter((c) => c.length > 0)
      )
    );

    const normalizedSkus = new Set<string>();
    for (const variant of Array.isArray(variants) ? variants : []) {
      const sku = normalizeSku(variant?.sku);
      if (!sku) continue;
      if (normalizedSkus.has(sku)) {
        return NextResponse.json({ error: `SKU давхцаж байна: ${sku}` }, { status: 409 });
      }
      normalizedSkus.add(sku);

      const existingSku = await db.query.productVariants.findFirst({
        where: eq(productVariants.sku, sku),
      });
      if (existingSku) {
        return NextResponse.json({ error: `SKU аль хэдийн ашиглагдаж байна: ${sku}` }, { status: 409 });
      }
    }

    const resolvedHasColorCategory =
      hasColorCategory === true || normalizedColorOptions.length > 0;

    if (!name || !nameMn || !slug || !price) {
      return NextResponse.json(
        { error: "Missing required fields" },
        { status: 400 }
      );
    }

    // Sanitize slug
    const cleanSlug = sanitizeSlug(slug);
    if (!cleanSlug) {
      return NextResponse.json(
        { error: "Slug буруу байна" },
        { status: 400 }
      );
    }

    if (isNaN(Number(price)) || Number(price) <= 0) {
      return NextResponse.json(
        { error: "Үнэ эерэг тоо байх ёстой" },
        { status: 400 }
      );
    }

    if (
      costPrice !== undefined &&
      costPrice !== null &&
      costPrice !== "" &&
      (isNaN(Number(costPrice)) || Number(costPrice) < 0)
    ) {
      return NextResponse.json(
        { error: "Авсан үнэ 0 буюу түүнээс их байх ёстой" },
        { status: 400 }
      );
    }

    if (
      inventoryType !== undefined &&
      (typeof inventoryType !== "string" || !INVENTORY_TYPES.has(inventoryType))
    ) {
      return NextResponse.json(
        { error: "Барааны төрлийн утга буруу байна" },
        { status: 400 }
      );
    }

    // Check slug uniqueness
    const existingSlug = await db.query.products.findFirst({
      where: eq(products.slug, cleanSlug),
    });
    if (existingSlug) {
      return NextResponse.json(
        { error: "Slug аль хэдийн бүртгэгдсэн байна. Өөр нэр оруулна уу." },
        { status: 409 }
      );
    }

    // Create product
    const [product] = await db
      .insert(products)
      .values({
        name,
        nameMn,
        slug: cleanSlug,
        description: description || null,
        descriptionMn: descriptionMn || null,
        price,
        costPrice:
          costPrice !== undefined && costPrice !== null && costPrice !== ""
            ? costPrice
            : null,
        compareAtPrice: compareAtPrice || null,
        material: material || null,
        materialMn: materialMn || null,
        featured: featured || false,
        active: true,
        categoryId: categoryId || null,
        hasColorCategory: resolvedHasColorCategory,
        colorOptions: resolvedHasColorCategory ? normalizedColorOptions : [],
        isOnline: isOnline !== undefined ? !!isOnline : true,
        inventoryType:
          typeof inventoryType === "string" && INVENTORY_TYPES.has(inventoryType)
            ? inventoryType
            : "jewelry",
        trackByWeight: trackByWeight !== undefined ? !!trackByWeight : false,
        images: productImages || [],
      })
      .returning();

    // Create variants
    if (variants && variants.length > 0) {
      await db.insert(productVariants).values(
        variants.map(
          (v: {
            size?: string;
            color?: string;
            colorMn?: string;
            stock: number;
            onlineStock?: number;
            offlineStock?: number;
            totalWeightGrams?: number;
            purityValue?: number;
            purityLabel?: string;
            sku?: string;
          }) => ({
            productId: product.id,
            size: v.size || null,
            color: v.color || null,
            colorMn: v.colorMn || null,
            stock:
              typeof v.stock === "number"
                ? toNonNegativeInt(v.stock)
                : typeof v.onlineStock === "number"
                ? toNonNegativeInt(v.onlineStock)
                : 0,
            onlineStock:
              typeof v.onlineStock === "number"
                ? toNonNegativeInt(v.onlineStock)
                : typeof v.stock === "number"
                ? toNonNegativeInt(v.stock)
                : 0,
            offlineStock: toNonNegativeInt(v.offlineStock),
            totalWeightGrams: toNonNegativeDecimalString(v.totalWeightGrams),
            purityValue:
              typeof v.purityValue === "number" && Number.isInteger(v.purityValue)
                ? Math.max(0, v.purityValue)
                : null,
            purityLabel:
              typeof v.purityLabel === "string" && v.purityLabel.trim().length > 0
                ? v.purityLabel.trim()
                : null,
            sku: normalizeSku(v.sku),
          })
        )
      );
    }

    await logAudit({
      session,
      action: "create",
      entity: "product",
      entityId: product.id,
      summary: `Бүтээгдэхүүн үүсгэв: ${product.nameMn}`,
    });

    return NextResponse.json({ id: product.id, slug: product.slug });
  } catch (error) {
    console.error("Create product error:", error);
    return NextResponse.json(
      { error: "Failed to create product" },
      { status: 500 }
    );
  }
}

export async function GET() {
  try {
    const session = await auth();
    if (!hasAdminPermission(session, "products.read")) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const allProducts = await db.query.products.findMany({
      where: isNull(products.deletedAt),
      with: { category: true, variants: true },
      orderBy: (products, { desc }) => [desc(products.createdAt)],
    });
    return NextResponse.json(allProducts);
  } catch (error) {
    console.error("Fetch products error:", error);
    return NextResponse.json(
      { error: "Failed to fetch products" },
      { status: 500 }
    );
  }
}
