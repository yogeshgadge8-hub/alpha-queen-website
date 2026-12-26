import type { NextRequest } from "next/server";
import { sources } from "@/lib/store-traffic";
import { recordVisit } from "@/db/traffic";

export async function POST(request: NextRequest) {
  const h = request.headers;
  const skip = () => new Response(null,{status:204});
  if (h.get("sec-fetch-site") !== "same-origin" || h.get("content-type") !== "application/json"
      || h.get("origin") !== "https://" + h.get("host") && h.get("origin") !== request.nextUrl.origin
      || !h.has("content-length") || Number(h.get("content-length")) > 256) {
    return new Response(null,{status:400});
  }
  if (request.cookies.has("aq_admin_session") || /bot|spider|crawler|facebookexternalhit|preview/i.test(h.get("user-agent") || "")) return skip();
  const data = await request.json().catch(()=>null);
  if (!data || typeof data.id !== "string" || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(data.id)
      || !sources.includes(data.source) || typeof data.cart !== "boolean"
      || typeof data.page !== "string" || !/^(Home|Checkout|Product [1-9]\d{0,7})$/.test(data.page)) {
    return new Response(null,{status:400});
  }
  await recordVisit(data.id,data.source,data.page,data.cart);
  return skip();
}
