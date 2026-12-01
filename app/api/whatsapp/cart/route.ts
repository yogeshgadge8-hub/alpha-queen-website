import { readCart } from "@/lib/whatsapp-cart";

export function GET(request: Request) {
  const cart = readCart(new URL(request.url).searchParams.get("wa"));
  return Response.json(cart ? { ids: cart.ids, source: cart.source } : { error: "This checkout link has expired. Request a new link in the original chat." }, {
    status: cart ? 200 : 400,
    headers: { "Cache-Control": "no-store" },
  });
}
