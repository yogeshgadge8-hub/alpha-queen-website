import { createHmac, timingSafeEqual } from "node:crypto";

const variants: Record<string, [string, string]> = {
  "68880641491253": ["15630331674933", "8"],
  "68880644374837": ["15630332297525", "2"],
  "68880644473141": ["15630332395829", "3"],
  "68880644505909": ["15630332428597", "7"],
  "68880644735285": ["15630332559669", "9"],
  "68880644768053": ["15630332625205", "10"],
  "68880644833589": ["15630332657973", "11"],
  "68880645062965": ["15630332789045", "12"],
  "68880645128501": ["15630332854581", "13"],
  "68880645259573": ["15630332952885", "14"],
  "68880645423413": ["15630333018421", "15"],
  "68880645521717": ["15630333116725", "16"],
};

export function verifiedShopifyDelivery(body: Buffer, headers: Headers, secret: string) {
  if (!secret || headers.get("x-shopify-shop-domain") !== "ckgt7w-kw.myshopify.com" ||
      headers.get("x-shopify-topic") !== "orders/paid") return false;
  const actual = Buffer.from(headers.get("x-shopify-hmac-sha256") ?? "", "base64");
  const expected = createHmac("sha256", secret).update(body).digest();
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function field(raw: unknown, max: number) {
  if (typeof raw !== "string" || !raw.trim() || raw.length > max) throw Error("Invalid field");
  return raw.trim();
}

function rupees(raw: unknown) {
  if (typeof raw !== "string" || !/^\d{1,9}(?:\.00?)?$/.test(raw)) throw Error("Unsupported amount");
  return Number(raw);
}

export function parseShopifyPaid(raw: unknown) {
  const o = raw as Record<string,unknown>;
  if (!Number.isSafeInteger(o.id) || Number(o.id) <= 0 || o.test !== false || o.cancelled_at !== null ||
      o.currency !== "INR" || o.financial_status !== "paid" || o.fulfillment_status !== null ||
      !Array.isArray(o.line_items) || !o.line_items.length || o.line_items.length > 100 ||
      rupees(o.total_discounts) !== 0 || (Array.isArray(o.refunds) && o.refunds.length)) throw Error("Review order");
  const a = o.shipping_address as Record<string,unknown>;
  const mobile = field(a.phone || o.phone || (o.billing_address as Record<string,unknown>)?.phone, 32)
    .replace(/[ ()-]/g,"").replace(/^\+?91(?=\d{10}$)/,"");
  const pincode = field(a.zip,6);
  if (a.country_code !== "IN" || !/^[6-9]\d{9}$/.test(mobile) || !/^[1-9]\d{5}$/.test(pincode)) throw Error("Address");
  const items = o.line_items.map(line => {
    const match = variants[String(line.variant_id)];
    if (!Array.isArray(match) || match[0] !== String(line.product_id) ||
        !Number.isSafeInteger(line.quantity) || line.quantity < 1 || line.quantity > 1000 ||
        (line.current_quantity != null && line.quantity !== line.current_quantity)) throw Error("Unmapped item");
    return {id:match[1],name:field(line.title,300),qty:Number(line.quantity),price:rupees(line.price)};
  });
  const subtotal = items.reduce((n,item)=>n+item.qty*item.price,0);
  const shipping = rupees((o.total_shipping_price_set as {shop_money:{amount:string}}).shop_money.amount);
  if (subtotal <= 0 || subtotal !== rupees(o.subtotal_price) || subtotal + shipping !== rupees(o.total_price) ||
      (o.current_total_price != null && rupees(o.current_total_price)!==subtotal+shipping)) throw Error("Total mismatch");
  const createdAt = new Date(field(o.created_at,40));
  if (!Number.isFinite(createdAt.getTime())) throw Error("Invalid date");
  return { id:"AQ-SHP-"+o.id, createdAt, input:{source:"shopify" as const, paymentStatus:"paid" as const,
    customerEmail: typeof o.email === "string" && o.email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(o.email) ? o.email : undefined,
    customerName:field(a.name,160), mobile, addressLine1:field(a.address1,255),
    addressLine2:a.address2 ? field(a.address2,255) : "", city:field(a.city,120),state:field(a.province,120),
    pincode, items, shipping, note:"Shopify "+field(o.name,80)+" · Paid"} };
}
