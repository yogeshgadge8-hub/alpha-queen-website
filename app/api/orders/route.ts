import { cancelDirectSale, confirmOrderPayment, createOrder, deleteOrder, listOrders, storedCheckout, updateOrderStatus, validateOrder } from "@/db/orders";
import { currentAdmin } from "@/db/admin-auth";
import { razorpayConfig, razorpayRequest, type RazorpayOrder } from "@/lib/razorpay";
import { readCart } from "@/lib/whatsapp-cart";
import { createOrderBrowserToken, orderBrowserHash, orderBrowserToken, setOrderBrowserCookie } from "@/lib/order-view";
import { after, NextResponse } from "next/server";
import { deliverPlacedOrderEmail } from "@/lib/order-mail";

export const dynamic = "force-dynamic";

async function adminOnly() {
  return (await currentAdmin()) ? null : Response.json({ error: "Admin login required" }, { status: 401 });
}

export async function GET() {
  const denied = await adminOnly();
  if (denied) return denied;
  try { return Response.json({ orders: await listOrders() }); }
  catch (error) { return Response.json({ error: error instanceof Error ? error.message : "Unable to load orders" }, { status: 500 }); }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    if (typeof body?.source === "string" && body.source.trim().toLowerCase() === "direct") {
      const denied = await adminOnly();
      if (denied) return denied;
      return Response.json({ order: await createOrder(await validateOrder(body)) }, { status: 201 });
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
      const denied = await adminOnly();
      if (denied) return denied;
      return Response.json({ order: await createOrder(input) }, { status: 201 });
    }
    if (!config) return Response.json({ error: "Online payments are not available yet" }, { status: 503 });
    const resume = async () => {
      if (!cart) return null;
      const existing = await storedCheckout(cart.orderId);
      if (!existing) return null;
      if (existing.payment_status === "paid") {
        return Response.json({ order: { id: cart.orderId }, paid: true, needsStockReview: ["new", "cancelled"].includes(existing.status) });
      }
      if (existing.status === "cancelled" || Number(existing.total) !== body.expectedTotal) {
        return Response.json({ error: "Request a fresh checkout link in the original chat." }, { status: 409 });
      }
      return Response.json({ order: { id: cart.orderId }, checkout: {
        key: config.keyId, id: existing.gateway_order_id, amount: Number(existing.total) * 100, currency: "INR",
      } });
    };
    const existing = await resume();
    if (existing) return existing;
    if (!input.customerEmail) return Response.json({ error: "Enter your email address for this order." }, { status: 400 });
    let gatewayOrder!: RazorpayOrder;
    const createGatewayOrder = async (id: string, total: number) => {
      if (body.expectedTotal !== total) throw new Error("Your cart total changed. Refresh checkout before paying.");
      const amount = total * 100;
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
  const denied = await adminOnly();
  if (denied) return denied;
  try {
    const body = await request.json() as { id?: string; status?: string; action?: string };
    if (!body.id) throw new Error("Order id is required");
    if (body.action === "confirm-payment") await confirmOrderPayment(body.id);
    else if (body.action === "cancel-direct-sale") await cancelDirectSale(body.id);
    else {
      if (!body.status) throw new Error("Order status is required");
      await updateOrderStatus(body.id, body.status);
    }
    return Response.json({ ok: true });
  } catch (error) { return Response.json({ error: error instanceof Error ? error.message : "Unable to update order" }, { status: 400 }); }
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
