import assert from "node:assert/strict";
import { registerHooks } from "node:module";

let advanced = 0;
Object.assign(globalThis,{
  workerTestOrders:{
    listOrders:async()=>[{id:"AQ-TEST",source:"direct",paymentStatus:"pending",note:"Payment: Razorpay. private payment reference",createdAt:new Date().toISOString()}],
    validateOrder:async body=>({source:body.source,paymentStatus:body.paymentStatus}),
    advanceWorkerOrder:async(id,from,to)=>{assert.deepEqual([id,from,to],["AQ-TEST","confirmed","packed"]);advanced++;},
    createOrder:async()=>({id:"AQ-NEW"}),
    confirmOrderPayment:()=>assert.fail("worker must not confirm payment"),
    cancelDirectSale:()=>assert.fail("worker must not cancel a sale"),
    completeDirectHandover:()=>assert.fail("worker must not change direct sales"),
    deleteOrder:()=>assert.fail("worker must not delete orders"),
    storedCheckout:()=>assert.fail("not used"),
    updateOrderStatus:()=>assert.fail("worker must not use owner status mutation"),
  },
});
registerHooks({resolve(specifier,context,next){
  const stub = (source)=>({url:"data:text/javascript,"+encodeURIComponent(source),shortCircuit:true});
  if(specifier==="@/db/admin-auth") return stub("export const currentAdmin=async()=>null,currentOrderUser=async()=>({worker:true});");
  if(specifier==="@/db/orders") return stub("export const {listOrders,createOrder,validateOrder,advanceWorkerOrder,confirmOrderPayment,cancelDirectSale,completeDirectHandover,deleteOrder,storedCheckout,updateOrderStatus}=globalThis.workerTestOrders;");
  if(specifier==="@/lib/direct-payment") return stub("export const directPaymentPath=()=>{throw Error('worker must not receive payment links')};");
  if(specifier==="@/lib/razorpay") return stub("export const razorpayConfig=()=>null,razorpayRequest=()=>{};");
  if(specifier==="@/lib/whatsapp-cart") return stub("export const readCart=()=>null;");
  if(specifier==="@/lib/order-view") return stub("export const createOrderBrowserToken=()=>{},orderBrowserHash=()=>{},orderBrowserToken=()=>{},setOrderBrowserCookie=()=>{};");
  if(specifier==="@/lib/order-mail") return stub("export const deliverPlacedOrderEmail=()=>{};");
  if(specifier==="next/server") return stub("export const after=()=>{},NextResponse=Response;");
  return next(specifier,context);
}});
const {GET,POST,PATCH,DELETE}=await import("../app/api/orders/route.ts");
const req=(method,b)=>new Request("https://example.test/api/orders",{method,body:JSON.stringify(b)});
const orders=(await (await GET()).json()).orders;
assert.equal(orders[0].note,"");
assert.equal(orders[0].paymentPath,undefined);
assert.equal((await PATCH(req("PATCH",{id:"AQ-TEST",status:"packed"}))).status,200);
assert.equal(advanced,1);
for(const action of ["confirm-payment","cancel-direct-sale","complete-direct-handover"]) assert.equal((await PATCH(req("PATCH",{id:"AQ-TEST",action}))).status,403);
assert.equal((await PATCH(req("PATCH",{id:"AQ-TEST",status:"cancelled"}))).status,403);
assert.equal((await DELETE(req("DELETE",{id:"AQ-TEST"}))).status,401);
assert.equal((await POST(req("POST",{source:"direct",method:"Razorpay"}))).status,401);
assert.equal((await POST(req("POST",{source:"instagram",paymentStatus:"paid"}))).status,403);
assert.equal((await POST(req("POST",{source:"instagram",paymentStatus:"pending"}))).status,201);
console.log("Worker permissions: pending intake and dispatch allowed; payment, direct sale and deletion blocked.");
