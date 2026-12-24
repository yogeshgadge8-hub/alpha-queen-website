import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { parseShopifyPaid, verifiedShopifyDelivery } from "../lib/shopify-paid.ts";
import { canIssueGstInvoice } from "../lib/gst-invoice-calculation.ts";

const variants = [[8,15630331674933,68880641491253,"599.00"],[2,15630332297525,68880644374837,"299.00"],[3,15630332395829,68880644473141,"499.00"],[7,15630332428597,68880644505909,"349.00"],[9,15630332559669,68880644735285,"599.00"],[10,15630332625205,68880644768053,"249.00"],[11,15630332657973,68880644833589,"499.00"],[12,15630332789045,68880645062965,"449.00"],[13,15630332854581,68880645128501,"1499.00"],[14,15630332952885,68880645259573,"1499.00"],[15,15630333018421,68880645423413,"899.00"],[16,15630333116725,68880645521717,"1111.00"]];
const base = {
  id: 123456789, name: "#1001", currency: "INR", test: false, cancelled_at: null,
  financial_status: "paid", fulfillment_status: null, total_discounts: "0.00",
  created_at: "2026-01-02T12:34:00+05:30",
  shipping_address: { country_code: "IN", name: "Sample", phone: "+91 9000000000",
    address1: "Test", province: "Maharashtra", zip: "410504", city: "Sample" },
  total_shipping_price_set: {shop_money: {amount: "0.00"}}
};
for (const [local,product_id,variant_id,price] of variants) {
  const sample = {...base, line_items:[{product_id,variant_id,quantity:1,price,title:"Test"}],
    total_price:price,subtotal_price:price};
  const {id,input} = parseShopifyPaid(sample);
  assert.equal(id, "AQ-SHP-123456789");
  assert.equal(input.items[0].id, String(local));
  assert.equal(input.mobile, "9000000000");
  assert.equal(canIssueGstInvoice({...input,status:"confirmed"}),true);
  assert.equal(canIssueGstInvoice({...input,status:"confirmed",state:"Kerala"}),false);
  for(const change of [{test:true},{financial_status:"pending"},{cancelled_at:"now"},
      {currency:"USD"},{total_price:"1.00"},{total_discounts:"1.00"},{line_items:[]},
      {line_items:[{...sample.line_items[0],variant_id:1}]}]) {
    assert.throws(()=>parseShopifyPaid({...sample,...change}));
  }
}
const raw = Buffer.from(JSON.stringify(base));
const key = "fixture-only";
const headers = new Headers({"x-shopify-topic":"orders/paid","x-shopify-shop-domain":"ckgt7w-kw.myshopify.com",
  "x-shopify-hmac-sha256":createHmac("sha256",key).update(raw).digest("base64")});
assert(verifiedShopifyDelivery(raw,headers,key));
assert(!verifiedShopifyDelivery(Buffer.from("{}"),headers,key));
headers.set("x-shopify-shop-domain","other.myshopify.com");
assert(!verifiedShopifyDelivery(raw,headers,key));
console.log("12 products: mapping, totals, GST gates, rejection cases and signature tests passed");
