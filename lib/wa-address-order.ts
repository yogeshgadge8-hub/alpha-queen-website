import { createHmac } from "node:crypto";
import type { RowDataPacket } from "mysql2/promise";
import { database } from "@/db/mysql";
import { createOrder, storedCheckout, validateOrder } from "@/db/orders";
import { directPaymentPath } from "@/lib/direct-payment";
import { razorpayRequest, type RazorpayOrder } from "@/lib/razorpay";
import { readCart } from "@/lib/whatsapp-cart";
import { parseAddress } from "@/lib/wa-address";

type Settings = { origin: string; cartSecret: string; accountId: string };
function key(settings: Settings, sender: string, prompt: string) {
  return createHmac("sha256", settings.cartSecret).update(JSON.stringify([settings.accountId,sender,prompt])).digest("hex");
}
export async function rememberPrompt(settings: Settings, sender: string, prompt: string, token: string, total: number) {
  const cart = readCart(token, settings.cartSecret);
  if (!cart) return;
  await database().execute("DELETE FROM whatsapp_address_requests WHERE expires_at <= UNIX_TIMESTAMP() LIMIT 100");
  await database().execute("INSERT INTO whatsapp_address_requests (request_hash,cart,total,expires_at) VALUES (?,?,?,?)",
    [key(settings,sender,prompt), token,total,cart.expires]);
}

export async function addressOrder(settings: Settings, sender: string, prompt: string | undefined, raw: unknown) {
  const retry = "Please send your cart again to get a fresh delivery form. No payment required yet.";
  if (!prompt) return retry;
  const [rows] = await database().execute<RowDataPacket[]>(
    "SELECT cart,total FROM whatsapp_address_requests WHERE request_hash=? AND expires_at>UNIX_TIMESTAMP()",
    [key(settings,sender,prompt)]);
  const cart = readCart(rows[0]?.cart, settings.cartSecret);
  if (cart?.source !== "whatsapp") return retry;
  const address = parseAddress(raw);
  if (!address) return "Please complete your name, full address, city, state and PIN. " + retry;
  const id = cart.orderId;
  const path = directPaymentPath(id);
  if (!path) return "Payments unavailable. Please contact Alpha Queen.";
  let existing = await storedCheckout(id);
  if (!existing) {
    const input = await validateOrder({ ...address, mobile: address.mobile || sender.slice(-10), source:"website",
      items:cart.ids.map(id => ({id, name:"Product",qty:1})) }).catch(() => null);
    if (!input || input.items.reduce((n,i)=>n+i.qty*i.price,0) !== Number(rows[0].total)) return "Cart changed. " + retry;
    try {
      await createOrder({...input,source:"whatsapp"}, async (receipt,total) => {
        const order = await razorpayRequest<RazorpayOrder>("orders",{amount:total*100,currency:"INR",receipt});
        if (!/^order_[a-zA-Z0-9]+$/.test(order.id) || order.amount !== total*100 || order.currency !== "INR")
          throw new Error("Unexpected Razorpay order");
        return order.id;
      }, id);
    } catch (error) {
      if (error instanceof Error && error.message.includes("in stock")) return "Stock changed. " + retry;
      if (!await storedCheckout(id)) throw error;
    }
    existing = await storedCheckout(id);
  }
  if (!existing || existing.status === "cancelled") return retry;
  if (existing.payment_status === "paid") return "Payment already received for " + id + ". Do not pay again.";
  return "Alpha Queen · " + id + "\nDelivery to the first address submitted for this cart. For corrections contact support before paying.\nPay ₹" +
    existing.total + " securely with Razorpay within 24 hours of order creation:\n" + settings.origin + path;
}
