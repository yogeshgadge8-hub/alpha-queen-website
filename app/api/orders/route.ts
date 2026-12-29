import { serviceable } from "@/lib/delhivery";
import { applyNewYear } from "@/lib/new-year";
import { checkoutQuote, codAvailable } from "@/lib/cod";
import { recordCodCollection, advanceWorkerOrder, cancelDirectSale, completeDirectHandover, confirmOrderPayment, createOrder, deleteOrder, listOrders, storedCheckout, updateOrderStatus, validateOrder } from "@/db/orders";
import { directPaymentPath } from "@/lib/direct-payment";
import { currentAdmin, currentOrderUser } from "@/db/admin-auth";
import { razorpayConfig, razorpayRequest, type RazorpayOrder } from "@/lib/razorpay";
import { readCart } from "@/lib/whatsapp-cart";
import { createOrderBrowserToken, orderBrowserHash, orderBrowserToken, setOrderBrowserCookie } from "@/lib/order-view";
import { after, NextResponse } from "next/server";
import { deliverPlacedOrderEmail, deliverSpeedPostShippedEmail } from "@/lib/order-mail";
import { reportRange, salesDay } from "@/lib/sales-report";
import { database, ensureSchema } from "@/db/mysql";
import type { ResultSetHeader } from "mysql2/promise";

export const dynamic = "force-dynamic";

async function adminOnly() {
  return (await currentAdmin()) ? null : Response.json({ error: "Admin login required" }, { status: 401 });
}

export async function GET(request: Request) {
  const user = await currentOrderUser();
  if (!user) return Response.json({error:"Admin login required"},{status:401});
  const day = new URL(request.url).searchParams.get("date");
  if (day !== null) {
    try { reportRange(new URLSearchParams({ period: "custom", from: day, to: day })); }
    catch { return Response.json({ error: "Select a valid order date." }, { status: 400 }); }
  }
  try { return Response.json({ orders: (await listOrders(day ?? undefined)).filter(order => day === null || salesDay(new Date(order.createdAt)) === day).map(order => ({
    ...order, note: user.worker ? (order.note?.startsWith("[COD] ") ? "[COD] " : "") : order.note,
    paymentPath: !user.worker && order.source === "direct" && order.paymentStatus === "pending" &&
      order.note?.startsWith("Payment: Razorpay.") && Date.now() - Date.parse(order.createdAt) <= 86400000
      ? directPaymentPath(order.id) : undefined,
  })) }, { headers: { "Cache-Control": "no-store" } }); }
  catch (error) { return Response.json({ error: error instanceof Error ? error.message : "Unable to load orders" }, { status: 500 }); }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    if (typeof body?.source === "string" && body.source.trim().toLowerCase() === "direct") {
      const denied = await adminOnly();
      if (denied) return denied;
      const input = await validateOrder(body);
      const createPayment = input.paymentStatus === "pending";
      if (createPayment && !razorpayConfig()) throw new Error("Razorpay is not configured.");
      const order = await createOrder(input, createPayment ? async (id, total) => {
        const gateway = await razorpayRequest<RazorpayOrder>("orders", { amount: total * 100, currency: "INR", receipt: id });
        if (!/^order_[a-zA-Z0-9]+$/.test(gateway.id) ||
          gateway.currency !== "INR" || gateway.amount !== total * 100) throw new Error("Unexpected Razorpay order.");
        return gateway.id;
      } : undefined);
      return Response.json({ order, paymentPath: createPayment ? directPaymentPath(order.id) : undefined }, { status: 201 });
    }
    const config = razorpayConfig();
    const cart = readCart(body?.whatsappCart);
    if (body?.whatsappCart !== undefined && !cart) {
      return Response.json({ error: "This checkout link has expired. Request a new link in the original chat." }, { status: 400 });
    }
    if (typeof body?.source === "string" && body.source.trim().toLowerCase() === "website" && !config) {
      return Response.json({ error: "Online payments are not available yet" }, { status: 503 });
    }
    const input = await validateOrder(cart ? {
      ...body, source: "website", items: cart.ids.map((id) => ({ id, name: "Product", qty: 1 })),
    } : body);
    if (input.source !== "website") {
      const user = await currentOrderUser();
      if (!user) return Response.json({error:"Admin login required"},{status:401});
      if (user.worker && input.paymentStatus === "paid") return Response.json({error:"Only the owner can record payments."},{status:403});
      return Response.json({ order: await createOrder(input) }, { status: 201 });
    }
    if (!config) return Response.json({ error: "Online payments are not available yet" }, { status: 503 });
    applyNewYear(input.items, body.offerCode);
    const cod = body.cod === true;
    if (cod) {
      if (!codAvailable(input.pincode) || body.codConsent !== true) throw Error("Check COD availability and confirm the terms");
      const quote = checkoutQuote(input.items.reduce((s,i)=>s+i.price*i.qty,0),input.items.reduce((s,i)=>s+i.qty,0),true);
      if (!await serviceable(input.pincode,true,quote.balance).catch(()=>false)) throw Error("COD unavailable for this PIN. Try prepaid.");
      input.shipping = quote.fee;
      input.codAdvance = quote.advance;
    }
    const resume = async () => {
      if (!cart) return null;
      const existing = await storedCheckout(cart.orderId);
      if (!existing) return null;
      if (!!existing.advance_rupees !== cod) throw Error("Payment method already selected. Request a new link.");
      if (existing.captured_at || existing.payment_status === "paid") {
        return Response.json({ order: { id: cart.orderId }, paid: true, needsStockReview: ["new", "cancelled"].includes(existing.status) });
      }
      if (existing.status === "cancelled" || Number(existing.total) !== body.expectedTotal) {
        return Response.json({ error: "Request a fresh checkout link in the original chat." }, { status: 409 });
      }
      return Response.json({ order: { id: cart.orderId }, checkout: {
        key: config.keyId, id: existing.gateway_order_id, amount: Number(existing.advance_rupees ?? existing.total) * 100, currency: "INR",
      } });
    };
    const existing = await resume();
    if (existing) return existing;
    if (!input.customerEmail) return Response.json({ error: "Enter your email address for this order." }, { status: 400 });
    let gatewayOrder!: RazorpayOrder;
    const createGatewayOrder = async (id: string, total: number) => {
      if (body.expectedTotal !== total) throw new Error("Your cart total changed. Refresh checkout before paying.");
      const amount = (input.codAdvance ?? total) * 100;
      gatewayOrder = await razorpayRequest<RazorpayOrder>("orders", { amount, currency: "INR", receipt: id });
      if (!/^order_[a-zA-Z0-9]+$/.test(gatewayOrder.id) ||
          gatewayOrder.amount !== amount || gatewayOrder.currency !== "INR") {
        throw new Error("Razorpay returned an unexpected order");
      }
      return gatewayOrder.id;
    };
    try {
      const token = await orderBrowserToken() ?? createOrderBrowserToken();
      const order = await createOrder({ ...input, source: cart?.source ?? "website", note: "" }, createGatewayOrder, cart?.orderId, orderBrowserHash(token));
      const response = NextResponse.json({ order: { id: order.id }, checkout: { key: config.keyId, ...gatewayOrder } }, { status: 201 });
      setOrderBrowserCookie(response, token);
      after(async () => {
        try { await deliverPlacedOrderEmail(order.id); }
        catch { console.error("Order received email failed", order.id); }
      });
      return response;
    } catch (error) {
      if ((error as { code?: string }).code === "ER_DUP_ENTRY") {
        const concurrent = await resume();
        if (concurrent) return concurrent;
      }
      throw error;
    }
  }
  catch (error) { return Response.json({ error: error instanceof Error ? error.message : "Unable to save order" }, { status: 400 }); }
}

