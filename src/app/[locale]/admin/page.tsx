import { db } from "@/lib/db";
import { products, orders, orderItems, users, productVariants, inventoryMovements } from "@/lib/db/schema";
import { count, eq, sql, and, gte, isNull } from "drizzle-orm";
import { LOW_STOCK_THRESHOLD } from "@/lib/inventory";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  ShoppingBag,
  Package,
  Users,
  TrendingUp,
  AlertTriangle,
  ArrowUpRight,
  Clock,
  CheckCircle2,
  Truck,
  Ban,
  BarChart3,
  ClipboardList,
} from "lucide-react";
import { formatPrice } from "@/lib/utils";
import Link from "next/link";

export default async function AdminDashboardPage() {
  const now = new Date();
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

  // Run all independent queries in parallel
  const [
    [productCount],
    [orderCount],
    [userCount],
    [onlineRevenue],
    [offlineRevenue],
    [weekOrders],
    [monthOnlineRevenue],
    [monthOfflineRevenue],
    [inventorySummary],
    statusBreakdown,
    topProducts,
    lowStockItems,
    recentOrders,
    dailyRevenue,
  ] = await Promise.all([
    db.select({ count: count() }).from(products),
    db.select({ count: count() }).from(orders).where(isNull(orders.deletedAt)),
    db.select({ count: count() }).from(users),
    db
      .select({ total: sql<string>`COALESCE(SUM(${orders.total}::numeric), 0)` })
      .from(orders)
      .where(and(eq(orders.status, "paid"), isNull(orders.deletedAt))),
    db
      .select({ total: sql<string>`COALESCE(SUM(ABS(${inventoryMovements.quantityDelta}) * COALESCE(${products.price}::numeric, 0)), 0)` })
      .from(inventoryMovements)
      .innerJoin(products, eq(inventoryMovements.productId, products.id))
      .where(
        and(
          eq(inventoryMovements.channel, "offline-sale"),
          eq(inventoryMovements.movementType, "order"),
          sql`${inventoryMovements.quantityDelta} < 0`
        )
      ),
    db
      .select({ count: count() })
      .from(orders)
      .where(and(gte(orders.createdAt, sevenDaysAgo), isNull(orders.deletedAt))),
    db
      .select({ total: sql<string>`COALESCE(SUM(${orders.total}::numeric), 0)` })
      .from(orders)
      .where(and(eq(orders.status, "paid"), gte(orders.createdAt, thirtyDaysAgo), isNull(orders.deletedAt))),
    db
      .select({ total: sql<string>`COALESCE(SUM(ABS(${inventoryMovements.quantityDelta}) * COALESCE(${products.price}::numeric, 0)), 0)` })
      .from(inventoryMovements)
      .innerJoin(products, eq(inventoryMovements.productId, products.id))
      .where(
        and(
          eq(inventoryMovements.channel, "offline-sale"),
          eq(inventoryMovements.movementType, "order"),
          sql`${inventoryMovements.quantityDelta} < 0`,
          gte(inventoryMovements.createdAt, thirtyDaysAgo)
        )
      ),
    // Inventory quick summary for the dashboard panel
    db
      .select({
        onlineTotal: sql<number>`COALESCE(SUM(${productVariants.onlineStock}), 0)::int`,
        offlineTotal: sql<number>`COALESCE(SUM(${productVariants.offlineStock}), 0)::int`,
        lowCount: sql<number>`COUNT(*) FILTER (WHERE (${productVariants.onlineStock} + ${productVariants.offlineStock}) <= ${LOW_STOCK_THRESHOLD} AND ${products.active} = true)::int`,
        outCount: sql<number>`COUNT(*) FILTER (WHERE (${productVariants.onlineStock} + ${productVariants.offlineStock}) = 0 AND ${products.active} = true)::int`,
        weightTotal: sql<string>`COALESCE(SUM(${productVariants.totalWeightGrams}), 0)::numeric(12,3)`,
      })
      .from(productVariants)
      .innerJoin(products, eq(productVariants.productId, products.id))
      .where(sql`${products.active} = true`),
    db
      .select({ status: orders.status, count: count() })
      .from(orders)
      .where(isNull(orders.deletedAt))
      .groupBy(orders.status),
    db
      .select({
        name: orderItems.name,
        productId: orderItems.productId,
        totalQty: sql<number>`SUM(${orderItems.quantity})`.as("total_qty"),
        totalRevenue: sql<string>`SUM(${orderItems.price}::numeric * ${orderItems.quantity})`.as("total_revenue"),
      })
      .from(orderItems)
      .innerJoin(orders, eq(orderItems.orderId, orders.id))
      .where(and(
        sql`${orders.status} IN ('paid', 'processing', 'shipped', 'delivered')`,
        isNull(orders.deletedAt)
      ))
      .groupBy(orderItems.productId, orderItems.name)
      .orderBy(sql`total_qty DESC`)
      .limit(5),
    // Fixed: use online_stock + offline_stock, not the legacy stock column
    db
      .select({
        variantId: productVariants.id,
        size: productVariants.size,
        onlineStock: productVariants.onlineStock,
        offlineStock: productVariants.offlineStock,
        productName: products.nameMn,
        productId: products.id,
      })
      .from(productVariants)
      .innerJoin(products, eq(productVariants.productId, products.id))
      .where(
        sql`${products.active} = true AND (${productVariants.onlineStock} + ${productVariants.offlineStock}) <= ${LOW_STOCK_THRESHOLD}`
      )
      .orderBy(sql`${productVariants.onlineStock} + ${productVariants.offlineStock}`)
      .limit(10),
    db.query.orders.findMany({
      where: isNull(orders.deletedAt),
      orderBy: (orders, { desc }) => [desc(orders.createdAt)],
      limit: 8,
      with: { items: true },
    }),
    db
      .select({
        day: sql<string>`TO_CHAR(${orders.createdAt}, 'MM/DD')`.as("day"),
        revenue: sql<string>`COALESCE(SUM(${orders.total}::numeric), 0)`.as("revenue"),
        count: count(),
      })
      .from(orders)
      .where(and(gte(orders.createdAt, sevenDaysAgo), eq(orders.status, "paid"), isNull(orders.deletedAt)))
      .groupBy(sql`TO_CHAR(${orders.createdAt}, 'MM/DD')`)
      .orderBy(sql`TO_CHAR(${orders.createdAt}, 'MM/DD')`),
  ]);

  const statusMap = Object.fromEntries(
    statusBreakdown.map((s) => [s.status, s.count])
  );

  const onlineRevenueTotal = Number(onlineRevenue?.total ?? 0);
  const offlineRevenueTotal = Number(offlineRevenue?.total ?? 0);
  const totalRevenue = onlineRevenueTotal + offlineRevenueTotal;

  const monthOnlineRevenueTotal = Number(monthOnlineRevenue?.total ?? 0);
  const monthOfflineRevenueTotal = Number(monthOfflineRevenue?.total ?? 0);
  const monthRevenueTotal = monthOnlineRevenueTotal + monthOfflineRevenueTotal;

  const maxDailyRevenue = Math.max(
    ...dailyRevenue.map((d) => Number(d.revenue)),
    1
  );

  const statusConfig: Record<string, { icon: React.ReactNode; label: string; color: string }> = {
    pending: { icon: <Clock className="h-3.5 w-3.5" />, label: "Хүлээгдэж буй", color: "bg-yellow-100 text-yellow-700" },
    paid: { icon: <CheckCircle2 className="h-3.5 w-3.5" />, label: "Төлөгдсөн", color: "bg-green-100 text-green-700" },
    processing: { icon: <Package className="h-3.5 w-3.5" />, label: "Бэлтгэж буй", color: "bg-blue-100 text-blue-700" },
    shipped: { icon: <Truck className="h-3.5 w-3.5" />, label: "Илгээсэн", color: "bg-indigo-100 text-indigo-700" },
    delivered: { icon: <CheckCircle2 className="h-3.5 w-3.5" />, label: "Хүргэсэн", color: "bg-purple-100 text-purple-700" },
    cancelled: { icon: <Ban className="h-3.5 w-3.5" />, label: "Цуцлагдсан", color: "bg-red-100 text-red-700" },
  };

  return (
    <div className="space-y-6">
      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-4 sm:p-6">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs sm:text-sm text-muted-foreground">Нийт орлого</span>
              <TrendingUp className="h-4 w-4 text-green-500" />
            </div>
            <p className="text-xl sm:text-2xl font-bold">{formatPrice(String(totalRevenue))}</p>
            <p className="text-xs text-muted-foreground mt-1">
              Сар: {formatPrice(String(monthRevenueTotal))}
            </p>
            <p className="text-xs text-muted-foreground mt-1">
              Онлайн: {formatPrice(String(onlineRevenueTotal))} | Оффлайн: {formatPrice(String(offlineRevenueTotal))}
            </p>
            <p className="text-xs text-muted-foreground mt-1">
              Сар (Он/Оф): {formatPrice(String(monthOnlineRevenueTotal))} / {formatPrice(String(monthOfflineRevenueTotal))}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4 sm:p-6">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs sm:text-sm text-muted-foreground">Захиалга</span>
              <Package className="h-4 w-4 text-blue-500" />
            </div>
            <p className="text-xl sm:text-2xl font-bold">{orderCount.count}</p>
            <p className="text-xs text-muted-foreground mt-1">
              7 хоног: +{weekOrders.count}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4 sm:p-6">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs sm:text-sm text-muted-foreground">Бүтээгдэхүүн</span>
              <ShoppingBag className="h-4 w-4 text-purple-500" />
            </div>
            <p className="text-xl sm:text-2xl font-bold">{productCount.count}</p>
            <p className="text-xs text-muted-foreground mt-1">
              {lowStockItems.length > 0 ? (
                <span className="text-orange-500">{lowStockItems.length} бага үлдэгдэл</span>
              ) : (
                "Нөөц хангалттай"
              )}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4 sm:p-6">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs sm:text-sm text-muted-foreground">Хэрэглэгч</span>
              <Users className="h-4 w-4 text-orange-500" />
            </div>
            <p className="text-xl sm:text-2xl font-bold">{userCount.count}</p>
            <p className="text-xs text-muted-foreground mt-1">
              Бүртгэлтэй
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Inventory quick-status panel */}
      <div className="rounded-lg border bg-card overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b bg-muted/30">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-muted-foreground" />
            <span className="font-semibold text-sm">Агуулахын дүн</span>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <Link href="/admin/stock" className="flex items-center gap-1 text-muted-foreground hover:text-foreground transition-colors">
              <ClipboardList className="h-3.5 w-3.5" />
              Нөөц засах
            </Link>
            <span className="text-muted-foreground">·</span>
            <Link href="/admin/inventory" className="flex items-center gap-1 text-muted-foreground hover:text-foreground transition-colors">
              <BarChart3 className="h-3.5 w-3.5" />
              Агуулах →
            </Link>
          </div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 divide-x divide-y sm:divide-y-0">
          <div className="px-4 py-3">
            <p className="text-xs text-muted-foreground mb-1">Онлайн нөөц</p>
            <p className="text-xl font-bold">{Number(inventorySummary?.onlineTotal ?? 0).toLocaleString("mn-MN")}</p>
            <p className="text-[11px] text-muted-foreground mt-0.5">ширхэг</p>
          </div>
          <div className="px-4 py-3">
            <p className="text-xs text-muted-foreground mb-1">Оффлайн нөөц</p>
            <p className="text-xl font-bold">{Number(inventorySummary?.offlineTotal ?? 0).toLocaleString("mn-MN")}</p>
            <p className="text-[11px] text-muted-foreground mt-0.5">ширхэг</p>
          </div>
          <div className="px-4 py-3">
            <p className="text-xs text-muted-foreground mb-1">Нийт жин</p>
            <p className="text-xl font-bold">
              {Number(inventorySummary?.weightTotal ?? 0).toLocaleString("mn-MN", { maximumFractionDigits: 1 })}
            </p>
            <p className="text-[11px] text-muted-foreground mt-0.5">грамм</p>
          </div>
          <div className="px-4 py-3">
            <p className="text-xs text-muted-foreground mb-1">Нөөцийн анхаарал</p>
            <div className="flex items-center gap-3 mt-1">
              {Number(inventorySummary?.outCount ?? 0) > 0 ? (
                <div className="flex items-center gap-1">
                  <span className="inline-block h-2 w-2 rounded-full bg-rose-500" />
                  <span className="text-sm font-semibold text-rose-600">{inventorySummary?.outCount} дууссан</span>
                </div>
              ) : null}
              {Number(inventorySummary?.lowCount ?? 0) > 0 ? (
                <div className="flex items-center gap-1">
                  <span className="inline-block h-2 w-2 rounded-full bg-amber-500" />
                  <span className="text-sm font-semibold text-amber-600">{inventorySummary?.lowCount} бага</span>
                </div>
              ) : null}
              {Number(inventorySummary?.outCount ?? 0) === 0 && Number(inventorySummary?.lowCount ?? 0) === 0 && (
                <span className="text-sm text-emerald-600 font-medium">✓ Хэвийн</span>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Revenue Chart (bar chart with CSS) */}
        <Card className="lg:col-span-2">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">7 хоногийн орлого</CardTitle>
          </CardHeader>
          <CardContent>
            {dailyRevenue.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-8">
                Сүүлийн 7 хоногт төлөгдсөн захиалга байхгүй
              </p>
            ) : (
              <div className="flex items-end gap-2 h-40">
                {dailyRevenue.map((d) => {
                  const height = Math.max(
                    (Number(d.revenue) / maxDailyRevenue) * 100,
                    4
                  );
                  return (
                    <div key={d.day} className="flex-1 flex flex-col items-center gap-1">
                      <span className="text-[10px] text-muted-foreground">
                        {formatPrice(d.revenue)}
                      </span>
                      <div
                        className="w-full bg-primary/80 rounded-t-md transition-all hover:bg-primary"
                        style={{ height: `${height}%` }}
                        title={`${d.day}: ${formatPrice(d.revenue)} (${d.count} захиалга)`}
                      />
                      <span className="text-[10px] text-muted-foreground">{d.day}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Order Status Breakdown */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Захиалгын төлөв</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {Object.entries(statusConfig).map(([status, config]) => {
              const cnt = statusMap[status] || 0;
              if (cnt === 0) return null;
              return (
                <div key={status} className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium ${config.color}`}>
                      {config.icon}
                      {config.label}
                    </span>
                  </div>
                  <span className="font-semibold text-sm">{cnt}</span>
                </div>
              );
            })}
            {statusBreakdown.length === 0 && (
              <p className="text-sm text-muted-foreground text-center py-4">
                Захиалга байхгүй
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Top Selling Products */}
        <Card>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base">Шилдэг бүтээгдэхүүн</CardTitle>
              <Link href="/admin/products" className="text-xs text-primary hover:underline">
                Бүгдийг харах →
              </Link>
            </div>
          </CardHeader>
          <CardContent>
            {topProducts.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-4">
                Борлуулалтын мэдээлэл байхгүй
              </p>
            ) : (
              <div className="space-y-3">
                {topProducts.map((p, i) => (
                  <div key={p.productId} className="flex items-center gap-3">
                    <span className="text-sm font-bold text-muted-foreground w-5">
                      {i + 1}.
                    </span>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate">{p.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {p.totalQty} ширхэг • {formatPrice(p.totalRevenue)}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Low Stock Alert */}
        <Card>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base flex items-center gap-2">
                {lowStockItems.length > 0 && <AlertTriangle className="h-4 w-4 text-orange-500" />}
                Бага үлдэгдэлтэй
              </CardTitle>
              <Link href="/admin/stock" className="text-xs text-primary hover:underline">
                Бүтээгдэхүүн →
              </Link>
            </div>
          </CardHeader>
          <CardContent>
            {lowStockItems.length === 0 ? (
              <p className="text-sm text-green-600 text-center py-4">
                ✅ Бүх бүтээгдэхүүний нөөц хангалттай
              </p>
            ) : (
              <div className="space-y-2">
                {lowStockItems.map((item) => {
                  const total = (item.onlineStock ?? 0) + (item.offlineStock ?? 0);
                  return (
                    <div key={item.variantId} className="flex items-center justify-between">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm truncate">{item.productName}</p>
                        <p className="text-xs text-muted-foreground">
                          {item.size}
                          {item.onlineStock != null && (
                            <span className="ml-1 text-muted-foreground">
                              (онлайн: {item.onlineStock} / оффлайн: {item.offlineStock})
                            </span>
                          )}
                        </p>
                      </div>
                      <Badge variant={total === 0 ? "destructive" : "secondary"} className="shrink-0 ml-2">
                        {total === 0 ? "Дууссан" : `${total} ш`}
                      </Badge>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Recent Orders */}
      <Card>
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between">
            <CardTitle className="text-base">Сүүлийн захиалгууд</CardTitle>
            <Link href="/admin/orders" className="text-xs text-primary hover:underline flex items-center gap-1">
              Бүгдийг харах <ArrowUpRight className="h-3 w-3" />
            </Link>
          </div>
        </CardHeader>
        <CardContent>
          {recentOrders.length === 0 ? (
            <p className="text-muted-foreground text-center py-8 text-sm">
              Захиалга байхгүй
            </p>
          ) : (
            <div className="overflow-x-auto -mx-6">
              <table className="w-full text-sm min-w-[600px]">
                <thead>
                  <tr className="border-b text-muted-foreground">
                    <th className="text-left py-2.5 px-6 font-medium">Дугаар</th>
                    <th className="text-left py-2.5 px-2 font-medium">Захиалагч</th>
                    <th className="text-left py-2.5 px-2 font-medium">Төлөв</th>
                    <th className="text-right py-2.5 px-2 font-medium">Дүн</th>
                    <th className="text-right py-2.5 px-6 font-medium">Огноо</th>
                  </tr>
                </thead>
                <tbody>
                  {recentOrders.map((order) => {
                    const sc = statusConfig[order.status] || statusConfig.pending;
                    return (
                      <tr key={order.id} className="border-b last:border-0 hover:bg-secondary/50">
                        <td className="py-2.5 px-6 font-mono text-xs">
                          {order.orderNumber}
                        </td>
                        <td className="py-2.5 px-2">
                          <p className="font-medium text-sm">{order.customerName}</p>
                          <p className="text-xs text-muted-foreground">{order.customerPhone}</p>
                        </td>
                        <td className="py-2.5 px-2">
                          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium ${sc.color}`}>
                            {sc.icon}
                            {sc.label}
                          </span>
                        </td>
                        <td className="py-2.5 px-2 text-right font-medium">
                          {formatPrice(order.total)}
                        </td>
                        <td className="py-2.5 px-6 text-right text-muted-foreground text-xs">
                          {new Date(order.createdAt).toLocaleDateString("mn-MN")}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

    </div>
  );
}
