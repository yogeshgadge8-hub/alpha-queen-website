import { randomUUID } from "node:crypto";
import { publicCatalogSnapshot } from "@/db/catalog-state";
import { issueCart, parseCart } from "@/lib/whatsapp-cart";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const raw = new URL(request.url).searchParams.get("items") ?? "";
  const ids = raw.length <= 260 ? parseCart("BUY " + raw) : null;
  const headers = { "Cache-Control": "private, no-store, max-age=0", "Referrer-Policy": "no-referrer" };
  if (!ids) return new Response("Invalid cart.", { status: 400, headers });
  const secret = process.env.WHATSAPP_CHECKOUT_SECRET;
  if (!secret) return new Response("Checkout unavailable. Please contact Alpha Queen.", { status: 503, headers });
  const { products, catalog } = await publicCatalogSnapshot();
  for (const id of new Set(ids)) {
    const stock = catalog.find(row => row.productId === id)?.stock ?? 0;
    if (!products.some(product => product.id === id && product.price > 0) ||
        stock < ids.filter(item => item === id).length) {
      return new Response(null, { status: 303, headers: { ...headers, Location: "/whatsapp?stock=changed" } });
    }
  }
  // Reusable product links must never share an order between different buyers.
  const token = issueCart(ids, randomUUID(), Math.floor(Date.now()/1000), secret);
  return new Response(null, { status: 303, headers: { ...headers, Location: "/checkout?wa=" + token } });
}
