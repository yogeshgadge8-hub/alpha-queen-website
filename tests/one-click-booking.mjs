import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import ts from "typescript";

const values={pin:"400001",weight:"800",length:"20",width:"10",height:"12"};
const el={elements:{namedItem:key=>({reportValidity:()=>Boolean(values[key])})},
 reportValidity(){throw Error("Postal zone should not be required for booking")}};
const calls=[];
const react={useState:v=>[v,()=>{}],useRef:v=>({current:v??el})};
const jsx=(type,props)=>({type,...props});
const mod={};
const js=ts.transpile(readFileSync("app/admin/orders/booking-panel.tsx","utf8"),{
 module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX});
new Function("exports","require","fetch","FormData",js)(mod,
 name=>name==="react"?react:{jsx,jsxs:jsx},
 async (url,opts)=>{calls.push([url,opts.method,JSON.parse(opts.body)]);return Response.json({awb:"123456789012"})},
 class {get(k){return values[k]}});
const order={id:"AQ-TEST",source:"website",status:"packed",paymentStatus:"paid",pincode:values.pin};
function button(o){
 const panel=mod.BookingPanel({orders:[o],selected:o.id,refresh:async()=>{}});
 const child=panel.children.find(x=>typeof x?.type==='function');
 const form=child.type(child);
 return form.children.find(x=>x?.className==="aq-direct").children[0];
}
for(const change of [{status:"confirmed"},{paymentStatus:"pending"},{speedPostAwb:"123"},{delhivery:"pending"}])
 assert.equal(button({...order,...change}).disabled,true);
const book=button(order);
assert.equal(book.disabled,false);
values.height="";
book.onClick();
assert.equal(calls.length,0);
values.height="12";
book.onClick();
book.onClick();
assert.deepEqual(calls,[["/api/admin/delhivery","POST",{id:order.id,balance:0,weight:800,length:20,width:10,height:12}]]);
button({...order,codAdvance:150,total:949,codCaptured:true,paymentStatus:"pending"}).onClick();
assert.equal(calls[1][2].balance,799);
console.log("PASS one click: no quote or zone, verified orders, required dimensions, double click, COD");
