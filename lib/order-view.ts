import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import type { NextResponse } from "next/server";

const name = "aq_order_view";
export async function orderBrowserToken() {
  const value = (await cookies()).get(name)?.value;
  return value && /^[a-f0-9]{64}$/.test(value) ? value : null;
}

export function createOrderBrowserToken() {
  return randomBytes(32).toString("hex");
}

export function orderBrowserHash(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function setOrderBrowserCookie(response: NextResponse, token: string) {
  response.cookies.set(name, token, { httpOnly: true, secure: process.env.NODE_ENV === "production",
    sameSite: "lax", path: "/", maxAge: 90 * 24 * 60 * 60 });
}
