import { confirmOrderPayment, findRazorpayOrder } from "@/db/orders";
import { after } from "next/server";
import { deliverPaidOrderEmail } from "@/lib/order-mail";
import { razorpayConfig, razorpayRequest, validSignature, type RazorpayPayment } from "@/lib/razorpay";

export const dynamic = "force-dynamic";

export function GET() {
  const config = razorpayConfig();
  return Response.json({ enabled: Boolean(config), testMode: config?.mode === "test" }, {
    headers: { "Cache-Control": "no-store" },
  });
}

export async function POST(request: Request) {
  const config = razorpayConfig();
  if (!config) return Response.json({ error: "Online payments are not available yet" }, { status: 503 });
  try {
    const body = await request.json();
    const orderId = body?.razorpay_order_id;
    const paymentId = body?.razorpay_payment_id;
    if (typeof orderId !== "string" || !/^order_[a-zA-Z0-9]{1,56}$/.test(orderId) ||
        typeof paymentId !== "string" || !/^pay_[a-zA-Z0-9]{1,60}$/.test(paymentId) ||
        !validSignature(`${orderId}|${paymentId}`, body?.razorpay_signature, config.keySecret)) {
      return Response.json({ error: "Payment verification failed" }, { status: 400 });
    }
    const id = await findRazorpayOrder(orderId);
    if (!id) return Response.json({ error: "Payment verification failed" }, { status: 400 });
    const payment = await razorpayRequest<RazorpayPayment>(`payments/${paymentId}`);
    if (payment.id !== paymentId || payment.order_id !== orderId) {
      return Response.json({ error: "Payment verification failed" }, { status: 400 });
    }
    if (payment.status === "authorized") return Response.json({ pending: true, id }, { status: 202 });
    const confirmation = await confirmOrderPayment(id, payment);
    after(async () => {
      try { await deliverPaidOrderEmail(id); }
      catch { console.error("Order confirmation email failed", id); }
    });
    return Response.json({ id, ...confirmation });
  } catch {
    return Response.json({ error: "Could not verify payment yet. Contact support before paying again." }, { status: 503 });
  }
}
