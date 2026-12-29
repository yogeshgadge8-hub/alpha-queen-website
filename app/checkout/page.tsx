import { publicCatalogSnapshot } from "@/db/catalog-state";
import { productCover } from "@/lib/product-cover";
import { razorpayConfig } from "@/lib/razorpay";
import { readCart } from "@/lib/whatsapp-cart";
import { OfferTime } from "../offer-clock";
import CheckoutClient from "./checkout-client";

export const dynamic = "force-dynamic";
type Params = { wa?:string|string[]; items?:string|string[]; from?:string };

function CartError({message}:{message:string}) {
  return <main className="checkout-page"><section className="checkout-section">
    <h1>Alpha Queen</h1><p>{message}</p>
    <a className="primary" href="/whatsapp">Choose products again →</a>
  </section></main>;
}

export default async function CheckoutPage({searchParams}:{searchParams:Promise<Params>}) {
  const {wa,items,from} = await searchParams;
  // A signed cart always takes precedence; never substitute another buyer's local bag.
  const cart = readCart(wa);
  if (wa !== undefined && !cart) return <CartError message="This checkout link is invalid or expired. Reopen the original product link." />;
  const ids = cart ? cart.ids : items === undefined ? null :
    typeof items==="string" && /^[1-9]\d{0,9}(,[1-9]\d{0,9}){0,99}$/.test(items) ? items.split(",").map(Number) : [];
  const snapshot = await publicCatalogSnapshot().catch(()=>null);
  if (!snapshot) return <CartError message="Could not check stock. Refresh this page to retry." />;
  const {products,catalog} = snapshot;
  if (ids && (!ids.length || ids.some(id=>!products.some(p=>p.id===id)))) {
    return <CartError message="One or more items are unavailable. Please review your cart." />;
  }
  const stock = Object.fromEntries(catalog.map(row=>[row.productId,row.stock]));
  const photos = Object.fromEntries(catalog.flatMap(row=>{
    const url = productCover(row.productId)?.url ?? row.media?.find(m=>m.type==="image")?.url;
    return url ? [[row.productId,url]] : [];
  }));
  const config = razorpayConfig();
  return <OfferTime now={Date.now()}><CheckoutClient key={cart?.orderId ?? ids?.join(",") ?? "guest"} seed={{
    ids, token:typeof wa==="string"?wa:undefined, guest:!cart && (ids===null||from==="cart"),
    products:ids ? products.filter(p=>ids.includes(p.id)) : products, stock, photos,
    gateway:{enabled:Boolean(config),testMode:config?.mode==="test"}
  }}/></OfferTime>;
}
