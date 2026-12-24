import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { DatabaseSync } from "node:sqlite";
import { createHmac } from "node:crypto";

// Exercise the real route and order writer without connecting to a merchant database.
const db = new DatabaseSync(":memory:");
db.exec(`CREATE TABLE inventory(product_id INTEGER PRIMARY KEY, stock INTEGER, updated_at TEXT);
  INSERT INTO inventory VALUES(2,2,NULL),(3,0,NULL);
  CREATE TABLE orders(id TEXT PRIMARY KEY, source,status,customer_name,mobile,address_line1,address_line2,
    landmark,pincode,city,state,items_json,subtotal,shipping,total,payment_status,note,created_at);
  CREATE TABLE order_confirmation_mail(order_id TEXT PRIMARY KEY, recipient,updated_at);`);
const values = args => args.map(x => x instanceof Date ? x.toISOString() : x);
let queue = Promise.resolve();
globalThis.shopTest = {
  query: async (sql, args) => [db.prepare(sql).all(...values(args))],
  async getConnection() {
    let release;
    const prev = queue;
    queue = new Promise(done => { release = done; });
    await prev;
    return {
      beginTransaction: async () => db.exec("BEGIN"),
      execute: async (sql, args) => [{affectedRows: db.prepare(sql).run(...values(args)).changes}],
      commit: async () => db.exec("COMMIT"),
      rollback: async () => db.exec("ROLLBACK"), release,
    };
  }
};
registerHooks({resolve(s,c,next) {
  if (s === "@/db/mysql") return {url:"data:text/javascript,export const database=()=>globalThis.shopTest;export const ensureSchema=async()=>{}",shortCircuit:true};
  if (s === "@/db/catalog-state") return {url:"data:text/javascript,export const listProducts=()=>[]",shortCircuit:true};
  if (s.startsWith("@/")) return next(new URL("../"+s.slice(2)+".ts",import.meta.url).href,c);
  return next(s,c);
}});
const { POST } = await import("../app/api/shopify/orders-paid/route.ts");
process.env.SHOPIFY_WEBHOOK_SECRET = "isolated-test-only";
const item = {product_id:15630332297525,variant_id:68880644374837,quantity:1,price:"299.00",title:"Face Wash"};
const order = {id:123456789,name:"#1001",email:"shop-test@example.com",test:false,financial_status:"paid",currency:"INR",
  cancelled_at:null,fulfillment_status:null,total_discounts:"0.00",created_at:"2026-01-02T12:34:00+05:30",
  total_shipping_price_set:{shop_money:{amount:"0.00"}},subtotal_price:"299.00",total_price:"299.00",
  shipping_address:{name:"Sample",phone:"9000000000",address1:"Example",zip:"410504",city:"Sample",province:"Maharashtra",country_code:"IN"},
  line_items:[item]};
async function send(data, valid=true) {
  const body = JSON.stringify(data);
  const signature = createHmac("sha256",process.env.SHOPIFY_WEBHOOK_SECRET).update(body).digest("base64");
  return (await POST(new Request("https://example.test/api/shopify/orders-paid",{method:"POST",body,headers:{
    "x-shopify-topic":"orders/paid","x-shopify-shop-domain":"ckgt7w-kw.myshopify.com","x-shopify-hmac-sha256":valid?signature:"invalid"
  }}))).status;
}
assert.equal(await send(order,false),401);
assert.equal(await send({...order,financial_status:"pending"}),422);
assert.deepEqual(await Promise.all([send(order),send(order)]),[200,200]);
assert.equal(await send({...order,id:123456790,total_price:"798.00",subtotal_price:"798.00",line_items:[
  item,{...item,product_id:15630332395829,variant_id:68880644473141,price:"499.00",title:"Hair Oil"}
]}),503);
assert.equal(db.prepare("SELECT stock FROM inventory WHERE product_id=2").get().stock,1);
assert.equal(db.prepare("SELECT * FROM orders").all().length,1);
assert.equal(db.prepare("SELECT id FROM orders WHERE source='shopify' AND status='confirmed' AND payment_status='paid' AND total=299").get().id,"AQ-SHP-123456789");
assert.equal(db.prepare("SELECT recipient FROM order_confirmation_mail").get().recipient,order.email);
db.close();
console.log("Paid import, parallel duplicate, address contact, rollback and invalid delivery checks passed");