export async function PATCH(request: Request) {
  const user = await currentOrderUser();
  if (!user) return Response.json({error:"Admin login required"},{status:401});
  try {
    const body = await request.json() as { id?: string; status?: string; action?: string; awb?: unknown };
    if (body.action === "save-speed-post") {
      if (user.worker) return Response.json({ error: "Owner access required." }, { status: 403 });
      const awb = typeof body.awb === "string" ? body.awb.trim().toUpperCase() : "";
      if (!body.id || !/^[A-Z]{2}\d{9}IN$/.test(awb)) throw new Error("Enter the 13-character India Post article number from your receipt.");
      await ensureSchema();
      try {
        const [result] = await database().execute<ResultSetHeader>(`INSERT INTO order_speed_post (order_id, awb)
          SELECT id, ? FROM orders WHERE id = ? AND source <> 'direct' AND status IN ('packed','shipped','delivered')
          AND NOT EXISTS (SELECT 1 FROM delhivery_bookings WHERE order_id=orders.id)
          AND NOT EXISTS (SELECT 1 FROM order_speed_post WHERE order_id = orders.id)`, [awb, body.id]);
        if (!result.affectedRows) throw new Error("Order must be packed or shipped and must not already have a saved India Post AWB.");
      } catch (error) {
        if ((error as { code?: string }).code === "ER_DUP_ENTRY") throw new Error("This tracking number is already saved. Check the dispatch receipt.");
        throw error;
      }
      scheduleSpeedPostEmail(body.id);
      return Response.json({ ok: true });
    }
    if (!body.id) throw new Error("Order id is required");
    if (user.worker) {
      const previous: Record<string,string> = {packed:"confirmed",shipped:"packed",delivered:"shipped"};
      const from = body.status && Object.hasOwn(previous,body.status) ? previous[body.status] : undefined;
      if (body.action || !from) return Response.json({error:"Workers can only move orders forward through dispatch."},{status:403});
      await advanceWorkerOrder(body.id, from, body.status!);
      if (body.status === "shipped") scheduleSpeedPostEmail(body.id);
      return Response.json({ok:true});
    }
    if (body.action === "collect-cod") await recordCodCollection(body.id);
    else if (body.action === "confirm-payment") await confirmOrderPayment(body.id);
    else if (body.action === "cancel-direct-sale") await cancelDirectSale(body.id);
    else if (body.action === "complete-direct-handover") await completeDirectHandover(body.id);
    else {
      if (!body.status) throw new Error("Order status is required");
      await updateOrderStatus(body.id, body.status);
      if (body.status === "shipped") scheduleSpeedPostEmail(body.id);
    }
    return Response.json({ ok: true });
  } catch (error) { return Response.json({ error: error instanceof Error ? error.message : "Unable to update order" }, { status: 400 }); }
}

function scheduleSpeedPostEmail(orderId: string) {
  after(async () => {
    try { await deliverSpeedPostShippedEmail(orderId); }
    catch { console.error("Speed Post shipping email failed"); }
  });
}

export async function DELETE(request: Request) {
  const denied = await adminOnly();
  if (denied) return denied;
  try {
    const body = await request.json() as { id?: string };
    if (!body.id) throw new Error("Order id is required");
    await deleteOrder(body.id);
    return Response.json({ ok: true });
  } catch (error) { return Response.json({ error: error instanceof Error ? error.message : "Unable to delete order" }, { status: 400 }); }
}
