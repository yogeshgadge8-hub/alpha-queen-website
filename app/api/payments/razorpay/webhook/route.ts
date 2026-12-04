import { confirmOrderPayment, findRazorpayOrder } from "@/db/orders";
import { deliverPaidOrderEmail } from "@/lib/order-mail";
import { after } from "next/server";
import { razorpayConfig, validSignature, type RazorpayPayment } from "@/lib/razorpay";

export async function POST(request: Request) {
  const config = razorpayConfig();
  if (!config) return new Response(null, { status: 503 });
  const raw = Buffer.from(await request.arrayBuffer());
  if (!validSignature(raw, request.headers.get("x-razorpay-signature"), config.webhookSecret)) {
    return new Response(null, { status: 401 });
  }
  try {
    const event = JSON.parse(raw.toString("utf8"));
    if (event.event !== "payment.captured") return new Response(null, { status: 204 });
    const payment = event.payload?.payment?.entity as RazorpayPayment | undefined;
    if (!payment || !/^order_[a-zA-Z0-9]{1,56}$/.test(payment.order_id) ||
        !/^pay_[a-zA-Z0-9]{1,60}$/.test(payment.id)) return new Response(null, { status: 400 });
    const id = await findRazorpayOrder(payment.order_id);
    if (id) {
      await confirmOrderPayment(id, payment);
      after(async () => {
        try { await deliverPaidOrderEmail(id); }
        catch { console.error("Order confirmation email failed", id); }
      });
    }
    return new Response(null, { status: 204 });
  } catch {
    return new Response(null, { status: 503 });
  }
}
