import { database, ensureSchema } from "@/db/mysql";
import { orderBrowserHash, orderBrowserToken } from "@/lib/order-view";
import type { Metadata } from "next";
import type { RowDataPacket } from "mysql2/promise";
import { cookies, headers } from "next/headers";
import { customerLanguageEnabled, resolveCustomerLocale, storefrontLocaleCookie } from "@/lib/storefront-locale";
import { customerMessage } from "@/lib/customer-messages";
import { whatsAppOrderHelp } from "@/lib/order-support";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Your Orders | Alpha Queen", robots: { index: false, follow: false } };

const steps = ["confirmed", "packed", "shipped", "delivered"];
const titles: Record<string, string> = {
  new: "Awaiting confirmation", confirmed: "Confirmed", packed: "Packed",
  shipped: "Shipped", delivered: "Delivered", cancelled: "Cancelled",
};

type OrderView = RowDataPacket & {
  id: string; status: string; advance_rupees: number | null; captured_at: Date | null; payment_status: string; total: number; created_at: Date; items_json: string; delhivery_awb: string | null; speed_post_awb: string | null;
};

export default async function YourOrdersPage() {
  const locale = customerLanguageEnabled ? resolveCustomerLocale(
    (await cookies()).get(storefrontLocaleCookie)?.value,
    (await headers()).get("accept-language") ?? undefined,
  ) : "en";
  const t = (key: Parameters<typeof customerMessage>[1], english: string) => customerMessage(locale, key, english);
  const statusKeys = { new: "awaiting", confirmed: "confirmed", packed: "packed", shipped: "shipped", delivered: "delivered", cancelled: "cancelled" } as const;
  const statusLabel = (status: string) => Object.hasOwn(statusKeys, status)
    ? t(statusKeys[status as keyof typeof statusKeys], titles[status])
    : t("processing", "Processing");
  const token = await orderBrowserToken();
  let orders: OrderView[] = [];
  let unavailable = false;
  if (token) {
    try {
      await ensureSchema();
      [orders] = await database().execute<OrderView[]>(
        `SELECT d.awb AS delhivery_awb, c.advance_rupees, c.captured_at, o.id, o.status, o.payment_status, o.total, o.created_at, o.items_json, s.awb AS speed_post_awb
         FROM order_view_access a JOIN orders o ON o.id = a.order_id
         LEFT JOIN delhivery_bookings d ON d.order_id=o.id
         LEFT JOIN cod_deposits c ON c.order_id=o.id
         LEFT JOIN order_speed_post s ON s.order_id = o.id
         WHERE a.browser_hash = ? ORDER BY o.created_at DESC LIMIT 50`, [orderBrowserHash(token)],
      );
    } catch { unavailable = true; }
  }
  return <main className="checkout-page" lang={locale}>
    <header className="checkout-header"><a href="/" className="logo">ALPHA QUEEN<span>cosmetics</span></a><a href="/#shop">{t("continueShop", "Continue shopping")}</a></header>
    <section className="your-orders">
      <h1>{t("yourOrders", "Your orders")}</h1>
      <p>{t("ordersIntro", "Orders placed using this browser appear here. Delivery status is updated by Alpha Queen.")}</p>
      {unavailable ? <p role="alert">{t("ordersUnavailable", "Orders could not be loaded. Please refresh and try again.")}</p> : !orders.length ?
        <p>{t("noOrders", "No orders are linked to this browser yet. For an earlier order, contact support with your order reference.")}</p> :
        orders.map((order) => {
          const items = JSON.parse(order.items_json) as { id?: string | number; name: string; qty: number; price: number }[];
          const index = steps.indexOf(order.status);
          return <article key={order.id} id={order.id} className="your-order-card">
            <h2>{order.id}</h2>
            <p>{new Intl.DateTimeFormat(`${locale}-IN`, { dateStyle: "medium", timeZone: "Asia/Kolkata" }).format(order.created_at)} · {order.payment_status === "paid" ? t("paid", "Paid") : order.captured_at ? (order.status==="cancelled" ? "COD advance received · check refund with support" : `Advance ₹${order.advance_rupees} received · COD balance ₹${Number(order.total)-Number(order.advance_rupees)}`) : t("paymentPending", "Payment pending")} · ₹{Number(order.total).toLocaleString("en-IN")}</p>
            <ul>{items.map((item, i) => <li key={i}>{item.qty} × {item.name}</li>)}</ul>
            <h3>{t("orderStatus", "Order status")}: {statusLabel(order.status)}</h3>
            {order.delhivery_awb && ["shipped","delivered"].includes(order.status) && <p><a href={"https://www.delhivery.com/track/package/"+order.delhivery_awb}>Track Delhivery · {order.delhivery_awb}</a></p>}
            {order.speed_post_awb && ["shipped", "delivered"].includes(order.status) && <p>
              India Post Speed Post · Article number: <strong>{order.speed_post_awb}</strong>{" "}
              <a href="https://www.indiapost.gov.in/" target="_blank" rel="noopener noreferrer">Track on India Post ↗</a>
            </p>}
            <p><a href={whatsAppOrderHelp(order.id)} target="_blank" rel="noopener noreferrer">Ask about this order on WhatsApp</a></p>
            {order.payment_status === "paid" && order.status === "new" && <p>{t("checkingFulfilment", "Payment received. We’re checking fulfilment before confirming your order.")}</p>}
            {order.status !== "cancelled" && <ol className="your-order-progress">{steps.map((step, i) => <li key={step} aria-current={index === i ? "step" : undefined} data-complete={i <= index}>{statusLabel(step)}</li>)}</ol>}
          </article>;
        })}
      <p>{t("needHelp", "Need help?")} <a href="mailto:care@alphaqueenofficial.com">{t("support", "Contact customer support")}</a>.</p>
    </section>
  </main>;
}
