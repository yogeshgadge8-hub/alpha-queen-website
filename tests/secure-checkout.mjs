import { readFileSync } from "node:fs";
import { createHmac } from "node:crypto";
import assert from "node:assert/strict";
import ts from "typescript";
const secret="mock-only";
const row={gateway_order_id:"order_123",total:1599,payment_status:"pending",status:"new"};
let created=0;
const deps={
  "node:crypto":{createHmac},
  "@/db/orders":{storedCheckout:async()=>row},
  "@/lib/razorpay":{razorpayConfig:()=>({keyId:"rzp_test_mock",keySecret:secret}),
    validSignature:(m,s,k)=>createHmac("sha256",k).update(m).digest("hex")===s},
  "../../api/orders/route":{POST:async req=>{
    const body=await req.json();
    assert.equal(body.source,"website");
    assert.equal(body.whatsappCart,"test");
    assert.equal(body.expectedTotal,1599);
    assert.equal(body.items[0].id,"14");
    created++;
    return Response.json({order:{id:"AQ-WA-"+"A".repeat(24)}},{headers:{"set-cookie":"test=1"}});
  }}
};
const mod={};
new Function("exports","require",ts.transpile(readFileSync("app/checkout/secure/route.ts","utf8"),{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}))(mod,k=>deps[k]);
const origin="https://alphaqueenofficial.com";
const post=consent=>mod.POST(new Request(origin+"/checkout/secure",{method:"POST",headers:{origin},body:new URLSearchParams({items:"14",total:"1599",wa:"test",consent})}));
assert.equal((await post("")).status,400);
const r=await post("yes");
assert.equal(r.status,303);
assert.equal(r.headers.get("set-cookie"),"test=1");
const url=origin+r.headers.get("location");
const read=async()=> (await mod.GET(new Request(url))).text();
assert.match(await read(),/amount:159900/);
assert.match(await read(),/order_123/);
assert.equal(created,1);
assert.equal((await mod.GET(new Request(url+"a"))).status,400);
row.advance_rupees=150;
assert.match(await read(),/amount:15000/);
row.captured_at=new Date();
assert.doesNotMatch(await read(),/new window.Razorpay/);
delete row.captured_at;
delete row.advance_rupees;
row.payment_status="paid";
assert.doesNotMatch(await read(),/Pay with Razorpay/);
console.log("PASS native checkout: consent, amount, redirect, reload, invalid link, paid guard");
