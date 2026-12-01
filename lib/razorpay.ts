import { createHmac, timingSafeEqual } from "node:crypto";

export function razorpayConfig() {
  const keyId = process.env.PAYMENT_GATEWAY_KEY_ID?.trim() ?? "";
  const keySecret = process.env.PAYMENT_GATEWAY_SECRET?.trim() ?? "";
  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim() ?? "";
  const mode = process.env.RAZORPAY_MODE?.trim() || "live";
  if (process.env.PAYMENT_GATEWAY_PROVIDER !== "razorpay" ||
      !["test", "live"].includes(mode) ||
      !new RegExp(`^rzp_${mode}_[a-zA-Z0-9]+$`).test(keyId) ||
      !keySecret || !webhookSecret || webhookSecret === keySecret) return null;
  return { keyId, keySecret, webhookSecret, mode };
}

export function validSignature(message: string | Buffer, signature: unknown, secret: string) {
  if (typeof signature !== "string" || !/^[a-f0-9]{64}$/i.test(signature)) return false;
  const expected = createHmac("sha256", secret).update(message).digest();
  return timingSafeEqual(expected, Buffer.from(signature, "hex"));
}

export type RazorpayPayment = {
  id: string;
  order_id: string;
  amount: number;
  currency: string;
  status: string;
};

export type RazorpayOrder = { id: string; amount: number; currency: string };

export async function razorpayRequest<T>(path: string, body?: object): Promise<T> {
  const config = razorpayConfig();
  if (!config) throw new Error("Online payments are not available yet");
  const response = await fetch(`https://api.razorpay.com/v1/${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      authorization: `Basic ${Buffer.from(`${config.keyId}:${config.keySecret}`).toString("base64")}`,
      "content-type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error("Razorpay could not process this request");
  return response.json() as Promise<T>;
}
