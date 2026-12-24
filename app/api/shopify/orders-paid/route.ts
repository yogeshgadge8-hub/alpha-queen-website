import { parseShopifyPaid, verifiedShopifyDelivery } from "@/lib/shopify-paid";
import { createOrder } from "@/db/orders";
import { database } from "@/db/mysql";
import type { RowDataPacket } from "mysql2/promise";

export async function POST(request: Request) {
  const secret = process.env.SHOPIFY_WEBHOOK_SECRET;
  if (!secret) return new Response(null, {status:503});
  const body = Buffer.from(await request.arrayBuffer());
  if (!verifiedShopifyDelivery(body, request.headers, secret)) return new Response(null, {status:401});
  let order;
  try {
    order = parseShopifyPaid(JSON.parse(body.toString("utf8")));
  } catch {
    console.warn("Shopify order needs manual review", request.headers.get("x-shopify-event-id"));
    return new Response(null, {status:422});
  }
  try {
    await createOrder(order.input, undefined, order.id, undefined, order.createdAt);
  } catch {
    const [rows] = await database().query<RowDataPacket[]>(
      "SELECT id FROM orders WHERE id = ? AND source = 'shopify' AND payment_status = 'paid' AND total = ?",
      [order.id, order.input.items.reduce((n,i)=> n+i.price*i.qty, order.input.shipping)]);
    if (!rows.length) {
      console.error("Shopify import failed; check stock and database", order.id);
      return new Response(null, {status:503});
    }
  }
  return new Response(null, {status:200});
}
