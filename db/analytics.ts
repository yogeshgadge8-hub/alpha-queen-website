import type { RowDataPacket } from "mysql2/promise";
import { database, ensureSchema } from "@/db/mysql";
import { trafficReport } from "@/db/traffic";
import { razorpayConfig } from "@/lib/razorpay";
import { estimatedOrderGst } from "@/lib/report-product-gst";
import { emptySales, reportRange, salesDay } from "@/lib/sales-report";

export type AnalyticsSettings = {
  gstRate: number;
  packagingPerOrder: number;
  courierPerOrder: number;
  gatewayRate: number;
  gatewayGstRate: number;
  adsPerOrder: number;
  softwarePerOrder: number;
  otherPerOrder: number;
};

type SettingsRow = RowDataPacket & {
  gst_rate: number; packaging_per_order: number; courier_per_order: number; gateway_rate: number;
  gateway_gst_rate: number; ads_per_order: number; software_per_order: number; other_per_order: number;
};
type OrderRow = RowDataPacket & { id: string; source: string; total: number; payment_status: string; status: string; items_json: string; created_at: Date; gateway_paid: number };
type ProductRow = RowDataPacket & { id: number; name: string; price: number; purchase_cost: number; stock: number; low_stock_threshold: number; active: number };

const mapSettings = (row: SettingsRow): AnalyticsSettings => ({
  gstRate: Number(row.gst_rate), packagingPerOrder: Number(row.packaging_per_order), courierPerOrder: Number(row.courier_per_order),
  gatewayRate: Number(row.gateway_rate), gatewayGstRate: Number(row.gateway_gst_rate), adsPerOrder: Number(row.ads_per_order),
  softwarePerOrder: Number(row.software_per_order), otherPerOrder: Number(row.other_per_order),
});

async function readSettings() {
  const [rows] = await database().query<SettingsRow[]>("SELECT * FROM analytics_settings WHERE id = 1 LIMIT 1");
  if (!rows[0]) throw new Error("Analytics settings are not configured");
  return mapSettings(rows[0]);
}

const safeNumber = (value: unknown, max: number) => {
  const number = Math.round(Number(value) * 100) / 100;
  if (!Number.isFinite(number) || number < 0 || number > max) throw new Error("Enter valid analytics costs");
  return number;
};

export async function updateAnalyticsSettings(value: unknown) {
  await ensureSchema();
  const body = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const settings: AnalyticsSettings = {
    gstRate: safeNumber(body.gstRate, 100), packagingPerOrder: safeNumber(body.packagingPerOrder, 1_000_000),
    courierPerOrder: safeNumber(body.courierPerOrder, 1_000_000), gatewayRate: safeNumber(body.gatewayRate, 100),
    gatewayGstRate: safeNumber(body.gatewayGstRate, 100), adsPerOrder: safeNumber(body.adsPerOrder, 1_000_000),
    softwarePerOrder: safeNumber(body.softwarePerOrder, 1_000_000), otherPerOrder: safeNumber(body.otherPerOrder, 1_000_000),
  };
  await database().execute(`UPDATE analytics_settings SET gst_rate=?, packaging_per_order=?, courier_per_order=?, gateway_rate=?,
    gateway_gst_rate=?, ads_per_order=?, software_per_order=?, other_per_order=?, updated_at=? WHERE id=1`,
    [settings.gstRate, settings.packagingPerOrder, settings.courierPerOrder, settings.gatewayRate, settings.gatewayGstRate,
      settings.adsPerOrder, settings.softwarePerOrder, settings.otherPerOrder, new Date()]);
  return settings;
}

