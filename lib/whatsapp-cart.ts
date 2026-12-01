import { createHash, createHmac } from "node:crypto";
import { validSignature } from "./razorpay";

export function parseCart(text: string): number[] | null {
  const match = /^(?:buy|order|ऑर्डर)\s+(.+)$/iu.exec(text.trim());
  if (!match) return null;
  const ids: number[] = [];
  for (const item of match[1].split(",")) {
    const part = /^(\d{1,9})(?:\s*[x×]\s*([1-9]\d?))?$/i.exec(item.trim());
    if (!part) return null;
    const id = Number(part[1]);
    const quantity = Number(part[2] ?? 1);
    if (!id || ids.length + quantity > 25) return null;
    ids.push(...Array<number>(quantity).fill(id));
  }
  return ids.sort((a, b) => a - b);
}

export type SocialChannel = "whatsapp" | "instagram";

export function issueCart(ids: number[], messageId: string, timestamp: number, secret: string, source: SocialChannel = "whatsapp") {
  const prefix = source === "instagram" ? "IG" : "WA";
  const orderId = `AQ-${prefix}-${createHash("sha256").update(messageId).digest("hex").slice(0, 24).toUpperCase()}`;
  const body = Buffer.from(JSON.stringify({ ids, orderId, expires: timestamp + 86400 })).toString("base64url");
  return `${body}.${createHmac("sha256", secret).update(body).digest("hex")}`;
}

export function readCart(value: unknown, secret = process.env.WHATSAPP_CHECKOUT_SECRET) {
  if (typeof value !== "string" || value.length > 1024 || !secret) return null;
  const [body, signature, extra] = value.split(".");
  if (extra !== undefined || !validSignature(body, signature, secret)) return null;
  try {
    const cart = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as { ids: number[]; orderId: string; expires: number };
    if (!/^AQ-(WA|IG)-[A-F0-9]{24}$/.test(cart.orderId) || !Number.isSafeInteger(cart.expires) ||
      cart.expires <= Date.now() / 1000 || !Array.isArray(cart.ids) || !cart.ids.length ||
      cart.ids.length > 25 || !cart.ids.every((id) => Number.isSafeInteger(id) && id > 0)) return null;
    const source: SocialChannel = cart.orderId.startsWith("AQ-IG-") ? "instagram" : "whatsapp";
    return { ...cart, source };
  } catch { return null; }
}
