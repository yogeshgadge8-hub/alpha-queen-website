import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { checkoutQuote, codAvailable } from "../lib/cod.ts";

assert.deepEqual(checkoutQuote(899,1,true),{fee:50,total:949,advance:150,balance:799});
assert.deepEqual(checkoutQuote(1798,2,true),{fee:100,total:1898,advance:150,balance:1748});
assert.deepEqual(checkoutQuote(899,1,false),{fee:0,total:899,advance:899,balance:0});
assert.equal(codAvailable("400001",""),false);
assert.equal(codAvailable("400001","410504, 400001"),true);
assert.equal(codAvailable("400002","410504,400001"),false);

const order={id:"AQ-TEST",status:"new",total:949,source:"website",payment_status:"pending",
  items_json:JSON.stringify([{id:"15",qty:1,price:899}])};
const gateway={gateway_order_id:"order_test",payment_id:null};
const deposit={advance_rupees:150,captured_at:null};
let deductions=0;
const connection={
  async beginTransaction(){},async commit(){},async rollback(){},release(){},
  async query(sql){
    if(sql.includes("FROM orders")) return [[order]];
    if(sql.includes("FROM inventory")) return [[{stock:10}]];
    throw Error(sql);
  },
  async execute(sql,args){
    if(sql.startsWith("SELECT gateway")) return [[gateway]];
    if(sql.startsWith("SELECT * FROM cod_deposits")) return [[deposit]];
    if(sql.startsWith("UPDATE inventory")) deductions++;
    else if(sql.startsWith("UPDATE razorpay_orders")) gateway.payment_id=args[0];
    else if(sql.startsWith("UPDATE cod_deposits")) deposit.captured_at=new Date();
    else if(sql.startsWith("UPDATE orders SET status=")) order.status=args[0];
    else throw Error(sql);
  }
};
const mod={};
new Function("exports","require",ts.transpile(readFileSync("db/orders.ts","utf8"),
  {module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}))(mod,()=>({
  ensureSchema:async()=>{},database:()=>({getConnection:async()=>connection})
}));
const pay={id:"pay_test",order_id:"order_test",currency:"INR",status:"captured",amount:15000};
await assert.rejects(mod.confirmOrderPayment(order.id,{...pay,amount:94900}),/does not match/);
await assert.rejects(mod.confirmOrderPayment(order.id,{...pay,status:"authorized"}),/does not match/);
await mod.confirmOrderPayment(order.id,pay);
await mod.confirmOrderPayment(order.id,pay);
assert.equal(deductions,1);
assert.equal(order.status,"confirmed");
assert.equal(order.payment_status,"pending");
assert.ok(deposit.captured_at);
console.log("PASS COD pricing, PIN eligibility, verified advance and replay");
