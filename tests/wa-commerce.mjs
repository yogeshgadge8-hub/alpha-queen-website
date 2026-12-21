import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createHmac} from "node:crypto";
import {createRequire} from "node:module";
import ts from "typescript";

const modules = {};
function load(name) {
  if (name.startsWith("./")) name = "@/lib/" + name.slice(2);
  if (!name.startsWith("@/")) return createRequire(import.meta.url)(name);
  if (modules[name]) return modules[name];
  const file = readFileSync(name.slice(2)+".ts","utf8");
  const js = ts.transpileModule(file,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const out = modules[name] = {};
  new Function("exports","require",js)(out,load);
  return out;
}
const secret = "x".repeat(40);
Object.assign(process.env,{WHATSAPP_STORE_URL:"https://alphaqueenofficial.com",WHATSAPP_CATALOG_ID:"55",
  WHATSAPP_ACCESS_TOKEN:"test",WHATSAPP_APP_SECRET:"test",WHATSAPP_VERIFY_TOKEN:"test",
  WHATSAPP_CHECKOUT_SECRET:secret,WHATSAPP_PHONE_NUMBER_ID:"123",WHATSAPP_GRAPH_VERSION:"v25.0"});
const products = [13,14,15,16,99].map(id=>({id,name:"Test "+id,price:100}));
modules["@/db/catalog-state"]={publicCatalogSnapshot:async()=>({products,catalog:products.map(p=>({
  productId:p.id,stock:4,media:[{type:"image",url:"/image"+p.id}]}))})};
modules["@/lib/catalog"]={productPath:p=>"/p/"+p.id};
const feed = await (await load("@/app/api/meta/catalog.csv/route").GET()).text();
for (const product of products) assert.ok(feed.includes("https://alphaqueenofficial.com/whatsapp/cart?items="+product.id+'"'));
for(const photo of ["de-pigment-combo-cover.jpg","skin-up-combo-cover.jpg","hair-oil-shampoo-combo-cover.jpg","image16","image99"]) assert.ok(feed.includes(photo));
const prompts = new Map(), orders = new Map(), sent = [];
modules["@/db/mysql"]={ensureSchema:async()=>{},database:()=>({execute:async(sql,args)=>{
  if(sql.startsWith("INSERT INTO whatsapp_address")) prompts.set(args[0],{cart:args[1],total:args[2]});
  if(sql.startsWith("SELECT cart")) return [[prompts.get(args[0])]];
  return [{affectedRows:1}];
}})};
modules["@/db/orders"]={storedCheckout:async id=>orders.get(id),validateOrder:async input=>({...input,items:input.items.map(i=>({...i,price:100}))}),
  createOrder:async(input,gateway,id)=>{
    assert.equal(input.source,"whatsapp");assert.equal(input.city,"Pune");assert.equal(input.items.length,2);
    assert.equal(await gateway(id,200),"order_test");orders.set(id,{total:200,payment_status:"pending"});
  }};
const rp=load("@/lib/razorpay");
const buy=items=>load("@/app/whatsapp/buy/route").GET(new Request("https://example.org/whatsapp/buy?items="+items));
const openCart=async()=>{
  const response=await buy("14,13,14");
  assert.equal(response.status,303);
  assert.match(response.headers.get("cache-control"),/no-store/);
  const link=new URL(response.headers.get("location"),"https://example.org");
  assert.equal(link.pathname,"/checkout");
  const cart=load("@/lib/whatsapp-cart").readCart(link.searchParams.get("wa"));
  assert.deepEqual(cart.ids,[13,14,14]);
  assert.equal(cart.source,"whatsapp");
  return cart.orderId;
};
assert.notEqual(await openCart(),await openCart());
for(const invalid of ["13x5","10000"]) assert.equal((await buy(invalid)).headers.get("location"),"/whatsapp?stock=changed");
for(const invalid of ["13x26","0","", "13,-1"]) assert.equal((await buy(invalid)).status,400);
console.log("PASS: reusable checkout, separate buyers, quantities, insufficient stock and invalid links");
rp.razorpayConfig=()=>({keySecret:secret});
rp.razorpayRequest=async()=>({id:"order_test",amount:20000,currency:"INR"});
globalThis.fetch=async(_,init)=>{sent.push(JSON.parse(init.body));return Response.json({messages:[{id:"prompt"+sent.length}]})};
const {receiveSocialWebhook}=load("@/lib/social-orders");
async function submit(data,from="919999999999"){
  const message={from,id:"input"+sent.length,timestamp:String(Math.floor(Date.now()/1000)),...data};
  const body=JSON.stringify({object:"whatsapp_business_account",entry:[{changes:[{field:"messages",value:{metadata:{phone_number_id:"123"},messages:[message]}}]}]});
  const res=await receiveSocialWebhook(new Request("https://example.org",{method:"POST",body,headers:{
    "x-hub-signature-256":"sha256="+createHmac("sha256","test").update(body).digest("hex")}}),"whatsapp");
  assert.equal(res.status,200);
  return sent.at(-1);
}
const request=await submit({type:"order",order:{catalog_id:"55",product_items:[{product_retailer_id:"13",quantity:2}]}});
assert.equal(request.interactive.type,"address_message");
const response={type:"interactive",context:{id:"prompt1"},interactive:{nfm_reply:{name:"address_message",response_json:JSON.stringify({values:{
  name:"Test",address:"Test street",city:"Pune",state:"Maharashtra",in_pin_code:"411001"}})}}};
await submit(response,"918888888888");
await submit({...response,context:{}});
assert.equal(orders.size,0);
const pay=await submit(response);
assert.match(pay.text.body,/₹200.*Razorpay/s);
assert.equal((await submit(response)).text.body,pay.text.body);
assert.equal(orders.size,1);
orders.values().next().value.payment_status="paid";
assert.match((await submit(response)).text.body,/Do not pay again/);
console.log("PASS: feed, new product, WhatsApp cart, sender binding, missing context, address, payment retry and paid guard");
const ask = async (body,ref) => {
  const result=(await submit({type:"text",text:{body},context:{referred_product:ref}})).text.body;
  return result;
};
const ref = id => ({catalog_id:"55",product_retailer_id:String(id)});
for(const id of [2,3,7,8,9,10,11,12,13,14,15,16,99]){
  if(!products.some(p=>p.id===id)) products.push({id,name:"Test "+id,price:100});
  for(const body of [await ask("Price?",ref(id)),await ask("#AQ"+id),await ask("Hello Alpha Queen, I have a question about Test "+id+": https://alphaqueenofficial.com/p/"+id)]){
    assert.ok(body.includes("Test "+id+"\n") && body.includes("₹100"), id + ": " + body.slice(0,100));
    const checkout=new URL(body.split("\n").at(-1));
    assert.deepEqual(load("@/lib/whatsapp-cart").readCart(checkout.searchParams.get("wa")).ids,[id]);
  }
}
assert.match(await ask("De-pigment combo किंमत किती?"),/Test 13/);
assert.match(await ask("skinup serum price"),/Test 8/);
for(const ctx of [ref(500),{...ref(14),catalog_id:"56"},ref(13)]) assert.doesNotMatch(await ask("#AQ14",ctx),/checkout/);
assert.equal(orders.size,1);
console.log("PASS: product enquiries, codes, storefront URLs, ambiguous references, no unintended orders");
