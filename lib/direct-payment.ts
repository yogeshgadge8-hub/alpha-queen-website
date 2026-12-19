import { createHmac } from "node:crypto";
import { database, ensureSchema } from "@/db/mysql";
import { razorpayConfig, validSignature } from "@/lib/razorpay";
import type { RowDataPacket } from "mysql2/promise";

const domain = (id: string) => `direct-sale-checkout:v1:${id}`;
export function directPaymentPath(id: string) {
  const config = razorpayConfig();
  if (!config) return undefined;
  const signature = createHmac("sha256", config.keySecret).update(domain(id)).digest("hex");
  return `/pay/direct/${id}/${signature}`;
}

export async function directPaymentDetails(id: string, token: string) {
  const config = razorpayConfig();
  const whatsapp = /^AQ-WA-[A-F0-9]{24}$/.test(id);
  if (!config || (!whatsapp && !/^AQ-\d{6}-[A-F0-9]{12}$/.test(id)) || !validSignature(domain(id), token, config.keySecret)) return null;
  await ensureSchema();
  const [rows] = await database().query<(RowDataPacket & {
    total: number; payment_status: string; status: string; gateway_order_id: string; created_at: Date;
  })[]>(`SELECT o.total,o.payment_status,o.status,o.created_at,r.gateway_order_id
    FROM orders o JOIN razorpay_orders r ON r.order_id=o.id WHERE o.id=? AND o.source=?`, [id, whatsapp ? "whatsapp" : "direct"]);
  const order = rows[0];
  if (!order || order.status === "cancelled") return null;
  const amount = Number(order.total) * 100;
  if (!Number.isSafeInteger(amount) || amount < 100) return null;
  const paid = order.payment_status === "paid";
  const expired = Date.now() - new Date(order.created_at).getTime() > 24 * 60 * 60 * 1000;
  return { amount, paid, expired, whatsapp, key: config.keyId, gatewayOrderId: order.gateway_order_id, test: config.mode === "test" };
}