export async function analyticsSnapshot(query = new URLSearchParams()) {
  const range = reportRange(query);
  await ensureSchema();
  const [settings, orderResult, productResult] = await Promise.all([
    readSettings(),
    database().query<OrderRow[]>(`SELECT o.id,o.source,o.total,o.payment_status,o.status,o.items_json,o.created_at,
      EXISTS(SELECT 1 FROM razorpay_orders r WHERE r.order_id=o.id AND r.payment_id IS NOT NULL) AS gateway_paid
      FROM orders o ORDER BY o.created_at DESC`),
    database().query<ProductRow[]>(`SELECT p.id, p.name, p.price, p.purchase_cost, COALESCE(i.stock,0) AS stock,
      COALESCE(i.low_stock_threshold,5) AS low_stock_threshold, p.active FROM store_products p LEFT JOIN inventory i ON i.product_id=p.id ORDER BY p.id`),
  ]);
  const orders = orderResult[0];
  const products = productResult[0];
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const paid = orders.filter((order) => order.payment_status === "paid" && order.status !== "cancelled");
  const monthOrders = orders.filter((order) => new Date(order.created_at) >= monthStart && order.status !== "cancelled");
  const monthPaid = paid.filter((order) => new Date(order.created_at) >= monthStart);
  const productById = new Map(products.map((product) => [String(product.id), product]));
  const productByName = new Map(products.map((product) => [product.name.trim().toLowerCase(), product]));
  const orderProfit = (order: OrderRow) => {
    const items = JSON.parse(order.items_json) as Array<{ id?: string; name?: string; qty?: number; price?: number }>;
    const resolveProduct = (item: typeof items[number]) => productById.get(String(item.id ?? "")) ?? productByName.get(String(item.name ?? "").trim().toLowerCase());
    let missingCost = false;
    const productCost = items.reduce((sum, item) => {
      const product = resolveProduct(item);
      if (!product || Number(product.purchase_cost) <= 0) missingCost = true;
      return sum + Number(product?.purchase_cost ?? 0) * Math.max(1, Number(item.qty) || 1);
    }, 0);
    const total = Number(order.total);
    const gst = order.source === "direct" ? estimatedOrderGst(total, settings.gstRate, items.map((item) => ({
      productId: Number(resolveProduct(item)?.id ?? -1), unitPrice: item.price, quantity: item.qty,
    }))) : total - total / (1 + settings.gstRate / 100);
    const revenueBeforeGst = total - gst;
    const direct = order.source === "direct";
    const gateway = direct && !Number(order.gateway_paid) ? 0 : total * settings.gatewayRate / 100 * (1 + settings.gatewayGstRate / 100);
    const packaging = direct ? 0 : settings.packagingPerOrder;
    const courier = direct ? 0 : settings.courierPerOrder;
    const fixed = packaging + courier + settings.adsPerOrder + settings.softwarePerOrder + settings.otherPerOrder;
    return { profit: revenueBeforeGst - productCost - gateway - fixed, productCost, missingCost, gst, gateway, packaging, courier };
  };
  const summarize = (list: OrderRow[]) => list.reduce((summary, order) => {
    const result = orderProfit(order);
    return { revenue: summary.revenue + Number(order.total), netProfit: summary.netProfit + result.profit,
      productCost: summary.productCost + result.productCost, missingCostOrders: summary.missingCostOrders + (result.missingCost ? 1 : 0) };
  }, { revenue: 0, netProfit: 0, productCost: 0, missingCostOrders: 0 });
  const lifetime = summarize(paid);
  const month = summarize(monthPaid);
  const report = emptySales();
  const days = new Map<string, ReturnType<typeof emptySales>>();
  for (const order of orders) {
    if (order.status === "cancelled") continue;
    const date = salesDay(new Date(order.created_at));
    if (date < range.from || date > range.to) continue;
    const day = days.get(date) ?? emptySales();
    days.set(date, day);
    const paidOrder = order.payment_status === "paid";
    const result = paidOrder ? orderProfit(order) : null;
    for (const total of [report, day]) {
      total.orders++;
      if (!result) { total.pending++; continue; }
      total.paid++;
      total.revenue += Number(order.total);
      total.gst += result.gst;
      total.productCost += result.productCost;
      total.gateway += result.gateway;
      total.packaging += result.packaging;
      total.courier += result.courier;
      total.ads += settings.adsPerOrder;
      total.software += settings.softwarePerOrder;
      total.other += settings.otherPerOrder;
      total.profit += result.profit;
      total.missingCost += Number(result.missingCost);
    }
  }
  const availableStock = products.reduce((sum, product) => sum + Number(product.stock), 0);
  const inventoryCostValue = products.reduce((sum, product) => sum + Number(product.stock) * Number(product.purchase_cost), 0);
  return {
    generatedAt: new Date().toISOString(), settings,
    traffic: await trafficReport(range).catch(() => null),
    report: { ...range, ...report, daily: [...days].sort(([a],[b]) => b.localeCompare(a)).map(([date, values]) => ({ date, ...values })) },
    totals: { totalOrders: orders.length, paidOrders: paid.length, pendingOrders: orders.filter((order) => order.payment_status === "pending" && order.status !== "cancelled").length,
      lifetimeRevenue: lifetime.revenue, lifetimeNetProfit: lifetime.netProfit, monthOrders: monthOrders.length, monthPaidOrders: monthPaid.length,
      monthRevenue: month.revenue, monthNetProfit: month.netProfit, availableStock, inventoryCostValue, missingCostOrders: month.missingCostOrders },
    products: products.map((product) => ({ id: Number(product.id), name: product.name, sellingPrice: Number(product.price), purchaseCost: Number(product.purchase_cost),
      stock: Number(product.stock), lowStockThreshold: Number(product.low_stock_threshold), active: Boolean(product.active), stockValue: Number(product.stock) * Number(product.purchase_cost) })),
    integrations: {
      smtp: Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASSWORD && process.env.SMTP_FROM),
      emailOtp: Boolean(process.env.SMTP_HOST && process.env.EMAIL_OTP_SECRET),
      paymentGateway: Boolean(razorpayConfig()),
      paymentProvider: razorpayConfig() ? "Razorpay" : "Not configured",
    },
  };
}
