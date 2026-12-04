import { database, ensureSchema } from "@/db/mysql";
import { orderBrowserHash, orderBrowserToken } from "@/lib/order-view";
import type { Metadata } from "next";
import type { RowDataPacket } from "mysql2/promise";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Your Orders | Alpha Queen", robots: { index: false, follow: false } };

const steps = ["confirmed", "packed", "shipped", "delivered"];
const titles: Record<string, string> = {
  new: "Awaiting confirmation", confirmed: "Confirmed", packed: "Packed",
  shipped: "Shipped", delivered: "Delivered", cancelled: "Cancelled",
};

type OrderView = RowDataPacket & {
  id: string; status: string; payment_status: string; total: number; created_at: Date; items_json: string;
};

export default async function YourOrdersPage() {
  const token = await orderBrowserToken();
  let orders: OrderView[] = [];
  let unavailable = false;
  if (token) {
    try {
      await ensureSchema();
      [orders] = await database().execute<OrderView[]>(
        `SELECT o.id, o.status, o.payment_status, o.total, o.created_at, o.items_json
         FROM order_view_access a JOIN orders o ON o.id = a.order_id
         WHERE a.browser_hash = ? ORDER BY o.created_at DESC LIMIT 50`, [orderBrowserHash(token)],
      );
    } catch { unavailable = true; }
  }
  return <main className="checkout-page">
    <header className="checkout-header"><a href="/" className="logo">ALPHA QUEEN<span>cosmetics</span></a><a href="/#shop">Continue shopping</a></header>
    <section className="your-orders">
      <h1>Your orders</h1>
      <p>Orders placed using this browser appear here. Delivery status is updated by Alpha Queen.</p>
      {unavailable ? <p role="alert">Orders could not be loaded. Please refresh and try again.</p> : !orders.length ?
        <p>No orders are linked to this browser yet. For an earlier order, contact support with your order reference.</p> :
        orders.map((order) => {
          const items = JSON.parse(order.items_json) as { name: string; qty: number; price: number }[];
          const index = steps.indexOf(order.status);
          return <article key={order.id} id={order.id} className="your-order-card">
            <h2>{order.id}</h2>
            <p>{new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" }).format(order.created_at)} · {order.payment_status === "paid" ? "Paid" : "Payment pending"} · ₹{Number(order.total).toLocaleString("en-IN")}</p>
            <ul>{items.map((item, i) => <li key={i}>{item.qty} × {item.name}</li>)}</ul>
            <h3>Order status: {titles[order.status] ?? "Processing"}</h3>
            {order.payment_status === "paid" && order.status === "new" && <p>Payment received. We’re checking fulfilment before confirming your order.</p>}
            {order.status !== "cancelled" && <ol className="your-order-progress">{steps.map((step, i) => <li key={step} aria-current={index === i ? "step" : undefined} data-complete={i <= index}>{titles[step]}</li>)}</ol>}
          </article>;
        })}
      <p>Need help? <a href="mailto:care@alphaqueenofficial.com">Contact customer support</a>.</p>
    </section>
  </main>;
}
