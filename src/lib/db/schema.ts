import {
  pgTable,
  text,
  varchar,
  integer,
  decimal,
  boolean,
  timestamp,
  jsonb,
  uuid,
  pgEnum,
  index,
} from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";

// ── Enums ──────────────────────────────────────────
export const orderStatusEnum = pgEnum("order_status", [
  "pending",
  "paid",
  "processing",
  "shipped",
  "delivered",
  "cancelled",
]);

export const productSizeEnum = pgEnum("product_size", [
  "XS",
  "S",
  "M",
  "L",
  "XL",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "10",
  "11",
  "12",
  "13",
  "one-size",
]);

export const productColorEnum = pgEnum("product_color", [
  "gold",
  "rose-gold",
  "white-gold",
  "silver",
  "platinum",
  "black",
  "mixed",
]);

export const productMaterialEnum = pgEnum("product_material", [
  "gold-14k",
  "gold-18k",
  "gold-24k",
  "silver-sterling",
  "silver-925",
  "platinum",
  "stainless-steel",
]);

export const productStyleEnum = pgEnum("product_style", [
  "ring",
  "earring",
  "necklace",
  "bracelet",
  "pendant",
  "set",
]);

export const inventoryMovementTypeEnum = pgEnum("inventory_movement_type", [
  "stock_in",
  "stock_out",
  "adjustment",
  "order",
  "return",
]);

// ── Users ──────────────────────────────────────────
export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: varchar("name", { length: 255 }),
  email: varchar("email", { length: 255 }).notNull().unique(),
  emailVerified: timestamp("email_verified", { mode: "date" }),
  image: text("image"),
  password: text("password"),
  role: varchar("role", { length: 20 }).default("customer").notNull(),
  phone: varchar("phone", { length: 20 }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const accounts = pgTable("accounts", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  type: varchar("type", { length: 255 }).notNull(),
  provider: varchar("provider", { length: 255 }).notNull(),
  providerAccountId: varchar("provider_account_id", { length: 255 }).notNull(),
  refresh_token: text("refresh_token"),
  access_token: text("access_token"),
  expires_at: integer("expires_at"),
  token_type: varchar("token_type", { length: 255 }),
  scope: varchar("scope", { length: 255 }),
  id_token: text("id_token"),
  session_state: varchar("session_state", { length: 255 }),
});

