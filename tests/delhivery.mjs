import assert from "node:assert/strict";
import {shipment,manifest,serviceable} from "../lib/delhivery.ts";
const box={weight:500,length:12,width:10,height:8};
const order={id:"AQ-TEST",source:"website",status:"packed",items_json:'[{"qty":1}]',total:949,advance_rupees:150,captured_at:new Date(),payment_status:"pending",pincode:"400001"};
const payload=shipment(order,box);
assert.equal(payload.shipments[0].cod_amount,799);
assert.equal(payload.pickup_location.name,"ALPHA QUEEN B2C");
assert.equal(shipment({...order,payment_status:"paid",advance_rupees:null},box).shipments[0].cod_amount,0);
for(const change of [{captured_at:null},{status:"cancelled"},{status:"shipped"},{source:"direct"}])
 assert.throws(()=>shipment({...order,...change},box));
assert.throws(()=>shipment(order,{...box,weight:0}));
process.env.DELHIVERY_API_TOKEN="mock";
global.fetch=async(url,opt)=>{
 if(opt.method==="GET")return Response.json({delivery_codes:[{postal_code:{pin:400001,cod:"Y",pre_paid:"Y",remarks:"",max_amount:1000}}]});
 assert.deepEqual(JSON.parse(new URLSearchParams(opt.body).get("data")),JSON.parse(JSON.stringify(payload)));
 return Response.json({success:true,packages:[{status:"Success",waybill:"1234567890123",refnum:order.id}]});
};
assert.equal(await serviceable("400001",true,799),true);
assert.equal(await serviceable("400001",true,1100),false);
assert.equal(await serviceable("400002",true),false);
assert.equal(await manifest(payload),"1234567890123");
global.fetch=async()=>Response.json({success:false});
await assert.rejects(manifest(payload));
console.log("PASS mocked Delhivery prepaid/COD, parcel validation, PIN, AWB and rejection");