export const sessions = pgTable("sessions", {
  id: uuid("id").defaultRandom().primaryKey(),
  sessionToken: varchar("session_token", { length: 255 }).notNull().unique(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  expires: timestamp("expires", { mode: "date" }).notNull(),
});

export const verificationTokens = pgTable("verification_tokens", {
  identifier: varchar("identifier", { length: 255 }).notNull(),
  token: varchar("token", { length: 255 }).notNull().unique(),
  expires: timestamp("expires", { mode: "date" }).notNull(),
});

// ── Categories ─────────────────────────────────────
export const categories = pgTable("categories", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  nameMn: varchar("name_mn", { length: 255 }).notNull(),
  slug: varchar("slug", { length: 255 }).notNull().unique(),
  description: text("description"),
  descriptionMn: text("description_mn"),
  image: text("image"),
  priority: integer("priority").default(0).notNull(),
  storefrontVisible: boolean("storefront_visible").default(true).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// ── Products ───────────────────────────────────────
export const products = pgTable("products", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  nameMn: varchar("name_mn", { length: 255 }).notNull(),
  slug: varchar("slug", { length: 255 }).notNull().unique(),
  description: text("description"),
  descriptionMn: text("description_mn"),
  price: decimal("price", { precision: 10, scale: 2 }).notNull(),
  costPrice: decimal("cost_price", { precision: 10, scale: 2 }),
  compareAtPrice: decimal("compare_at_price", { precision: 10, scale: 2 }),
  categoryId: uuid("category_id").references(() => categories.id, { onDelete: "set null" }),
  images: jsonb("images").$type<string[]>().default([]),
  featured: boolean("featured").default(false),
  active: boolean("active").default(true),
  material: varchar("material", { length: 255 }),
  materialMn: varchar("material_mn", { length: 255 }),
  hasColorCategory: boolean("has_color_category").default(false),
  colorOptions: jsonb("color_options"),
  hasMaterialCategory: boolean("has_material_category").default(false),
  materialOptions: jsonb("material_options"),
  hasStyleCategory: boolean("has_style_category").default(false),
  styleOptions: jsonb("style_options"),
  isOnline: boolean("is_online").default(true).notNull(),
  inventoryType: varchar("inventory_type", { length: 30 }).default("jewelry").notNull(),
  trackByWeight: boolean("track_by_weight").default(false).notNull(),
  deletedAt: timestamp("deleted_at", { mode: "date" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => ([
  index("products_category_id_idx").on(table.categoryId),
  index("products_active_idx").on(table.active),
  index("products_featured_idx").on(table.featured),
  index("products_is_online_idx").on(table.isOnline),
  index("products_inventory_type_idx").on(table.inventoryType),
  index("products_deleted_at_idx").on(table.deletedAt),
]));

// ── Product Variants (size + stock) ────────────────
export const productVariants = pgTable("product_variants", {
  id: uuid("id").defaultRandom().primaryKey(),
  productId: uuid("product_id")
    .notNull()
    .references(() => products.id, { onDelete: "cascade" }),
  size: varchar("size", { length: 20 }),
  color: varchar("color", { length: 50 }),
  colorMn: varchar("color_mn", { length: 50 }),
  stock: integer("stock").default(0).notNull(),
  onlineStock: integer("online_stock").default(0).notNull(),
  reservedOnlineStock: integer("reserved_online_stock").default(0).notNull(),
  offlineStock: integer("offline_stock").default(0).notNull(),
  totalWeightGrams: decimal("total_weight_grams", { precision: 12, scale: 3 }).default("0").notNull(),
  purityValue: integer("purity_value"),
  purityLabel: varchar("purity_label", { length: 30 }),
  sku: varchar("sku", { length: 100 }),
}, (table) => ([
  index("product_variants_product_id_idx").on(table.productId),
  index("product_variants_online_stock_idx").on(table.onlineStock),
  index("product_variants_reserved_online_stock_idx").on(table.reservedOnlineStock),
  index("product_variants_offline_stock_idx").on(table.offlineStock),
  index("product_variants_purity_value_idx").on(table.purityValue),
]));

// ── Orders ─────────────────────────────────────────
export const orders = pgTable("orders", {
  id: uuid("id").defaultRandom().primaryKey(),
  orderNumber: varchar("order_number", { length: 50 }).notNull().unique(),
  userId: uuid("user_id").references(() => users.id),
  customerName: varchar("customer_name", { length: 255 }).notNull(),
  customerEmail: varchar("customer_email", { length: 255 }),
  customerPhone: varchar("customer_phone", { length: 20 }).notNull(),
  shippingAddress: text("shipping_address").notNull(),
  city: varchar("city", { length: 100 }).notNull(),
  district: varchar("district", { length: 100 }),
  status: orderStatusEnum("status").default("pending").notNull(),
  subtotal: decimal("subtotal", { precision: 10, scale: 2 }).notNull(),
  shippingCost: decimal("shipping_cost", { precision: 10, scale: 2 }).default("0"),
  total: decimal("total", { precision: 10, scale: 2 }).notNull(),
  discount: decimal("discount", { precision: 10, scale: 2 }).default("0"),
  couponCode: varchar("coupon_code", { length: 50 }),
  qpayInvoiceId: varchar("qpay_invoice_id", { length: 255 }),
  qpayPaymentId: varchar("qpay_payment_id", { length: 255 }),
  notes: text("notes"),
  deletedAt: timestamp("deleted_at", { mode: "date" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => ([
  index("orders_user_id_idx").on(table.userId),
  index("orders_status_idx").on(table.status),
  index("orders_created_at_idx").on(table.createdAt),
]));

// ── Order Items ────────────────────────────────────
export const orderItems = pgTable("order_items", {
  id: uuid("id").defaultRandom().primaryKey(),
  orderId: uuid("order_id")
    .notNull()
    .references(() => orders.id, { onDelete: "cascade" }),
  productId: uuid("product_id")
    .references(() => products.id),
  variantId: uuid("variant_id").references(() => productVariants.id),
  name: varchar("name", { length: 255 }).notNull(),
  size: varchar("size", { length: 20 }),
  color: varchar("color", { length: 50 }),
  quantity: integer("quantity").notNull(),
  price: decimal("price", { precision: 10, scale: 2 }).notNull(),
}, (table) => ([
  index("order_items_order_id_idx").on(table.orderId),
]));

// ── Coupons ────────────────────────────────────────
export const coupons = pgTable("coupons", {
  id: uuid("id").defaultRandom().primaryKey(),
  code: varchar("code", { length: 50 }).notNull().unique(),
  type: varchar("type", { length: 20 }).notNull(), // "fixed" or "percent"
  value: decimal("value", { precision: 10, scale: 2 }).notNull(),
  minOrderAmount: decimal("min_order_amount", { precision: 10, scale: 2 }),
  maxUses: integer("max_uses"),
  usedCount: integer("used_count").default(0).notNull(),
  active: boolean("active").default(true).notNull(),
  expiresAt: timestamp("expires_at", { mode: "date" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// ── Store Settings ─────────────────────────────────
export const storeSettings = pgTable("store_settings", {
  id: uuid("id").defaultRandom().primaryKey(),
  key: varchar("key", { length: 100 }).notNull().unique(),
  value: text("value").notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// ── Audit Logs (admin activity tracking) ───────────
export const auditLogs = pgTable("audit_logs", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  userEmail: varchar("user_email", { length: 255 }),
  userName: varchar("user_name", { length: 255 }),
  action: varchar("action", { length: 50 }).notNull(), // create, update, delete
  entity: varchar("entity", { length: 50 }).notNull(), // product, order, category, ...
  entityId: varchar("entity_id", { length: 255 }),
  summary: varchar("summary", { length: 500 }),
  details: jsonb("details"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => ([
  index("audit_logs_created_at_idx").on(table.createdAt),
  index("audit_logs_user_id_idx").on(table.userId),
  index("audit_logs_entity_idx").on(table.entity),
]));

// ── Inventory Movements ───────────────────────────
export const inventoryMovements = pgTable("inventory_movements", {
  id: uuid("id").defaultRandom().primaryKey(),
  productId: uuid("product_id")
    .notNull()
    .references(() => products.id, { onDelete: "cascade" }),
  variantId: uuid("variant_id")
    .notNull()
    .references(() => productVariants.id, { onDelete: "cascade" }),
  orderId: uuid("order_id").references(() => orders.id, { onDelete: "set null" }),
  movementType: inventoryMovementTypeEnum("movement_type").notNull(),
  quantityDelta: integer("quantity_delta").default(0).notNull(),
  weightDeltaGrams: decimal("weight_delta_grams", { precision: 12, scale: 3 }).default("0").notNull(),
  channel: varchar("channel", { length: 20 }).default("manual").notNull(),
  note: text("note"),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => ([
  index("inventory_movements_product_id_idx").on(table.productId),
  index("inventory_movements_variant_id_idx").on(table.variantId),
  index("inventory_movements_order_id_idx").on(table.orderId),
  index("inventory_movements_type_idx").on(table.movementType),
  index("inventory_movements_created_at_idx").on(table.createdAt),
]));


// ── Relations ──────────────────────────────────────
export const usersRelations = relations(users, ({ many }) => ({
  orders: many(orders),
  accounts: many(accounts),
  sessions: many(sessions),
}));

export const categoriesRelations = relations(categories, ({ many }) => ({
  products: many(products),
}));

export const productsRelations = relations(products, ({ one, many }) => ({
  category: one(categories, {
    fields: [products.categoryId],
    references: [categories.id],
  }),
  variants: many(productVariants),
  orderItems: many(orderItems),
  inventoryMovements: many(inventoryMovements),
}));

export const productVariantsRelations = relations(productVariants, ({ one, many }) => ({
  product: one(products, {
    fields: [productVariants.productId],
    references: [products.id],
  }),
  inventoryMovements: many(inventoryMovements),
}));

export const ordersRelations = relations(orders, ({ one, many }) => ({
  user: one(users, {
    fields: [orders.userId],
    references: [users.id],
  }),
  items: many(orderItems),
  inventoryMovements: many(inventoryMovements),
}));

export const inventoryMovementsRelations = relations(inventoryMovements, ({ one }) => ({
  product: one(products, {
    fields: [inventoryMovements.productId],
    references: [products.id],
  }),
  variant: one(productVariants, {
    fields: [inventoryMovements.variantId],
    references: [productVariants.id],
  }),
  order: one(orders, {
    fields: [inventoryMovements.orderId],
    references: [orders.id],
  }),
  creator: one(users, {
    fields: [inventoryMovements.createdBy],
    references: [users.id],
  }),
}));

export const orderItemsRelations = relations(orderItems, ({ one }) => ({
  order: one(orders, {
    fields: [orderItems.orderId],
    references: [orders.id],
  }),
  product: one(products, {
    fields: [orderItems.productId],
    references: [products.id],
  }),
  variant: one(productVariants, {
    fields: [orderItems.variantId],
    references: [productVariants.id],
  }),
}));

export const accountsRelations = relations(accounts, ({ one }) => ({
  user: one(users, {
    fields: [accounts.userId],
    references: [users.id],
  }),
}));

export const sessionsRelations = relations(sessions, ({ one }) => ({
  user: one(users, {
    fields: [sessions.userId],
    references: [users.id],
  }),
}));

// ── Types ──────────────────────────────────────────
export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type Product = typeof products.$inferSelect;
export type NewProduct = typeof products.$inferInsert;
export type Category = typeof categories.$inferSelect;
export type ProductVariant = typeof productVariants.$inferSelect;
export type Order = typeof orders.$inferSelect;
export type NewOrder = typeof orders.$inferInsert;
export type OrderItem = typeof orderItems.$inferSelect;
export type InventoryMovement = typeof inventoryMovements.$inferSelect;
export type NewInventoryMovement = typeof inventoryMovements.$inferInsert;
export type Coupon = typeof coupons.$inferSelect;
export type StoreSetting = typeof storeSettings.$inferSelect;
export type AuditLog = typeof auditLogs.$inferSelect;
export type NewAuditLog = typeof auditLogs.$inferInsert;
